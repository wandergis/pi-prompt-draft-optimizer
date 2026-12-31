import {
	buildOptimizerUserMessage,
	MAX_CONTEXT_MESSAGES,
	truncateDraft,
	type ContextMessage,
	type OptimizationContext,
} from "../src/context.js";
import { finalizeOptimizedText } from "../src/optimize.js";
import { classifyPromptFill, describeRefusedFill } from "../src/fill.js";
import { OPTIMIZER_SYSTEM_PROMPT } from "../src/prompt.js";
import { formatMissingTokens } from "../src/validate.js";

const TIMEOUT_MS = 45_000;
const MAX_TOKENS = 8192;
const FALLBACK_MODEL = "haiku";

type PromptBox = { text: string; cursor: number };
type PromptFilled = {
	isFilled: boolean;
	refusal?: "no_composer" | "dialog" | "unanswered";
	text: string;
	cursor: number;
};
type ModelReply = { isAnswered: boolean; text?: string; reason?: string };
type SessionMessage = { role: string; text?: string };

type ModsApi = {
	session: {
		cwd(): Promise<string>;
		model(): Promise<string>;
		messages(args: { last?: number }): Promise<SessionMessage[] | { deny: string }>;
	};
	prompt: {
		read(): Promise<PromptBox>;
		fill(input: { text: string; mode?: "replace" | "append" | "insert" }): Promise<PromptFilled>;
	};
	model: {
		complete(request: {
			model: string;
			system?: string;
			prompt: string;
			maxTokens?: number;
			effort?: "low" | "medium" | "high" | "xhigh" | "max";
			timeoutMs?: number;
		}): Promise<ModelReply>;
	};
	ui: {
		status(text: string | undefined): void;
		toast(text: string | undefined, options?: { timeoutMs?: number }): void;
	};
	command: {
		register(spec: { name: string; description: string; argumentHint?: string }): Promise<unknown>;
	};
};

type Hook = ($: ModsApi, event: any, next: (event: any) => unknown) => unknown;
type On = {
	(event: string, handler: Hook): unknown;
	(event: string, matcher: Record<string, unknown>, handler: Hook): unknown;
};

type CommandResult = {
	text?: string;
	isTextDisplayOnly?: true;
};

type OptimizeOutcome =
	| { kind: "done"; text: string }
	| { kind: "fallback"; text: string; missing: string[] }
	| { kind: "empty"; text: string }
	| { kind: "aborted" }
	| { kind: "failed"; message: string };

let lastOriginal: string | undefined;
let optimizing = false;

function describeError(error: unknown): string {
	if (error instanceof Error) {
		return error.message || error.name;
	}
	return String(error);
}

function isAbortReason(reason: string | undefined): boolean {
	if (!reason) return false;
	return /abort|timeout|timed out|deadline/i.test(reason);
}

/**
 * Collects the working directory and a few recent messages as context for the
 * optimizer. This is best effort: a failed read only omits that part.
 */
async function collectOptimizationContext($: ModsApi): Promise<OptimizationContext> {
	const context: OptimizationContext = {};

	try {
		const cwd = await $.session.cwd();
		if (typeof cwd === "string" && cwd.length > 0) context.cwd = cwd;
	} catch {
		// Context is optional.
	}

	try {
		const messages = await $.session.messages({ last: MAX_CONTEXT_MESSAGES + 4 });
		if (Array.isArray(messages)) {
			const recent: ContextMessage[] = [];
			for (const message of messages) {
				if (!message || typeof message.text !== "string" || message.text.trim().length === 0) continue;
				if (message.role !== "user" && message.role !== "assistant") continue;
				recent.push({ role: message.role, text: message.text });
			}
			if (recent.length > 0) context.recentMessages = recent.slice(-MAX_CONTEXT_MESSAGES);
		}
	} catch {
		// Context is optional.
	}

	return context;
}

async function completeWithModel($: ModsApi, prompt: string): Promise<ModelReply> {
	let model = FALLBACK_MODEL;
	try {
		const sessionModel = await $.session.model();
		if (typeof sessionModel === "string" && sessionModel.trim().length > 0) {
			model = sessionModel.trim();
		}
	} catch {
		// Fall back to the small default model.
	}

	const request = (modelName: string) => ({
		model: modelName,
		system: OPTIMIZER_SYSTEM_PROMPT,
		prompt,
		maxTokens: MAX_TOKENS,
		effort: "low" as const,
		timeoutMs: TIMEOUT_MS,
	});

	// timeoutMs bounds the call itself inside the mods API (the runtime has no
	// global timers and no AbortSignal.timeout); an overrun resolves not-answered.
	try {
		return await $.model.complete(request(model));
	} catch (error) {
		if (model === FALLBACK_MODEL) throw error;
		// The session's model name may be one $.model.complete refuses; retry once with the small model.
		return await $.model.complete(request(FALLBACK_MODEL));
	}
}

async function optimizeDraftWithModel($: ModsApi, draft: string): Promise<OptimizeOutcome> {
	const modelDraft = truncateDraft(draft);
	const context = await collectOptimizationContext($);
	const userMessage = buildOptimizerUserMessage(modelDraft, context);

	let reply: ModelReply;
	try {
		reply = await completeWithModel($, userMessage);
	} catch (error) {
		return { kind: "failed", message: describeError(error) };
	}

	if (!reply || !reply.isAnswered) {
		const reason = reply?.reason;
		if (isAbortReason(reason)) return { kind: "aborted" };
		return { kind: "failed", message: reason || "模型请求失败" };
	}

	const rawText = typeof reply.text === "string" ? reply.text : "";
	const finalized = finalizeOptimizedText(rawText, draft, modelDraft);
	if (finalized.missingTokens.length > 0) {
		return { kind: "fallback", text: finalized.text, missing: finalized.missingTokens };
	}
	if (finalized.isEmpty) {
		return { kind: "empty", text: finalized.text };
	}
	return { kind: "done", text: finalized.text };
}

/**
 * Writes the outcome back into the prompt box. Only a headless run with no
 * prompt box (`refusal: "no_composer"`) prints the result as command output,
 * and that output is person-only: a hook's plain `text` enters the model's
 * later requests, and the optimized prompt must never be sent without the
 * user reviewing it first. Other refusals (a dialog holding the keys, an app
 * that did not answer, a hook refusal) only toast.
 */
async function writeBackOutcome($: ModsApi, draft: string, outcome: OptimizeOutcome): Promise<CommandResult> {
	if (outcome.kind === "failed") {
		const message = `优化失败：${outcome.message}`;
		$.ui.toast(message, { timeoutMs: 6000 });
		return { text: message, isTextDisplayOnly: true };
	}
	if (outcome.kind === "aborted") {
		const message = "优化超时（45 秒），请重试。";
		$.ui.toast(message, { timeoutMs: 6000 });
		return { text: message, isTextDisplayOnly: true };
	}

	lastOriginal = draft;
	const filled = await $.prompt.fill({ text: outcome.text, mode: "replace" });
	const disposition = classifyPromptFill(filled);

	if (disposition === "refused") {
		const message = describeRefusedFill(filled.refusal);
		$.ui.toast(message, { timeoutMs: 8000 });
		return { text: message, isTextDisplayOnly: true };
	}

	const missingMessage =
		outcome.kind === "fallback"
			? `优化结果缺少必须保留的内容（${formatMissingTokens(outcome.missing)}），已回退并保留原文。`
			: undefined;
	const emptyMessage = outcome.kind === "empty" ? "模型没有返回内容，已保留原文。" : undefined;

	if (disposition === "no_composer") {
		// Headless run with no prompt box: print the result for the person,
		// without feeding it into a model request.
		const printed = missingMessage ?? emptyMessage;
		return { text: printed ? `${printed}\n\n${outcome.text}` : outcome.text, isTextDisplayOnly: true };
	}

	if (missingMessage) {
		$.ui.toast(missingMessage, { timeoutMs: 8000 });
		return {};
	}
	if (emptyMessage) {
		$.ui.toast(emptyMessage);
		return {};
	}

	if (outcome.text === draft) {
		$.ui.toast("优化完成，内容未变；/revert 可还原原文。");
	} else {
		$.ui.toast("已写回输入框，检查后按回车发送；/revert 可还原原文。");
	}
	return {};
}

async function runOptimizeCommand($: ModsApi, args: string): Promise<CommandResult> {
	let draft = args.trim().length > 0 ? args : "";
	if (draft.trim().length === 0) {
		const box = await $.prompt.read();
		draft = box.text;
	}

	if (draft.trim().length === 0) {
		const message =
			"没有可优化的草稿。用 /optimize 后面直接跟你的提示词，或在输入框写好草稿后把 command:optimize 绑到快捷键。";
		$.ui.toast("没有可优化的草稿。", { timeoutMs: 5000 });
		return { text: message, isTextDisplayOnly: true };
	}

	if (optimizing) {
		$.ui.toast("正在优化中，请稍候。");
		return {};
	}

	optimizing = true;
	$.ui.status("优化中…");
	try {
		const outcome = await optimizeDraftWithModel($, draft);
		return await writeBackOutcome($, draft, outcome);
	} catch (error) {
		const message = `优化失败：${describeError(error)}`;
		$.ui.toast(message, { timeoutMs: 6000 });
		return { text: message, isTextDisplayOnly: true };
	} finally {
		optimizing = false;
		$.ui.status(undefined);
	}
}

async function runRevertCommand($: ModsApi): Promise<CommandResult> {
	if (lastOriginal === undefined) {
		$.ui.toast("没有可还原的原文。");
		return {};
	}

	try {
		const filled = await $.prompt.fill({ text: lastOriginal, mode: "replace" });
		if (filled.isFilled) {
			$.ui.toast("已还原上一次优化前的原文。");
			return {};
		}
		return { text: lastOriginal };
	} catch (error) {
		const message = `还原失败：${describeError(error)}`;
		$.ui.toast(message, { timeoutMs: 6000 });
		return { text: message, isTextDisplayOnly: true };
	}
}

export function register(on: On): void {
	on("session.start", async ($, event, next) => {
		try {
			await $.command.register({
				name: "optimize",
				description: "优化输入框草稿并写回输入框（不自动发送）",
				argumentHint: "[draft]",
			});
		} catch {
			// A taken command name must not stop the session from starting.
		}

		try {
			await $.command.register({
				name: "revert",
				description: "还原上一次优化前的原文到输入框",
			});
		} catch {
			// A taken command name must not stop the session from starting.
		}

		return next(event);
	});

	on("command.run", { command: "optimize" }, async ($, event) => {
		return runOptimizeCommand($, typeof event.args === "string" ? event.args : "");
	});

	on("command.run", { command: "revert" }, async ($) => {
		return runRevertCommand($);
	});
}

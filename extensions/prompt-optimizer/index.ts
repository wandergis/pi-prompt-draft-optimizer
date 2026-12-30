import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import {
	buildOptimizerUserMessage,
	extractRecentMessagesFromBranch,
	truncateDraft,
} from "../../src/context.js";
import { finalizeOptimizedText } from "../../src/optimize.js";
import { OPTIMIZER_SYSTEM_PROMPT } from "../../src/prompt.js";
import {
	formatShortcutLabel,
	formatShortcutSource,
	readShortcutFromSettings,
	resolveShortcutChoice,
	SHORTCUT_ENV,
	SHORTCUT_FLAG,
} from "../../src/shortcut.js";
import {
	buildSuggestPrompt,
	extractLastTurn,
	parseReplies,
	resolveSuggestionsEnabled,
	SUGGEST_SYSTEM,
	SUGGEST_TIMEOUT_MS,
	SUGGESTIONS_ENV,
	SuggestionCache,
	suggestCacheKey,
} from "../../src/suggest.js";
import { createSuggestWidgetComponent } from "../../src/suggest-widget.js";
import { formatMissingTokens } from "../../src/validate.js";

const TIMEOUT_MS = 45_000;
const STATUS_KEY = "prompt-optimizer";
const SUGGEST_WIDGET_KEY = "prompt-suggestions";
const SUGGEST_SHORTCUTS: ReadonlyArray<{ key: string; index: number }> = [
	{ key: "alt+1", index: 0 },
	{ key: "alt+2", index: 1 },
	{ key: "alt+3", index: 2 },
];

type ShortcutKey = Parameters<ExtensionAPI["registerShortcut"]>[0];

function describeError(error: unknown): string {
	if (error instanceof Error) {
		return error.message || error.name;
	}
	return String(error);
}

export default function promptOptimizerExtension(pi: ExtensionAPI) {
	let lastOriginal: string | undefined;
	let optimizing = false;
	let activeShortcut: string | undefined;
	let shortcutResolved = false;
	let currentSuggestions: string[] = [];
	let suggestionEpoch = 0;
	let suggestionWidgetVisible = false;
	const suggestionCache = new SuggestionCache();

	function hideSuggestionWidget(ctx: ExtensionContext): void {
		if (!suggestionWidgetVisible) return;
		suggestionWidgetVisible = false;
		try {
			ctx.ui.setWidget(SUGGEST_WIDGET_KEY, undefined);
		} catch {
			// Widget cleanup is best effort.
		}
	}

	function clearSuggestions(ctx: ExtensionContext): void {
		suggestionEpoch++;
		currentSuggestions = [];
		hideSuggestionWidget(ctx);
	}

	function isSuggestionsEnabled(): boolean {
		let settings: unknown;
		try {
			settings = pi.getSettings();
		} catch {
			settings = undefined;
		}
		return resolveSuggestionsEnabled({ env: process.env[SUGGESTIONS_ENV], settings });
	}

	function showSuggestions(replies: readonly string[], ctx: ExtensionContext): void {
		if (replies.length === 0) return;
		const items = [...replies];
		currentSuggestions = items;
		suggestionWidgetVisible = true;
		ctx.ui.setWidget(SUGGEST_WIDGET_KEY, (tui, theme) =>
			createSuggestWidgetComponent({
				replies: items,
				tui,
				theme,
				onAccept: (index) => acceptSuggestion(index, ctx),
			}),
		);
	}

	function acceptSuggestion(index: number, ctx: ExtensionContext): void {
		const reply = currentSuggestions[index];
		if (reply === undefined) return;
		ctx.ui.setEditorText(reply);
		suggestionEpoch++;
		currentSuggestions = [];
		hideSuggestionWidget(ctx);
	}

	async function generateSuggestions(ctx: ExtensionContext): Promise<void> {
		if (!isSuggestionsEnabled()) return;
		const model = ctx.model;
		if (!model) return;

		const branch = ctx.sessionManager?.getBranch?.() ?? [];
		const turn = extractLastTurn(branch);
		if (!turn) return;

		const epoch = ++suggestionEpoch;
		currentSuggestions = [];
		hideSuggestionWidget(ctx);

		const key = suggestCacheKey(turn.ask, turn.reply);
		const replies = await suggestionCache.getOrLoad(key, async () => {
			const prompt = buildSuggestPrompt(turn.ask, turn.reply);
			const signal = AbortSignal.timeout(SUGGEST_TIMEOUT_MS);
			const stream = ctx.modelRegistry.streamSimple(
				model,
				{
					systemPrompt: SUGGEST_SYSTEM,
					messages: [
						{
							role: "user",
							content: [{ type: "text", text: prompt }],
							timestamp: Date.now(),
						},
					],
				},
				{ signal, reasoning: "minimal", cacheRetention: "none" },
			);
			const response = await stream.result();
			if (signal.aborted) {
				throw new Error("suggestion request timed out");
			}
			if (response.stopReason === "error") {
				throw new Error(response.errorMessage || "model request failed");
			}
			if (response.stopReason === "aborted") {
				throw new Error("suggestion request aborted");
			}
			const rawText = (response.content ?? [])
				.filter((block): block is { type: "text"; text: string } => block.type === "text")
				.map((block) => block.text)
				.join("\n");
			return parseReplies(rawText);
		});

		if (replies === undefined) return;
		if (epoch !== suggestionEpoch) return;
		if (ctx.hasUI === false) return;
		showSuggestions(replies, ctx);
	}

	function registerSuggestionShortcuts(): void {
		for (const { key, index } of SUGGEST_SHORTCUTS) {
			pi.registerShortcut(key as ShortcutKey, {
				description: `把第 ${index + 1} 条建议回复填入输入框`,
				handler: (shortcutCtx) => {
					acceptSuggestion(index, shortcutCtx);
				},
			});
		}
	}

	async function optimizeDraft(draft: string, ctx: ExtensionContext): Promise<void> {
		const model = ctx.model;
		if (!model) {
			ctx.ui.notify("没有可用模型，请先用 /model 选择模型。", "warning");
			return;
		}

		const modelDraft = truncateDraft(draft);
		const userMessage = buildOptimizerUserMessage(modelDraft, {
			cwd: ctx.cwd,
			sessionName: ctx.sessionManager?.getSessionName?.(),
			recentMessages: extractRecentMessagesFromBranch(ctx.sessionManager?.getBranch?.() ?? []),
		});

		const signal = AbortSignal.timeout(TIMEOUT_MS);
		ctx.ui.setStatus(STATUS_KEY, "优化中…");
		try {
			const stream = ctx.modelRegistry.streamSimple(
				model,
				{
					systemPrompt: OPTIMIZER_SYSTEM_PROMPT,
					messages: [
						{
							role: "user",
							content: [{ type: "text", text: userMessage }],
							timestamp: Date.now(),
						},
					],
				},
				{ signal, reasoning: "minimal", cacheRetention: "none" },
			);
			const response = await stream.result();

			if (signal.aborted) {
				ctx.ui.notify("优化超时（45 秒），请重试。", "error");
				return;
			}
			if (response.stopReason === "error") {
				throw new Error(response.errorMessage || "模型请求失败");
			}
			if (response.stopReason === "aborted") {
				ctx.ui.notify("优化请求已中止，请重试。", "error");
				return;
			}

			const rawText = response.content
				.filter((block): block is { type: "text"; text: string } => block.type === "text")
				.map((block) => block.text)
				.join("\n");
			const finalized = finalizeOptimizedText(rawText, draft, modelDraft);
			const result = finalized.text;
			const missingTokens = finalized.missingTokens;

			lastOriginal = draft;
			if (missingTokens.length > 0) {
				ctx.ui.setEditorText(draft);
				ctx.ui.notify(
					`优化结果缺少必须保留的内容（${formatMissingTokens(missingTokens)}），已回退并保留原文。`,
					"warning",
				);
				return;
			}

			ctx.ui.setEditorText(result);

			if (finalized.isEmpty) {
				ctx.ui.notify("模型没有返回内容，已保留原文。", "warning");
			} else if (result === draft) {
				ctx.ui.notify("优化完成，内容未变；/revert 可还原原文。", "info");
			} else {
				ctx.ui.notify("已写回输入框，检查后按回车发送；/revert 可还原原文。", "info");
			}
		} catch (error) {
			if (signal.aborted) {
				ctx.ui.notify("优化超时（45 秒），请重试。", "error");
			} else {
				ctx.ui.notify(`优化失败：${describeError(error)}`, "error");
			}
		} finally {
			ctx.ui.setStatus(STATUS_KEY, undefined);
		}
	}

	async function runOptimize(draft: string, ctx: ExtensionContext): Promise<void> {
		if (draft.trim().length === 0) {
			const shortcutHint = activeShortcut
				? `，或在输入框写好后按 ${formatShortcutLabel(activeShortcut)}`
				: "";
			ctx.ui.notify(`没有可优化的草稿。用 /optimize 后面直接跟你的提示词${shortcutHint}。`, "warning");
			return;
		}
		if (optimizing) {
			ctx.ui.notify("正在优化中，请稍候。", "warning");
			return;
		}

		optimizing = true;
		try {
			await optimizeDraft(draft, ctx);
		} catch (error) {
			ctx.ui.notify(`优化失败：${describeError(error)}`, "error");
		} finally {
			optimizing = false;
		}
	}

	pi.registerCommand("optimize", {
		description: "优化输入框草稿并写回输入框（不自动发送）",
		handler: async (args, ctx) => {
			const editorDraft = ctx.ui.getEditorText();
			const draft = editorDraft.trim().length > 0 ? editorDraft : args.trim();
			await runOptimize(draft, ctx);
		},
	});

	pi.registerCommand("revert", {
		description: "还原上一次优化前的原文到输入框",
		handler: async (_args, ctx) => {
			try {
				if (lastOriginal === undefined) {
					ctx.ui.notify("没有可还原的原文。", "info");
					return;
				}
				ctx.ui.setEditorText(lastOriginal);
				ctx.ui.notify("已还原上一次优化前的原文。", "info");
			} catch (error) {
				ctx.ui.notify(`还原失败：${describeError(error)}`, "error");
			}
		},
	});

	pi.registerCommand("suggest", {
		description: "用键盘选择当前建议回复并填入输入框",
		handler: async (_args, ctx) => {
			if (currentSuggestions.length === 0) {
				ctx.ui.notify("当前没有建议回复。", "warning");
				return;
			}
			const replies = [...currentSuggestions];
			try {
				const choice = await ctx.ui.select("选择建议回复（回车填入）", replies);
				if (choice === undefined) return;
				const index = replies.indexOf(choice);
				if (index >= 0) acceptSuggestion(index, ctx);
			} catch (error) {
				ctx.ui.notify(`选择建议回复失败：${describeError(error)}`, "error");
			}
		},
	});

	pi.registerFlag(SHORTCUT_FLAG, {
		description: "快捷键：优化输入框草稿（Pi KeyId 格式，例如 ctrl+alt+p；off 表示关闭）",
		type: "string",
	});

	// getSettings() and CLI flag values are only available once extensions are
	// bound, so resolve the shortcut on session_start before the UI reads
	// registered shortcuts. Pi clears the editor before an extension command
	// runs, so the shortcut is how a draft still in the input box is optimized.
	pi.on("agent_start", (_event, ctx) => {
		clearSuggestions(ctx);
	});

	pi.on("input", (_event, ctx) => {
		clearSuggestions(ctx);
	});

	pi.on("agent_settled", (event, ctx) => {
		if (event.aborted) return;
		if (ctx.hasUI === false) return;
		void generateSuggestions(ctx).catch((error: unknown) => {
			const message = error instanceof Error ? error.message : String(error);
			console.warn(`[prompt-optimizer] suggestion request failed: ${message}`);
		});
	});

	pi.on("session_start", (_event, ctx) => {
		if (shortcutResolved) return;
		shortcutResolved = true;
		registerSuggestionShortcuts();

		let settings: unknown;
		try {
			settings = pi.getSettings();
		} catch {
			settings = undefined;
		}

		const choice = resolveShortcutChoice({
			flag: pi.getFlag(SHORTCUT_FLAG),
			env: process.env[SHORTCUT_ENV],
			settings: readShortcutFromSettings(settings),
		});

		let keyToRegister: string;
		if (choice.kind === "invalid") {
			activeShortcut = choice.fallback;
			keyToRegister = choice.fallback;
			ctx.ui.notify(
				`快捷键配置 "${choice.value}"（来自 ${formatShortcutSource(choice.source)}）无效，已回退到默认快捷键 ${formatShortcutLabel(choice.fallback)}。合法示例：ctrl+alt+p，或设为 off 关闭快捷键。`,
				"warning",
			);
		} else if (choice.kind === "off") {
			activeShortcut = undefined;
			return;
		} else {
			activeShortcut = choice.key;
			keyToRegister = choice.key;
		}

		pi.registerShortcut(keyToRegister as ShortcutKey, {
			description: "优化输入框草稿",
			handler: async (shortcutCtx) => {
				await runOptimize(shortcutCtx.ui.getEditorText(), shortcutCtx);
			},
		});
	});
}

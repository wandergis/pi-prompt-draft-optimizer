import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";

import { cleanOptimizedText } from "../../src/clean.js";
import { OPTIMIZER_SYSTEM_PROMPT } from "../../src/prompt.js";

const TIMEOUT_MS = 45_000;
const STATUS_KEY = "prompt-optimizer";
const OPTIMIZE_SHORTCUT = "ctrl+shift+o";

function describeError(error: unknown): string {
	if (error instanceof Error) {
		return error.message || error.name;
	}
	return String(error);
}

export default function promptOptimizerExtension(pi: ExtensionAPI) {
	let lastOriginal: string | undefined;
	let optimizing = false;

	async function optimizeDraft(draft: string, ctx: ExtensionContext): Promise<void> {
		const model = ctx.model;
		if (!model) {
			ctx.ui.notify("没有可用模型，请先用 /model 选择模型。", "warning");
			return;
		}

		const signal = AbortSignal.timeout(TIMEOUT_MS);
		ctx.ui.setStatus(STATUS_KEY, "优化中…");
		try {
			const response = await ctx.modelRegistry.complete(
				model,
				{
					systemPrompt: OPTIMIZER_SYSTEM_PROMPT,
					messages: [
						{
							role: "user",
							content: [{ type: "text", text: draft }],
							timestamp: Date.now(),
						},
					],
				},
				{ signal, cacheRetention: "none" },
			);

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
			const result = cleanOptimizedText(rawText, draft);

			lastOriginal = draft;
			ctx.ui.setEditorText(result);

			if (!rawText.trim()) {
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
			ctx.ui.notify(
				"输入框没有可优化的草稿。保留草稿后按 Ctrl+Shift+O，或用 /optimize <草稿> 传入文本。",
				"warning",
			);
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

	// Pi clears the editor before an extension command runs, so the shortcut is
	// the way to optimize a draft that is still sitting in the input box.
	pi.registerShortcut(OPTIMIZE_SHORTCUT, {
		description: "优化输入框草稿",
		handler: async (ctx) => {
			await runOptimize(ctx.ui.getEditorText(), ctx);
		},
	});
}

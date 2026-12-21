import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { describe, expect, it, vi } from "vitest";

import promptOptimizerExtension from "../extensions/prompt-optimizer/index.js";

type CommandHandler = (args: string, ctx: ExtensionContext) => Promise<void>;
type ShortcutHandler = (ctx: ExtensionContext) => Promise<void> | void;

function stopResponse(text: string) {
	return { stopReason: "stop", content: [{ type: "text", text }] };
}

function createHarness(completeImpl: (model: unknown, context: any, options: any) => Promise<any>) {
	const commands = new Map<string, { description?: string; handler: CommandHandler }>();
	const shortcuts = new Map<string, { description?: string; handler: ShortcutHandler }>();
	const fakePi = {
		registerCommand: (name: string, options: { description?: string; handler: CommandHandler }) => {
			commands.set(name, options);
		},
		registerShortcut: (key: string, options: { description?: string; handler: ShortcutHandler }) => {
			shortcuts.set(key, options);
		},
	} as unknown as ExtensionAPI;

	promptOptimizerExtension(fakePi);

	const editor = { text: "" };
	const statuses: Array<{ key: string; text: string | undefined }> = [];
	const notifications: Array<{ message: string; type: string | undefined }> = [];
	const ui = {
		getEditorText: () => editor.text,
		setEditorText: (text: string) => {
			editor.text = text;
		},
		setStatus: (key: string, text: string | undefined) => {
			statuses.push({ key, text });
		},
		notify: (message: string, type?: string) => {
			notifications.push({ message, type });
		},
	};
	const complete = vi.fn(completeImpl);
	const ctx = {
		ui,
		model: { provider: "mock", id: "mock-model" },
		modelRegistry: { complete },
	} as unknown as ExtensionContext;

	return { commands, shortcuts, editor, statuses, notifications, complete, ctx };
}

describe("prompt optimizer extension", () => {
	it("optimizes the editor draft, clears status, and reverts", async () => {
		const h = createHarness(async () => stopResponse('```markdown\n"优化后的提示词"\n```'));
		h.editor.text = "原来的草稿";

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.complete).toHaveBeenCalledTimes(1);
		const [model, context, options] = h.complete.mock.calls[0]!;
		expect(model).toBe(h.ctx.model);
		expect(context.systemPrompt).toContain("提示词优化器");
		expect(context.messages).toHaveLength(1);
		expect(context.messages[0].role).toBe("user");
		expect(context.messages[0].content).toEqual([{ type: "text", text: "原来的草稿" }]);
		expect(context.tools).toBeUndefined();
		expect(options.cacheRetention).toBe("none");
		expect(options.signal).toBeInstanceOf(AbortSignal);

		expect(h.editor.text).toBe("优化后的提示词");
		expect(h.statuses).toEqual([
			{ key: "prompt-optimizer", text: "优化中…" },
			{ key: "prompt-optimizer", text: undefined },
		]);
		expect(h.notifications.at(-1)?.type).toBe("info");
		expect(h.notifications.at(-1)?.message).toContain("/revert");

		await h.commands.get("revert")!.handler("", h.ctx);
		expect(h.editor.text).toBe("原来的草稿");
		expect(h.notifications.at(-1)?.message).toContain("已还原");
	});

	it("warns and returns when the draft is empty", async () => {
		const h = createHarness(async () => stopResponse("x"));
		h.editor.text = "   ";

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.complete).not.toHaveBeenCalled();
		expect(h.editor.text).toBe("   ");
		expect(h.statuses).toEqual([]);
		expect(h.notifications).toHaveLength(1);
		expect(h.notifications[0]!.type).toBe("warning");
	});

	it("warns when no model is available", async () => {
		const h = createHarness(async () => stopResponse("x"));
		h.editor.text = "draft";
		(h.ctx as { model?: unknown }).model = undefined;

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.complete).not.toHaveBeenCalled();
		expect(h.editor.text).toBe("draft");
		expect(h.statuses).toEqual([]);
		expect(h.notifications[0]!.type).toBe("warning");
	});

	it("notifies a readable error when the model returns an error", async () => {
		const h = createHarness(async () => ({
			stopReason: "error",
			errorMessage: "401 Unauthorized",
			content: [],
		}));
		h.editor.text = "draft";

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.editor.text).toBe("draft");
		expect(h.notifications.at(-1)).toEqual({ message: "优化失败：401 Unauthorized", type: "error" });
		expect(h.statuses.at(-1)).toEqual({ key: "prompt-optimizer", text: undefined });

		await h.commands.get("revert")!.handler("", h.ctx);
		expect(h.notifications.at(-1)?.message).toContain("没有可还原");
	});

	it("does not throw and reports a rejected request", async () => {
		const h = createHarness(async () => {
			throw new Error("network down");
		});
		h.editor.text = "draft";

		await expect(h.commands.get("optimize")!.handler("", h.ctx)).resolves.toBeUndefined();

		expect(h.notifications.at(-1)).toEqual({ message: "优化失败：network down", type: "error" });
		expect(h.statuses.at(-1)).toEqual({ key: "prompt-optimizer", text: undefined });
	});

	it("handles an aborted model response", async () => {
		const h = createHarness(async () => ({ stopReason: "aborted", content: [] }));
		h.editor.text = "draft";

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.notifications.at(-1)).toEqual({ message: "优化请求已中止，请重试。", type: "error" });
		expect(h.statuses.at(-1)).toEqual({ key: "prompt-optimizer", text: undefined });
		expect(h.editor.text).toBe("draft");
	});

	it("optimizes the draft through the Ctrl+Shift+O shortcut", async () => {
		const h = createHarness(async () => stopResponse("更清晰的提示词"));
		h.editor.text = "草稿";

		const shortcut = h.shortcuts.get("ctrl+shift+o");
		expect(shortcut).toBeDefined();
		await shortcut!.handler(h.ctx);

		expect(h.editor.text).toBe("更清晰的提示词");
		expect(h.statuses.at(-1)!.text).toBeUndefined();
		expect(h.notifications.at(-1)!.type).toBe("info");
	});

	it("warns when the shortcut runs on an empty editor", async () => {
		const h = createHarness(async () => stopResponse("x"));
		h.editor.text = "";

		await h.shortcuts.get("ctrl+shift+o")!.handler(h.ctx);

		expect(h.complete).not.toHaveBeenCalled();
		expect(h.notifications.at(-1)?.type).toBe("warning");
	});

	it("accepts the draft as /optimize arguments when the editor is empty", async () => {
		const h = createHarness(async () => stopResponse("优化结果"));

		await h.commands.get("optimize")!.handler("  这段话很啰嗦  ", h.ctx);

		expect(h.complete).toHaveBeenCalledTimes(1);
		expect(h.complete.mock.calls[0]![1].messages[0].content).toEqual([
			{ type: "text", text: "这段话很啰嗦" },
		]);
		expect(h.editor.text).toBe("优化结果");
	});

	it("keeps the original draft when the model returns no text", async () => {
		const h = createHarness(async () => stopResponse("   "));
		h.editor.text = "原稿";

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.editor.text).toBe("原稿");
		expect(h.notifications.at(-1)!.type).toBe("warning");
		expect(h.statuses.at(-1)!.text).toBeUndefined();
	});

	it("notifies when /revert has nothing to restore", async () => {
		const h = createHarness(async () => stopResponse("x"));

		await h.commands.get("revert")!.handler("", h.ctx);

		expect(h.notifications).toEqual([{ message: "没有可还原的原文。", type: "info" }]);
	});
});

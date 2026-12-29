import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import promptOptimizerExtension from "../extensions/prompt-optimizer/index.js";
import { SHORTCUT_ENV, SHORTCUT_FLAG } from "../src/shortcut.js";
import { SUGGEST_SYSTEM, SUGGESTIONS_ENV } from "../src/suggest.js";

type CommandHandler = (args: string, ctx: ExtensionContext) => Promise<void>;
type ShortcutHandler = (ctx: ExtensionContext) => Promise<void> | void;
type EventHandler = (event: unknown, ctx: ExtensionContext) => Promise<void> | void;

function stopResponse(text: string) {
	return { stopReason: "stop", content: [{ type: "text", text }] };
}

type HarnessOptions = {
	flag?: unknown;
	settings?: unknown;
	branch?: unknown[];
};

function createHarness(
	completeImpl: (model: unknown, context: any, options: any) => Promise<any>,
	options: HarnessOptions = {},
) {
	const commands = new Map<string, { description?: string; handler: CommandHandler }>();
	const shortcuts = new Map<string, { description?: string; handler: ShortcutHandler }>();
	const flags = new Map<string, { description?: string; type: string; default?: unknown }>();
	const eventHandlers = new Map<string, EventHandler[]>();

	const fakePi = {
		registerCommand: (name: string, commandOptions: { description?: string; handler: CommandHandler }) => {
			commands.set(name, commandOptions);
		},
		registerShortcut: (key: string, shortcutOptions: { description?: string; handler: ShortcutHandler }) => {
			shortcuts.set(key, shortcutOptions);
		},
		registerFlag: (name: string, flagOptions: { description?: string; type: string; default?: unknown }) => {
			flags.set(name, flagOptions);
		},
		getFlag: (name: string) => (name === SHORTCUT_FLAG ? options.flag : undefined),
		getSettings: () => options.settings ?? {},
		on: (event: string, handler: EventHandler) => {
			const handlers = eventHandlers.get(event) ?? [];
			handlers.push(handler);
			eventHandlers.set(event, handlers);
		},
	} as unknown as ExtensionAPI;

	promptOptimizerExtension(fakePi);

	const editor = { text: "" };
	const statuses: Array<{ key: string; text: string | undefined }> = [];
	const notifications: Array<{ message: string; type: string | undefined }> = [];
	const widgets: Array<{ key: string; content: string[] | undefined; options?: unknown }> = [];
	const ui = {
		getEditorText: () => editor.text,
		setEditorText: (text: string) => {
			editor.text = text;
		},
		setStatus: (key: string, text: string | undefined) => {
			statuses.push({ key, text });
		},
		setWidget: (key: string, content: string[] | undefined, widgetOptions?: unknown) => {
			widgets.push({ key, content, options: widgetOptions });
		},
		notify: (message: string, type?: string) => {
			notifications.push({ message, type });
		},
	};
	const streamSimple = vi.fn((model: unknown, context: any, options: any) => ({
		result: async () => completeImpl(model, context, options),
	}));
	const ctx = {
		ui,
		hasUI: true,
		model: { provider: "mock", id: "mock-model" },
		modelRegistry: { streamSimple },
		sessionManager: {
			getBranch: () => options.branch ?? [],
		},
	} as unknown as ExtensionContext;

	const emit = async (event: string, payload: Record<string, unknown> = {}) => {
		for (const handler of eventHandlers.get(event) ?? []) {
			await handler({ type: event, ...payload }, ctx);
		}
	};

	const startSession = async () => {
		await emit("session_start", { reason: "startup" });
	};

	return {
		commands,
		shortcuts,
		flags,
		editor,
		statuses,
		notifications,
		widgets,
		streamSimple,
		ctx,
		emit,
		startSession,
	};
}

describe("prompt optimizer extension", () => {
	beforeEach(() => {
		vi.stubEnv(SHORTCUT_ENV, "");
		vi.stubEnv(SUGGESTIONS_ENV, "");
	});

	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it("optimizes the editor draft, clears status, and reverts", async () => {
		const h = createHarness(async () => stopResponse('```markdown\n"优化后的提示词"\n```'));
		h.editor.text = "原来的草稿";

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.streamSimple).toHaveBeenCalledTimes(1);
		const [model, context, options] = h.streamSimple.mock.calls[0]!;
		expect(model).toBe(h.ctx.model);
		expect(context.systemPrompt).toContain("prompt optimizer");
		expect(context.systemPrompt).toContain("EXACT SAME LANGUAGE");
		expect(context.messages).toHaveLength(1);
		expect(context.messages[0].role).toBe("user");
		expect(context.messages[0].content).toEqual([{ type: "text", text: "原来的草稿" }]);
		expect(context.tools).toBeUndefined();
		expect(options.cacheRetention).toBe("none");
		expect(options.reasoning).toBe("minimal");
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

		expect(h.streamSimple).not.toHaveBeenCalled();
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

		expect(h.streamSimple).not.toHaveBeenCalled();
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

	it("registers the optimize-shortcut CLI flag", () => {
		const h = createHarness(async () => stopResponse("x"));
		expect(h.flags.get(SHORTCUT_FLAG)?.type).toBe("string");
	});

	it("registers the default shortcut on session_start", async () => {
		const h = createHarness(async () => stopResponse("x"));

		expect(h.shortcuts.size).toBe(0);
		await h.startSession();

		expect([...h.shortcuts.keys()]).toEqual(["alt+1", "alt+2", "alt+3", "ctrl+alt+o"]);
		expect(h.notifications).toHaveLength(0);
	});

	it("optimizes the draft through the Ctrl+Alt+O shortcut", async () => {
		const h = createHarness(async () => stopResponse("更清晰的提示词"));
		await h.startSession();
		h.editor.text = "草稿";

		const shortcut = h.shortcuts.get("ctrl+alt+o");
		expect(shortcut).toBeDefined();
		await shortcut!.handler(h.ctx);

		expect(h.editor.text).toBe("更清晰的提示词");
		expect(h.statuses.at(-1)!.text).toBeUndefined();
		expect(h.notifications.at(-1)!.type).toBe("info");
	});

	it("uses the env shortcut and leaves the default key unregistered", async () => {
		vi.stubEnv(SHORTCUT_ENV, "ctrl+alt+p");
		const h = createHarness(async () => stopResponse("优化后的草稿"));

		await h.startSession();

		expect(h.shortcuts.has("ctrl+alt+p")).toBe(true);
		expect(h.shortcuts.has("ctrl+alt+o")).toBe(false);
		h.editor.text = "草稿";
		await h.shortcuts.get("ctrl+alt+p")!.handler(h.ctx);
		expect(h.editor.text).toBe("优化后的草稿");
	});

	it("uses the shortcut from settings.json", async () => {
		const h = createHarness(async () => stopResponse("x"), {
			settings: { promptOptimizer: { shortcut: " Ctrl+Shift+U " } },
		});

		await h.startSession();

		expect([...h.shortcuts.keys()]).toContain("ctrl+shift+u");
		expect(h.notifications).toHaveLength(0);
	});

	it("prefers CLI flag over env and settings", async () => {
		vi.stubEnv(SHORTCUT_ENV, "ctrl+alt+p");
		const h = createHarness(async () => stopResponse("x"), {
			flag: "alt+enter",
			settings: { promptOptimizer: { shortcut: "ctrl+shift+u" } },
		});

		await h.startSession();

		expect([...h.shortcuts.keys()]).toContain("alt+enter");
		expect(h.shortcuts.has("ctrl+alt+o")).toBe(false);
	});

	it("prefers env over settings", async () => {
		vi.stubEnv(SHORTCUT_ENV, "ctrl+alt+p");
		const h = createHarness(async () => stopResponse("x"), {
			settings: { promptOptimizer: { shortcut: "ctrl+shift+u" } },
		});

		await h.startSession();

		expect([...h.shortcuts.keys()]).toContain("ctrl+alt+p");
		expect(h.shortcuts.has("ctrl+alt+o")).toBe(false);
	});

	it("notifies and falls back to the default shortcut on an invalid value", async () => {
		vi.stubEnv(SHORTCUT_ENV, "ctrl+ctrl+a");
		const h = createHarness(async () => stopResponse("x"));

		await expect(h.startSession()).resolves.toBeUndefined();

		expect([...h.shortcuts.keys()]).toContain("ctrl+alt+o");
		expect(h.notifications).toHaveLength(1);
		expect(h.notifications[0]!.type).toBe("warning");
		expect(h.notifications[0]!.message).toContain("无效");
		expect(h.notifications[0]!.message).toContain("Ctrl+Alt+O");
	});

	it("skips shortcut registration when configured as off", async () => {
		vi.stubEnv(SHORTCUT_ENV, "OFF");
		const h = createHarness(async () => stopResponse("优化结果"));

		await h.startSession();

		expect(h.shortcuts.has("ctrl+alt+o")).toBe(false);
		expect([...h.shortcuts.keys()]).toEqual(["alt+1", "alt+2", "alt+3"]);
		expect(h.notifications).toHaveLength(0);

		await h.commands.get("optimize")!.handler("帮我看看这个报错", h.ctx);
		expect(h.editor.text).toBe("优化结果");
		expect(h.streamSimple).toHaveBeenCalledTimes(1);

		h.editor.text = "";
		const before = h.notifications.length;
		await h.commands.get("optimize")!.handler("", h.ctx);
		expect(h.notifications).toHaveLength(before + 1);
		expect(h.notifications.at(-1)?.type).toBe("warning");
		expect(h.notifications.at(-1)?.message).not.toContain("按");
	});

	it("mentions the configured shortcut in the empty-draft hint", async () => {
		const h = createHarness(async () => stopResponse("x"), { flag: "alt+enter" });
		await h.startSession();

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.notifications.at(-1)?.message).toContain("Alt+Enter");
	});

	it("warns when the shortcut runs on an empty editor", async () => {
		const h = createHarness(async () => stopResponse("x"));
		await h.startSession();
		h.editor.text = "";

		await h.shortcuts.get("ctrl+alt+o")!.handler(h.ctx);

		expect(h.streamSimple).not.toHaveBeenCalled();
		expect(h.notifications.at(-1)?.type).toBe("warning");
	});

	it("accepts the draft as /optimize arguments when the editor is empty", async () => {
		const h = createHarness(async () => stopResponse("优化结果"));

		await h.commands.get("optimize")!.handler("  这段话很啰嗦  ", h.ctx);

		expect(h.streamSimple).toHaveBeenCalledTimes(1);
		expect(h.streamSimple.mock.calls[0]![1].messages[0].content).toEqual([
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

	it("includes session context before the draft in the user message", async () => {
		const h = createHarness(async () => stopResponse("优化后的草稿"));
		const ctx = h.ctx as unknown as { cwd?: string; sessionManager?: unknown };
		ctx.cwd = "/repo/demo";
		ctx.sessionManager = {
			getSessionName: () => "修复登录",
			getBranch: () => [
				{ type: "message", message: { role: "user", content: "登录为什么会失败？" } },
				{
					type: "message",
					message: {
						role: "assistant",
						content: [
							{ type: "thinking", thinking: "先看一下认证逻辑" },
							{ type: "text", text: "我先检查 auth.ts" },
						],
					},
				},
				{ type: "message", message: { role: "toolResult", content: "tool output" } },
			],
		};
		h.editor.text = "帮我修一下登录";

		await h.commands.get("optimize")!.handler("", h.ctx);

		const messageText = h.streamSimple.mock.calls[0]![1].messages[0].content[0].text as string;
		expect(messageText).toContain("<context>");
		expect(messageText).toContain("cwd: /repo/demo");
		expect(messageText).toContain("session: 修复登录");
		expect(messageText).toContain("recent messages:");
		expect(messageText).toContain("user: 登录为什么会失败？");
		expect(messageText).toContain("assistant: 我先检查 auth.ts");
		expect(messageText).not.toContain("先看一下认证逻辑");
		expect(messageText).not.toContain("tool output");
		expect(messageText).toMatch(/<\/context>\n\n帮我修一下登录$/);
	});

	it("omits the context block when no context is available", async () => {
		const h = createHarness(async () => stopResponse("优化后的草稿"));
		h.editor.text = "原始草稿";

		await h.commands.get("optimize")!.handler("", h.ctx);

		const messageText = h.streamSimple.mock.calls[0]![1].messages[0].content[0].text as string;
		expect(messageText).toBe("原始草稿");
	});

	it("truncates drafts at 24000 characters before sending them to the model", async () => {
		const h = createHarness(async () => stopResponse("优化结果"));
		const draft = `${"a".repeat(24_010)}TAIL`;
		h.editor.text = draft;

		await h.commands.get("optimize")!.handler("", h.ctx);

		const messageText = h.streamSimple.mock.calls[0]![1].messages[0].content[0].text as string;
		expect(messageText).toBe("a".repeat(24_000));
		expect(messageText).not.toContain("TAIL");
	});

	it("warns and keeps the original draft when preserved tokens are missing", async () => {
		const draft = "帮我看看 @src/app.ts 的报错，跑一下 /test --watch：\n```ts\nconst x = 1;\n```";
		const h = createHarness(async () => stopResponse("帮我检查代码并运行测试。"));
		h.editor.text = draft;

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.editor.text).toBe(draft);
		expect(h.notifications.at(-1)?.type).toBe("warning");
		expect(h.notifications.at(-1)?.message).toContain("@src/app.ts");
		expect(h.notifications.at(-1)?.message).toContain("已回退");
		expect(h.statuses.at(-1)).toEqual({ key: "prompt-optimizer", text: undefined });
	});

	it("writes back the result when preserved tokens are kept", async () => {
		const draft = "帮我看看 @src/app.ts 的报错，跑一下 /test --watch：\n```ts\nconst x = 1;\n```";
		const optimized = "请检查 @src/app.ts 的报错，然后运行 /test --watch：\n```ts\nconst x = 1;\n```";
		const h = createHarness(async () => stopResponse(optimized));
		h.editor.text = draft;

		await h.commands.get("optimize")!.handler("", h.ctx);

		expect(h.editor.text).toBe(optimized);
		expect(h.notifications.at(-1)?.type).toBe("info");
		expect(h.notifications.at(-1)?.message).toContain("已写回输入框");
	});
	describe("auto reply suggestions", () => {
		const assistantText = "已经修好，要提交吗？";
		const branch = [
			{ type: "message", message: { role: "user", content: "帮我修一下登录" } },
			{
				type: "message",
				message: {
					role: "assistant",
					content: [
						{ type: "thinking", thinking: "检查认证逻辑" },
						{ type: "text", text: assistantText },
					],
				},
			},
		];

		it("calls the model on agent_settled and shows the widget", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧","先跑测试"]}'), { branch });
			await h.startSession();

			await h.emit("agent_settled", { aborted: false });

			await vi.waitFor(() => {
				expect(h.widgets.some((widget) => widget.key === "prompt-suggestions" && widget.content)).toBe(true);
			});
			expect(h.streamSimple).toHaveBeenCalledTimes(1);
			const [model, context, requestOptions] = h.streamSimple.mock.calls[0]!;
			expect(model).toBe(h.ctx.model);
			expect(context.systemPrompt).toBe(SUGGEST_SYSTEM);
			expect(context.messages).toHaveLength(1);
			expect(context.messages[0].role).toBe("user");
			const promptText = context.messages[0].content[0].text as string;
			expect(promptText).toContain("The user's last message:");
			expect(promptText).toContain("帮我修一下登录");
			expect(promptText).toContain("The agent's last message:");
			expect(promptText).toContain(assistantText);
			expect(promptText).not.toContain("检查认证逻辑");
			expect(requestOptions.reasoning).toBe("minimal");
			expect(requestOptions.cacheRetention).toBe("none");
			expect(requestOptions.signal).toBeInstanceOf(AbortSignal);

			const shown = h.widgets.find((widget) => widget.content) ?? h.widgets.at(-1)!;
			expect(shown.content).toEqual(["建议回复：", "1) 提交吧", "2) 先跑测试"]);
			expect(shown.options).toEqual({ placement: "belowEditor" });
			expect(h.notifications).toHaveLength(0);
		});

		it("skips aborted runs", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧"]}'), { branch });

			await h.emit("agent_settled", { aborted: true });
			await Promise.resolve();

			expect(h.streamSimple).not.toHaveBeenCalled();
			expect(h.widgets).toHaveLength(0);
		});

		it("skips when there is no UI", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧"]}'), { branch });
			(h.ctx as unknown as { hasUI: boolean }).hasUI = false;

			await h.emit("agent_settled", { aborted: false });
			await Promise.resolve();

			expect(h.streamSimple).not.toHaveBeenCalled();
			expect(h.widgets).toHaveLength(0);
		});

		it("does nothing when suggestions are disabled in settings", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧"]}'), {
				branch,
				settings: { promptOptimizer: { suggestions: false } },
			});

			await h.emit("agent_settled", { aborted: false });
			await Promise.resolve();

			expect(h.streamSimple).not.toHaveBeenCalled();
			expect(h.widgets).toHaveLength(0);
		});

		it("does nothing when the branch ends with a user message", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧"]}'), {
				branch: [
					{ type: "message", message: { role: "user", content: "修一下" } },
					{ type: "message", message: { role: "assistant", content: [{ type: "text", text: assistantText }] } },
					{ type: "message", message: { role: "user", content: "算了，先别提交" } },
				],
			});

			await h.emit("agent_settled", { aborted: false });
			await Promise.resolve();

			expect(h.streamSimple).not.toHaveBeenCalled();
			expect(h.widgets).toHaveLength(0);
		});

		it("fills the editor with the chosen suggestion and clears the widget", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧","先跑测试"]}'), { branch });
			await h.startSession();
			await h.emit("agent_settled", { aborted: false });
			await vi.waitFor(() => {
				expect(h.widgets.some((widget) => widget.content)).toBe(true);
			});

			expect(h.shortcuts.has("alt+1")).toBe(true);
			await h.shortcuts.get("alt+1")!.handler(h.ctx);

			expect(h.editor.text).toBe("提交吧");
			expect(h.widgets.at(-1)).toMatchObject({ key: "prompt-suggestions", content: undefined });

			await h.shortcuts.get("alt+3")!.handler(h.ctx);
			expect(h.editor.text).toBe("提交吧");
		});

		it("clears suggestions on input and agent_start", async () => {
			const h = createHarness(async () => stopResponse('{"replies":["提交吧"]}'), { branch });
			await h.emit("agent_settled", { aborted: false });
			await vi.waitFor(() => {
				expect(h.widgets.some((widget) => widget.content)).toBe(true);
			});

			await h.emit("input", { text: "新消息", source: "interactive" });
			expect(h.widgets.at(-1)).toMatchObject({ key: "prompt-suggestions", content: undefined });

			await h.emit("agent_settled", { aborted: false });
			await vi.waitFor(() => {
				expect(h.widgets.at(-1)?.content).toBeDefined();
			});
			await h.emit("agent_start", {});
			expect(h.widgets.at(-1)).toMatchObject({ key: "prompt-suggestions", content: undefined });
		});

		it("stays silent when the suggestion request fails", async () => {
			const h = createHarness(async () => ({ stopReason: "error", errorMessage: "boom", content: [] }), {
				branch,
			});
			const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

			await h.emit("agent_settled", { aborted: false });
			await vi.waitFor(() => {
				expect(warn).toHaveBeenCalled();
			});

			expect(h.widgets.some((widget) => widget.content)).toBe(false);
			expect(h.notifications).toHaveLength(0);
			warn.mockRestore();
		});
	});

});

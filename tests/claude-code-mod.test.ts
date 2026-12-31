import { expect, test } from "claude-code/testing";

// The test kit passes its own `on` to each test; only the stub signature matters here.
type TestOn = (name: string, stub: ($: any, e: any) => unknown) => unknown;

type TestDollar = {
	command: {
		run(input: {
			command: string;
			args: string;
			origin: { kind: "composer" };
			presentation: { isFullscreen: boolean; columns: number };
		}): Promise<{ text?: string; isTextDisplayOnly?: true }>;
	};
};

function runCommand($: TestDollar, command: string, args: string) {
	return $.command.run({
		command,
		args,
		origin: { kind: "composer" },
		presentation: { isFullscreen: false, columns: 80 },
	});
}

const USAGE = {
	input_tokens: 10,
	output_tokens: 5,
	cache_read_input_tokens: 0,
	cache_creation_input_tokens: 0,
};

type Captured = {
	prompt: string;
	system?: string;
	model: string;
	effort?: string;
	maxTokens?: number;
	timeoutMs?: number;
};

function reply(text: string) {
	return { value: { isAnswered: true as const, text, usage: USAGE } };
}

function answeredModel(on: TestOn, text: string, captured?: Captured[]) {
	on("model.complete", ($, e) => {
		captured?.push({
			prompt: e.prompt,
			system: e.system,
			model: e.model,
			effort: e.effort,
			maxTokens: e.maxTokens,
			timeoutMs: e.timeoutMs,
		});
		return reply(text);
	});
}

function stubSession(on: TestOn) {
	on("session.cwd", () => ({ value: "/work/project" }));
	on("session.model", () => ({ value: "sonnet" }));
	on("session.messages", () => ({
		value: [
			{ role: "user", text: "帮我看下登录接口", toolUses: [] },
			{ role: "assistant", text: "好的", toolUses: [] },
		],
	}));
}

function stubUi(on: TestOn) {
	const toasts: string[] = [];
	const statuses: Array<string | undefined> = [];
	on("ui.toast", ($, e) => {
		toasts.push(e.text);
		return { value: undefined };
	});
	on("ui.status", ($, e) => {
		statuses.push(e.text);
		return { value: undefined };
	});
	return { toasts, statuses };
}

function stubFill(on: TestOn, options: { isFilled?: boolean } = {}) {
	const fills: string[] = [];
	on("prompt.fill", ($, e) => {
		fills.push(e.text);
		if (options.isFilled === false) {
			// A hook's own refusal carries no cause; the engine's own causes
			// (no_composer, dialog, unanswered) are classified in src/fill.ts and
			// covered by test/fill.spec.ts.
			return { isFilled: false, text: "", cursor: 0 };
		}
		return { isFilled: true, text: e.text, cursor: e.text.length };
	});
	return fills;
}

test("/optimize <draft> rewrites the draft into the prompt box without sending", async ($, on) => {
	const captured: Captured[] = [];
	stubSession(on);
	const ui = stubUi(on);
	const fills = stubFill(on);
	answeredModel(on, "请检查 src/app.ts 的报错并运行测试。", captured);

	const answer = await runCommand($, "optimize", "帮我看看 src/app.ts 的报错，顺便跑下测试");

	expect(captured).toHaveLength(1);
	expect(captured[0]!.model).toBe("sonnet");
	expect(captured[0]!.effort).toBe("low");
	expect(captured[0]!.maxTokens).toBe(8192);
	expect(captured[0]!.timeoutMs).toBe(45000);
	expect(captured[0]!.prompt).toContain("<context>");
	expect(captured[0]!.prompt).toContain("cwd: /work/project");
	expect(captured[0]!.prompt).toContain("帮我看看 src/app.ts 的报错，顺便跑下测试");
	expect(captured[0]!.system).toContain("You are a prompt optimizer");

	expect(fills).toEqual(["请检查 src/app.ts 的报错并运行测试。"]);
	expect(answer.text).toBeUndefined();
	expect(ui.toasts.some((text) => text.includes("已写回输入框"))).toBe(true);
	expect(ui.statuses).toEqual(["优化中…", undefined]);
});

test("/optimize with no arguments reads the draft from the prompt box", async ($, on) => {
	stubSession(on);
	stubUi(on);
	const fills = stubFill(on);
	on("prompt.read", () => ({ value: { text: "把这段代码改清楚", cursor: 8 } }));
	answeredModel(on, "请把这段代码改写得更清晰易读。");

	await runCommand($, "optimize", "");

	expect(fills).toEqual(["请把这段代码改写得更清晰易读。"]);
});

test("falls back to the original draft when the model drops a required token", async ($, on) => {
	stubSession(on);
	const ui = stubUi(on);
	const fills = stubFill(on);
	answeredModel(on, "请查看相关报错。");

	const draft = "帮我看看 @src/app.ts 里 /compact 之后的报错";
	await runCommand($, "optimize", draft);

	expect(fills).toEqual([draft]);
	expect(ui.toasts.some((text) => text.includes("缺少必须保留的内容"))).toBe(true);
});

test("/revert restores the draft from before the last optimization", async ($, on) => {
	stubSession(on);
	stubUi(on);
	const fills = stubFill(on);
	answeredModel(on, "优化后的内容");

	await runCommand($, "optimize", "原始内容");
	expect(fills).toEqual(["优化后的内容"]);

	await runCommand($, "revert", "");
	expect(fills).toEqual(["优化后的内容", "原始内容"]);
});

test("keeps the draft and reports the failure when the model does not answer", async ($, on) => {
	stubSession(on);
	const ui = stubUi(on);
	const fills = stubFill(on);
	on("model.complete", () => ({ value: { isAnswered: false, reason: "empty-reply", usage: USAGE } }));

	const answer = await runCommand($, "optimize", "原始内容");

	expect(fills).toEqual([]);
	expect(answer.text).toContain("优化失败");
	expect(answer.isTextDisplayOnly).toBe(true);
	expect(ui.toasts.some((text) => text.includes("优化失败"))).toBe(true);
});

test("keeps the optimized prompt out of the transcript when the fill is refused", async ($, on) => {
	stubSession(on);
	const ui = stubUi(on);
	const fills = stubFill(on, { isFilled: false });
	answeredModel(on, "优化后的提示词");

	const answer = await runCommand($, "optimize", "原始提示词");

	expect(fills).toEqual(["优化后的提示词"]);
	expect(answer.text).toContain("未能写入");
	expect(answer.text).not.toContain("优化后的提示词");
	expect(answer.isTextDisplayOnly).toBe(true);
	expect(ui.toasts.some((text) => text.includes("未能写入"))).toBe(true);
});

test("does not print the draft when a fallback fill is refused", async ($, on) => {
	stubSession(on);
	const ui = stubUi(on);
	stubFill(on, { isFilled: false });
	answeredModel(on, "请查看相关报错。");

	const draft = "帮我看看 @src/app.ts 的报错";
	const answer = await runCommand($, "optimize", draft);

	expect(answer.text).toContain("未能写入");
	expect(answer.text).not.toContain(draft);
	expect(answer.isTextDisplayOnly).toBe(true);
	expect(ui.toasts.some((text) => text.includes("未能写入"))).toBe(true);
});

test("retries with the small model when the session model is refused", async ($, on) => {
	stubSession(on);
	stubUi(on);
	stubFill(on);
	const seen: string[] = [];
	on("model.complete", ($, e) => {
		seen.push(e.model);
		if (e.model === "haiku") return reply("优化后的内容");
		return { deny: "that model is not available here" };
	});

	await runCommand($, "optimize", "原始内容");

	expect(seen).toEqual(["sonnet", "haiku"]);
});

test("treats an aborted model call as a timeout", async ($, on) => {
	stubSession(on);
	const ui = stubUi(on);
	const fills = stubFill(on);
	on("model.complete", () => ({ value: { isAnswered: false, reason: "aborted", usage: USAGE } }));

	const answer = await runCommand($, "optimize", "原始内容");

	expect(fills).toEqual([]);
	expect(answer.text).toContain("超时");
	expect(ui.toasts.some((text) => text.includes("超时"))).toBe(true);
});

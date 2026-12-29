import { describe, expect, it, vi } from "vitest";

import {
	buildSuggestPrompt,
	cleanReply,
	extractLastTurn,
	parseReplies,
	resolveSuggestionsEnabled,
	SUGGEST_ASK_TAIL,
	SUGGEST_MAX_LENGTH,
	SUGGEST_REPLY_TAIL,
	SuggestionCache,
	suggestCacheKey,
} from "../src/suggest.js";

describe("cleanReply", () => {
	it("strips whitespace, list markers, markdown, quotes and trailing periods", () => {
		expect(cleanReply("  - **Run**   the [tests](https://example.com).  ")).toBe("Run the tests");
		expect(cleanReply('2) "Push it and open a PR。"')).toBe("Push it and open a PR");
		expect(cleanReply("• ~~old~~ `git status`")).toBe("old git status");
		expect(cleanReply("「改成用环境变量配置」")).toBe("改成用环境变量配置");
		expect(cleanReply("> 好，提交吧！")).toBe("好，提交吧！");
		expect(cleanReply("1、改成用环境变量配置")).toBe("改成用环境变量配置");
	});
});

describe("parseReplies", () => {
	it("parses a fenced JSON object surrounded by prose", () => {
		const raw = 'Here you go:\n```json\n{"replies": ["提交吧", "先跑测试"]}\n```\nDone.';
		expect(parseReplies(raw)).toEqual(["提交吧", "先跑测试"]);
	});

	it("cleans markdown and deduplicates case-insensitively", () => {
		const raw = JSON.stringify({
			replies: [
				"**Run tests**.",
				'"run tests"',
				"1. Push it",
				"[Open the PR](https://example.com)",
			],
		});
		expect(parseReplies(raw)).toEqual(["Run tests", "Push it", "Open the PR"]);
	});

	it("bounds suggestion length by characters", () => {
		const tooShort = "a";
		const atMin = "ok";
		const atMax = "x".repeat(SUGGEST_MAX_LENGTH);
		const tooLong = "y".repeat(SUGGEST_MAX_LENGTH + 1);
		const raw = JSON.stringify({ replies: [tooShort, atMin, atMax, tooLong] });
		expect(parseReplies(raw)).toEqual([atMin, atMax]);
	});

	it("counts emoji as one character", () => {
		const raw = JSON.stringify({ replies: ["😀".repeat(SUGGEST_MAX_LENGTH), "😀".repeat(SUGGEST_MAX_LENGTH + 1)] });
		expect(parseReplies(raw)).toEqual(["😀".repeat(SUGGEST_MAX_LENGTH)]);
	});

	it("returns at most three replies", () => {
		const raw = JSON.stringify({ replies: ["one", "two", "three", "four"] });
		expect(parseReplies(raw)).toEqual(["one", "two", "three"]);
	});

	it("skips non-string entries", () => {
		const raw = JSON.stringify({ replies: [null, 42, { text: "nope" }, "yes"] });
		expect(parseReplies(raw)).toEqual(["yes"]);
	});

	it("returns an empty list for broken or unexpected JSON", () => {
		expect(parseReplies("not json")).toEqual([]);
		expect(parseReplies("{")).toEqual([]);
		expect(parseReplies("[]")).toEqual([]);
		expect(parseReplies('{"replies": "nope"}')).toEqual([]);
		expect(parseReplies('{"replies": []}')).toEqual([]);
		expect(parseReplies("")).toEqual([]);
	});
});

describe("buildSuggestPrompt", () => {
	it("includes both messages in the prompt", () => {
		const prompt = buildSuggestPrompt("帮我修一下登录", "已经修好，要提交吗？");
		expect(prompt).toContain("The user's last message:\n\"\"\"\n帮我修一下登录\n\"\"\"");
		expect(prompt).toContain("The agent's last message:\n\"\"\"\n已经修好，要提交吗？\n\"\"\"");
		expect(prompt.endsWith("The user's likely next replies, as JSON:")).toBe(true);
	});

	it("omits the user block when the ask is empty", () => {
		const prompt = buildSuggestPrompt("  ", "What next?");
		expect(prompt).not.toContain("The user's last message");
		expect(prompt).toContain("What next?");
	});

	it("keeps only the tail of long messages with an ellipsis", () => {
		const ask = `${"a".repeat(SUGGEST_ASK_TAIL + 10)}ASK_TAIL`;
		const reply = `${"b".repeat(SUGGEST_REPLY_TAIL + 10)}REPLY_TAIL`;
		const prompt = buildSuggestPrompt(ask, reply);

		expect(prompt).toContain(`…${ask.slice(-SUGGEST_ASK_TAIL)}`);
		expect(prompt).toContain(`…${reply.slice(-SUGGEST_REPLY_TAIL)}`);
		expect(prompt).not.toContain("a".repeat(SUGGEST_ASK_TAIL + 1));
		expect(prompt).not.toContain("b".repeat(SUGGEST_REPLY_TAIL + 1));
	});
});

describe("extractLastTurn", () => {
	it("finds the last assistant text and the user message before it", () => {
		const branch = [
			{ type: "message", message: { role: "user", content: "first" } },
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "old reply" }] } },
			{ type: "message", message: { role: "user", content: "latest ask" } },
			{ type: "message", message: { role: "toolResult", content: "tool output" } },
			{
				type: "message",
				message: {
					role: "assistant",
					content: [
						{ type: "thinking", thinking: "hidden" },
						{ type: "text", text: "first line" },
						{ type: "text", text: "second line" },
					],
				},
			},
		];
		expect(extractLastTurn(branch)).toEqual({ ask: "latest ask", reply: "first line\nsecond line" });
	});

	it("returns undefined when the user spoke last", () => {
		const branch = [
			{ type: "message", message: { role: "user", content: "ask" } },
			{ type: "message", message: { role: "assistant", content: [{ type: "text", text: "reply" }] } },
			{ type: "message", message: { role: "user", content: "new ask" } },
		];
		expect(extractLastTurn(branch)).toBeUndefined();
	});

	it("returns undefined without an assistant text message", () => {
		expect(extractLastTurn([{ type: "message", message: { role: "user", content: "ask" } }])).toBeUndefined();
	});
});

describe("suggestions setting", () => {
	it("defaults to on", () => {
		expect(resolveSuggestionsEnabled({})).toBe(true);
		expect(resolveSuggestionsEnabled({ settings: {} })).toBe(true);
		expect(resolveSuggestionsEnabled({ env: "" })).toBe(true);
	});

	it("honors settings and the env override", () => {
		expect(resolveSuggestionsEnabled({ settings: { promptOptimizer: { suggestions: false } } })).toBe(false);
		expect(resolveSuggestionsEnabled({ settings: { promptOptimizer: { suggestions: true } } })).toBe(true);
		expect(resolveSuggestionsEnabled({ env: "off", settings: { promptOptimizer: { suggestions: true } } })).toBe(false);
		expect(resolveSuggestionsEnabled({ env: "1", settings: { promptOptimizer: { suggestions: false } } })).toBe(true);
	});
});

describe("SuggestionCache", () => {
	it("caches results and dedupes in-flight loads", async () => {
		const cache = new SuggestionCache(2);
		let calls = 0;
		let resolveLoad: ((value: string[]) => void) | undefined;
		const load = () => {
			calls++;
			return new Promise<string[]>((resolve) => {
				resolveLoad = resolve;
			});
		};

		const key = suggestCacheKey("ask", "reply");
		const first = cache.getOrLoad(key, load);
		const second = cache.getOrLoad(key, load);
		expect(calls).toBe(1);
		resolveLoad!(["ok"]);
		await expect(first).resolves.toEqual(["ok"]);
		await expect(second).resolves.toEqual(["ok"]);

		await expect(cache.getOrLoad(key, load)).resolves.toEqual(["ok"]);
		expect(calls).toBe(1);
	});

	it("evicts the least recently used entry and does not cache failures", async () => {
		const cache = new SuggestionCache(2);
		cache.set("a", ["a"]);
		cache.set("b", ["b"]);
		expect(cache.get("a")).toEqual(["a"]);
		cache.set("c", ["c"]);
		expect(cache.get("b")).toBeUndefined();
		expect(cache.get("a")).toEqual(["a"]);

		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		const failed = await cache.getOrLoad("d", async () => {
			throw new Error("boom");
		});
		expect(failed).toBeUndefined();
		expect(cache.get("d")).toBeUndefined();
		warn.mockRestore();
	});
});

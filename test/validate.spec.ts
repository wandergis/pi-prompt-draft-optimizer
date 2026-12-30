import { describe, expect, it } from "vitest";

import {
	extractCodeBlocks,
	extractPreservedTokens,
	findMissingPreservedTokens,
	formatMissingTokens,
} from "../src/validate.js";

describe("extractPreservedTokens", () => {
	it("extracts reference links, mentions, slash commands, and code blocks", () => {
		const draft = [
			"看看 @[设计稿](https://example.com/doc) 和 @src/app.ts、@file、@agent，运行 /test --watch，参考 /skill:review。",
			"```ts",
			"const url = 'https://example.com/api';",
			"console.log('/not-a-command');",
			"```",
		].join("\n");

		expect(extractPreservedTokens(draft)).toEqual([
			"@[设计稿](https://example.com/doc)",
			"@src/app.ts",
			"@file",
			"@agent",
			"/test",
			"/skill:review",
			"```ts\nconst url = 'https://example.com/api';\nconsole.log('/not-a-command');\n```",
		]);
	});

	it("ignores email addresses, bare URLs, and non-message entries", () => {
		const draft = "联系 a@example.com，参考 https://example.com/docs 和 http://localhost:3000/path";
		expect(extractPreservedTokens(draft)).toEqual([]);
	});

	it("supports tilde fences and multiple code blocks", () => {
		const draft = "~~~bash\necho hi\n~~~\n中间\n````md\n```js\nx\n```\n````";
		expect(extractCodeBlocks(draft)).toEqual([
			"~~~bash\necho hi\n~~~",
			"````md\n```js\nx\n```\n````",
		]);
	});

	it("extracts attachment and paste placeholders", () => {
		const draft = [
			"看 [Image #02] 和 [paste #1 +123 lines]，再对比 [Image #1] 与 [paste #2 1234 chars]。",
			"```txt",
			"keep [Image #99] inside code untouched",
			"```",
		].join("\n");
		expect(extractPreservedTokens(draft)).toEqual([
			"[Image #02]",
			"[paste #1 +123 lines]",
			"[Image #1]",
			"[paste #2 1234 chars]",
			"```txt\nkeep [Image #99] inside code untouched\n```",
		]);
	});

	it("ignores malformed placeholders", () => {
		expect(extractPreservedTokens("[Image #x] [Image #] [paste #1] [image #1]")).toEqual([]);
	});

	it("deduplicates repeated tokens", () => {
		const draft = "看 @src/app.ts，再看一次 @src/app.ts，然后跑 /test 和 /test";
		expect(extractPreservedTokens(draft)).toEqual(["@src/app.ts", "/test"]);
	});

	it("strips trailing sentence punctuation from mentions", () => {
		expect(extractPreservedTokens("请检查 @src/app.ts.")).toEqual(["@src/app.ts"]);
	});
});

describe("findMissingPreservedTokens", () => {
	const draft = "请检查 @src/app.ts 的报错，运行 /test，参考 @[文档](https://example.com/a) 和这段代码：\n```js\nconst x = 1;\n```";

	it("returns an empty list when every token is preserved", () => {
		const optimized =
			"请检查 @src/app.ts 的报错，运行 /test，并参考 @[文档](https://example.com/a)：\n```js\nconst x = 1;\n```";
		expect(findMissingPreservedTokens(draft, optimized)).toEqual([]);
	});

	it("reports tokens that disappeared from the optimized text", () => {
		expect(findMissingPreservedTokens(draft, "请检查代码报错并运行测试。")).toEqual([
			"@src/app.ts",
			"/test",
			"@[文档](https://example.com/a)",
			"```js\nconst x = 1;\n```",
		]);
	});

	it("reports missing attachment and paste placeholders", () => {
		const withPlaceholders = "看看 [Image #02] 和 [paste #1 +123 lines]，解释一下报错";
		expect(findMissingPreservedTokens(withPlaceholders, "看看图片和粘贴内容，解释一下报错")).toEqual([
			"[Image #02]",
			"[paste #1 +123 lines]",
		]);
		expect(findMissingPreservedTokens(withPlaceholders, "看看 [Image #02] 和 [paste #1 +123 lines]，解释报错")).toEqual(
			[],
		);
	});
});

describe("formatMissingTokens", () => {
	it("joins tokens and limits the number shown", () => {
		expect(formatMissingTokens(["@src/app.ts", "/test", "@file"], 5)).toBe("@src/app.ts、/test、@file");
		expect(formatMissingTokens(["@a", "@b", "@c", "@d"], 3)).toBe("@a、@b、@c 等 4 项");
	});

	it("collapses whitespace and truncates long tokens", () => {
		const longBlock = "```js\n" + "x".repeat(100) + "\n```";
		const formatted = formatMissingTokens([longBlock]);
		expect(formatted).not.toContain("\n");
		expect(formatted.endsWith("...")).toBe(true);
		expect(formatted.length).toBeLessThanOrEqual(60);
	});
});

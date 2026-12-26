import { describe, expect, it } from "vitest";

import { cleanOptimizedText } from "../src/clean.js";

describe("cleanOptimizedText", () => {
	it("trims surrounding whitespace", () => {
		expect(cleanOptimizedText("  hello  \n", "hello")).toBe("hello");
	});

	it("leaves plain text untouched", () => {
		const text = "请检查 @src/app.ts 并运行 /test --watch";
		expect(cleanOptimizedText(text, text)).toBe(text);
	});

	it("strips a single outer backtick fence", () => {
		expect(cleanOptimizedText("```\nhello\n```", "hello")).toBe("hello");
	});

	it("strips a fence with a language tag", () => {
		expect(cleanOptimizedText("```markdown\n# 标题\n\n- 要点\n```", "# 标题\n- 要点")).toBe("# 标题\n\n- 要点");
	});

	it("strips a fence surrounded by whitespace", () => {
		expect(cleanOptimizedText("  ```text\nhello\n```  \n", "hello")).toBe("hello");
	});

	it("keeps the fence when inner content contains another fence", () => {
		const fenced = "```markdown\nbefore\n```ts\nconst a = 1;\n```\nafter\n```";
		expect(cleanOptimizedText(fenced, "before")).toBe(fenced);
	});

	it("keeps a four-backtick wrapper whose inner content has a fence", () => {
		const fenced = "````\n```\ncode\n```\n````";
		expect(cleanOptimizedText(fenced, "code")).toBe(fenced);
	});

	it("keeps text that has content after the closing fence", () => {
		const text = "```\nhello\n```\n说明";
		expect(cleanOptimizedText(text, "hello")).toBe(text);
	});

	it("strips paired ASCII double quotes", () => {
		expect(cleanOptimizedText('"hello world"', "hello world")).toBe("hello world");
	});

	it("strips paired ASCII single quotes", () => {
		expect(cleanOptimizedText("'hello world'", "hello world")).toBe("hello world");
	});

	it("strips paired Chinese double quotes", () => {
		expect(cleanOptimizedText("“你好世界”", "你好世界")).toBe("你好世界");
	});

	it("strips paired corner brackets", () => {
		expect(cleanOptimizedText("「你好世界」", "你好世界")).toBe("你好世界");
	});

	it("keeps nested corner brackets inside a stripped wrapper", () => {
		expect(cleanOptimizedText("「请解释「递归」」", "请解释递归")).toBe("请解释「递归」");
	});

	it("does not strip quotes when the original starts with a quote", () => {
		expect(cleanOptimizedText('"hello"', '"hello"')).toBe('"hello"');
		expect(cleanOptimizedText("“hello”", "“原文”")).toBe("“hello”");
	});

	it("does not strip mismatched quotes", () => {
		expect(cleanOptimizedText("\"hello'", "orig")).toBe("\"hello'");
	});

	it("does not strip when quotes wrap multiple segments", () => {
		expect(cleanOptimizedText('"a" and "b"', "orig")).toBe('"a" and "b"');
		expect(cleanOptimizedText("“a” 和 “b”", "orig")).toBe("“a” 和 “b”");
	});

	it("strips a fence and then paired quotes", () => {
		expect(cleanOptimizedText("```\n\"hello\"\n```", "hello")).toBe("hello");
	});

	it("falls back to the original when cleaned text is empty", () => {
		expect(cleanOptimizedText("```\n\n```", "original draft")).toBe("original draft");
		expect(cleanOptimizedText('""', "original draft")).toBe("original draft");
	});

	it("falls back to the original when the model returns only whitespace", () => {
		expect(cleanOptimizedText("   \n\t", "original draft")).toBe("original draft");
	});

	it("falls back to the original when the model returns nothing", () => {
		expect(cleanOptimizedText("", "original draft")).toBe("original draft");
	});
});

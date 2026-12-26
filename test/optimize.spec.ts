import { describe, expect, it } from "vitest";

import { finalizeOptimizedText } from "../src/optimize.js";

describe("finalizeOptimizedText", () => {
	it("returns the cleaned model output when every required token is kept", () => {
		const result = finalizeOptimizedText("```\n请修复 `@src/app.ts` 的报错。\n```", "修复 @src/app.ts 报错");
		expect(result).toEqual({
			text: "请修复 `@src/app.ts` 的报错。",
			missingTokens: [],
			isEmpty: false,
		});
	});

	it("falls back to the original draft when a mention or command is dropped", () => {
		const draft = "看看 @src/app.ts 然后 /compact";
		const result = finalizeOptimizedText("看看这个文件然后压缩上下文", draft);
		expect(result.text).toBe(draft);
		expect(result.missingTokens).toEqual(["@src/app.ts", "/compact"]);
	});

	it("checks required tokens against the truncated draft sent to the model", () => {
		const draft = "前缀 @src/app.ts";
		const truncated = "前缀";
		const result = finalizeOptimizedText("优化后的文本", draft, truncated);
		expect(result.text).toBe("优化后的文本");
		expect(result.missingTokens).toEqual([]);
	});

	it("flags empty model output and keeps the original draft", () => {
		const draft = "原始草稿";
		const result = finalizeOptimizedText("   ", draft);
		expect(result.text).toBe(draft);
		expect(result.missingTokens).toEqual([]);
		expect(result.isEmpty).toBe(true);
	});
});

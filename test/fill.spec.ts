import { describe, expect, it } from "vitest";

import { classifyPromptFill, describeRefusedFill } from "../src/fill.js";

describe("classifyPromptFill", () => {
	it("treats a filled box as filled", () => {
		expect(classifyPromptFill({ isFilled: true })).toBe("filled");
	});

	it("treats only the engine's no_composer refusal as headless", () => {
		expect(classifyPromptFill({ isFilled: false, refusal: "no_composer" })).toBe("no_composer");
	});

	it("treats dialog, unanswered, and cause-less refusals as refused", () => {
		expect(classifyPromptFill({ isFilled: false, refusal: "dialog" })).toBe("refused");
		expect(classifyPromptFill({ isFilled: false, refusal: "unanswered" })).toBe("refused");
		expect(classifyPromptFill({ isFilled: false })).toBe("refused");
	});

	it("ignores a refusal cause when the box did take the text", () => {
		expect(classifyPromptFill({ isFilled: true, refusal: "dialog" })).toBe("filled");
	});
});

describe("describeRefusedFill", () => {
	it("names the dialog and unanswered cases and stays neutral without a cause", () => {
		expect(describeRefusedFill("dialog")).toContain("对话框");
		expect(describeRefusedFill("unanswered")).toContain("可能已填入");
		expect(describeRefusedFill(undefined)).toContain("未能写入");
	});
});

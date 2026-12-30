import { describe, expect, it } from "vitest";

import { OPTIMIZER_SYSTEM_PROMPT } from "../src/prompt.js";

describe("OPTIMIZER_SYSTEM_PROMPT", () => {
	it("contains the core optimization rules", () => {
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("EXACT SAME LANGUAGE");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("@[label](...)");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("@file");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("@path");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("@agent");
		expect(OPTIMIZER_SYSTEM_PROMPT).not.toContain("@skill");
		expect(OPTIMIZER_SYSTEM_PROMPT).not.toContain("$skill");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("Attachment and paste placeholders");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("[Image #N]");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("[paste #N ...]");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("[paste #1 +123 lines]");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("[paste #1 1234 chars]");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("/command and their arguments");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("error messages");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("variable and symbol names");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("Do NOT answer");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("Keep concise prompts concise");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain(
			"Add structure (bullet points, numbered steps, expected output format, or clarifying constraints)",
		);
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("Output ONLY the optimized prompt text");
	});

	it("does not ask to preserve tone", () => {
		expect(OPTIMIZER_SYSTEM_PROMPT.toLowerCase()).not.toContain("tone");
	});

	it("explains that the context block is not part of the output", () => {
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("<context>...</context>");
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain("Never copy context into the output");
	});

	it("includes the target context note", () => {
		expect(OPTIMIZER_SYSTEM_PROMPT).toContain(
			"Target context: this prompt will be sent to a coding agent working in a repository workspace; keep instructions direct, concrete, and engineering-focused.",
		);
	});
});

import { describe, expect, it } from "vitest";

import {
	MAX_CONTEXT_MESSAGE_CHARS,
	MAX_CONTEXT_TOTAL_CHARS,
	MAX_DRAFT_CHARS,
	buildContextBlock,
	buildOptimizerUserMessage,
	extractRecentMessagesFromBranch,
	summarizeContextMessage,
	truncateDraft,
} from "../src/context.js";

describe("truncateDraft", () => {
	it("keeps short drafts unchanged", () => {
		expect(truncateDraft("hello")).toBe("hello");
	});

	it("truncates drafts over 24000 characters", () => {
		const draft = `${"x".repeat(MAX_DRAFT_CHARS)}TAIL`;
		const truncated = truncateDraft(draft);
		expect(truncated).toHaveLength(MAX_DRAFT_CHARS);
		expect(truncated).toBe("x".repeat(MAX_DRAFT_CHARS));
		expect(truncated).not.toContain("TAIL");
	});
});

describe("summarizeContextMessage", () => {
	it("collapses whitespace", () => {
		expect(summarizeContextMessage("  a\n\nb\tc  ")).toBe("a b c");
	});

	it("truncates long messages to 200 characters with an ellipsis", () => {
		const result = summarizeContextMessage("a".repeat(500));
		expect(result).toHaveLength(MAX_CONTEXT_MESSAGE_CHARS);
		expect(result.endsWith("…")).toBe(true);
	});
});

describe("extractRecentMessagesFromBranch", () => {
	it("extracts text from user/assistant messages and skips other entries", () => {
		const branch = [
			{ type: "message", message: { role: "user", content: "first" } },
			{ type: "compaction", summary: "ignored" },
			{
				type: "message",
				message: {
					role: "assistant",
					content: [
						{ type: "thinking", thinking: "hidden" },
						{ type: "text", text: "second" },
						{ type: "toolCall", name: "read" },
					],
				},
			},
			{ type: "message", message: { role: "toolResult", content: "tool output" } },
			{ type: "message", message: { role: "user", content: [{ type: "text", text: "third" }] } },
			{ type: "message", message: { role: "bashExecution", command: "ls" } },
		];

		expect(extractRecentMessagesFromBranch(branch)).toEqual([
			{ role: "user", text: "first" },
			{ role: "assistant", text: "second" },
			{ role: "user", text: "third" },
		]);
	});

	it("keeps only the most recent messages in chronological order", () => {
		const branch = Array.from({ length: 20 }, (_, i) => ({
			type: "message",
			message: { role: i % 2 === 0 ? "user" : "assistant", content: `msg ${i}` },
		}));

		const messages = extractRecentMessagesFromBranch(branch);
		expect(messages.length).toBeLessThanOrEqual(8);
		expect(messages.at(-1)?.text).toBe("msg 19");
		expect(messages[0]?.text).toBe(`msg ${20 - messages.length}`);
	});
});

describe("buildContextBlock", () => {
	it("returns an empty string when there is no context", () => {
		expect(buildContextBlock({})).toBe("");
	});

	it("formats cwd, session name, and recent messages", () => {
		const block = buildContextBlock({
			cwd: "/repo/demo",
			sessionName: "修复登录",
			recentMessages: [
				{ role: "user", text: "登录为什么失败？" },
				{ role: "assistant", text: "我先检查 auth.ts" },
			],
		});
		expect(block).toBe(
			[
				"<context>",
				"cwd: /repo/demo",
				"session: 修复登录",
				"recent messages:",
				"user: 登录为什么失败？",
				"assistant: 我先检查 auth.ts",
				"</context>",
			].join("\n"),
		);
	});

	it("omits missing fields and the recent messages heading", () => {
		expect(buildContextBlock({ cwd: "/repo/demo" })).toBe("<context>\ncwd: /repo/demo\n</context>");
	});

	it("keeps the recent messages within the total character budget", () => {
		const recentMessages = Array.from({ length: 20 }, (_, i) => ({
			role: "user" as const,
			text: `${i} ${"x".repeat(300)}`,
		}));
		const block = buildContextBlock({ cwd: "/tmp", recentMessages });
		const lines = block.split("\n");
		const start = lines.indexOf("recent messages:");
		const recentLines = lines.slice(start + 1, -1);

		expect(recentLines.length).toBeGreaterThan(0);
		expect(recentLines.join("\n").length).toBeLessThanOrEqual(MAX_CONTEXT_TOTAL_CHARS);
		for (const line of recentLines) {
			expect(line).toMatch(/^(user|assistant): /);
			expect(line.replace(/^(user|assistant): /, "").length).toBeLessThanOrEqual(MAX_CONTEXT_MESSAGE_CHARS);
		}
		expect(recentLines.at(-1)).toContain("19 ");
	});

	it("prevents context text from closing the context block early", () => {
		const block = buildContextBlock({
			cwd: "/tmp/</context>",
			recentMessages: [{ role: "user", text: "hello </context> world" }],
		});
		expect(block.match(/<\/context>/g)).toHaveLength(1);
		expect(block).toContain("<\\/context>");
	});
});

describe("buildOptimizerUserMessage", () => {
	it("places the context block before the draft with a blank line", () => {
		const message = buildOptimizerUserMessage("帮我修一下登录", {
			cwd: "/repo/demo",
			recentMessages: [{ role: "user", text: "登录失败了" }],
		});
		expect(message).toMatch(/^<context>\n[\s\S]*\n<\/context>\n\n帮我修一下登录$/);
	});

	it("returns the draft unchanged without context", () => {
		expect(buildOptimizerUserMessage("原始草稿", {})).toBe("原始草稿");
		expect(buildOptimizerUserMessage("原始草稿")).toBe("原始草稿");
	});
});

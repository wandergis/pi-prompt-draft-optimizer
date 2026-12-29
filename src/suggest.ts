import { createHash } from "node:crypto";

export const SUGGEST_MAX = 3;
export const SUGGEST_ASK_TAIL = 1_500;
export const SUGGEST_REPLY_TAIL = 4_000;
export const SUGGEST_MIN_LENGTH = 2;
export const SUGGEST_MAX_LENGTH = 120;
export const SUGGEST_TIMEOUT_MS = 20_000;
export const SUGGEST_CACHE_SIZE = 256;

export const SUGGESTIONS_ENV = "PI_PROMPT_OPTIMIZER_SUGGESTIONS";
export const SUGGESTIONS_SETTINGS_SECTION = "promptOptimizer";
export const SUGGESTIONS_SETTINGS_KEY = "suggestions";

export const SUGGEST_SYSTEM = `You suggest what the user of a coding agent is most likely to send next. Your suggestions appear below the editor after the agent finishes its turn.

Write 0 to 3 replies. Each is a complete message the user could send as is, in the user's voice, addressed to the agent — for example "Run the tests", "Push it and open a PR", "Why did the first approach fail?", "好，提交吧", "改成用环境变量配置".

- Ground every reply in the agent's last message: answer the question it asked, accept what it offered to do, pick one of the options it listed, or ask for the obvious next step.
- When the agent asked a question or listed options, the replies answer it: one reply per option, the most likely first.
- Never copy a sentence or clause of the agent's message as a reply. A reply is what the user says back, not what the agent said.
- Short: at most about 12 words (about 20 characters in Chinese or Japanese). Plain text, no markdown, no quotes, no trailing period.
- No filler: no thanks, praise, "OK", or bare "continue" — unless the agent stopped mid-task and is waiting for the go-ahead.
- If nothing naturally follows (the agent answered and asked or offered nothing), return no replies.
- Write in the language the user writes in (their last message); if it is missing, the language of the agent's message.

Answer with JSON only: {"replies": ["...", "..."]}`;

function tail(text: string, maxChars: number): string {
	const chars = Array.from(text);
	if (chars.length <= maxChars) return text;
	return `…${chars.slice(chars.length - maxChars).join("")}`;
}

export function buildSuggestPrompt(ask: string, reply: string): string {
	let out = "";
	const trimmedAsk = ask.trim();
	if (trimmedAsk) {
		out += `The user's last message:\n"""\n${tail(trimmedAsk, SUGGEST_ASK_TAIL)}\n"""\n\n`;
	}
	out += `The agent's last message:\n"""\n${tail(reply.trim(), SUGGEST_REPLY_TAIL)}\n"""\n\nThe user's likely next replies, as JSON:`;
	return out;
}

const QUOTES = `"'“”‘’「」『』`;

export function cleanReply(raw: string): string {
	let text = raw.split(/\s+/).filter(Boolean).join(" ");
	text = text.replace(/^(?:[-*•>]\s+|\d+[.)]\s+|\d+、\s*)/, "");
	text = text.replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1");
	text = text.replace(/\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|`([^`\n]*)`/g, (_match, a, b, c, d) => a ?? b ?? c ?? d ?? "");
	let start = 0;
	let end = text.length;
	while (start < end && (QUOTES.includes(text[start] ?? "") || text[start] === " ")) start++;
	while (end > start && (QUOTES.includes(text[end - 1] ?? "") || text[end - 1] === " ")) end--;
	text = text.slice(start, end).replace(/[.。]+$/, "");
	return text.trim();
}

export function parseReplies(raw: string): string[] {
	let text = raw.trim();
	const fence = /^```[a-zA-Z]*\s*([\s\S]*?)\s*```$/.exec(text);
	if (fence?.[1] !== undefined) text = fence[1];
	const open = text.indexOf("{");
	const close = text.lastIndexOf("}");
	if (open >= 0 && close > open) text = text.slice(open, close + 1);

	let parsed: unknown;
	try {
		parsed = JSON.parse(text);
	} catch {
		return [];
	}

	const list =
		parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as { replies?: unknown }).replies
			: undefined;
	if (!Array.isArray(list)) return [];

	const replies: string[] = [];
	const seen = new Set<string>();
	for (const entry of list) {
		if (typeof entry !== "string") continue;
		const cleaned = cleanReply(entry);
		const length = Array.from(cleaned).length;
		if (length < SUGGEST_MIN_LENGTH || length > SUGGEST_MAX_LENGTH) continue;
		const key = cleaned.toLowerCase();
		if (seen.has(key)) continue;
		seen.add(key);
		replies.push(cleaned);
		if (replies.length === SUGGEST_MAX) break;
	}
	return replies;
}

function messageText(content: unknown): string {
	if (typeof content === "string") return content;
	if (!Array.isArray(content)) return "";
	const parts: string[] = [];
	for (const block of content) {
		if (!block || typeof block !== "object") continue;
		const typed = block as { type?: unknown; text?: unknown };
		if (typed.type === "text" && typeof typed.text === "string") {
			parts.push(typed.text);
		}
	}
	return parts.join("\n");
}

export type SuggestTurn = {
	ask: string;
	reply: string;
};

/**
 * Returns the last assistant text message and the user message before it.
 * Returns undefined when the branch ends on a user message or has no
 * assistant text.
 */
export function extractLastTurn(branch: readonly unknown[]): SuggestTurn | undefined {
	let reply: string | undefined;
	let replyIndex = -1;

	for (let i = branch.length - 1; i >= 0; i--) {
		const entry = branch[i];
		if (!entry || typeof entry !== "object") continue;
		if ((entry as { type?: unknown }).type !== "message") continue;
		const message = (entry as { message?: unknown }).message;
		if (!message || typeof message !== "object") continue;
		const typed = message as { role?: unknown; content?: unknown };
		if (typed.role === "user") return undefined;
		if (typed.role !== "assistant") continue;
		const text = messageText(typed.content).trim();
		if (!text) continue;
		reply = text;
		replyIndex = i;
		break;
	}

	if (reply === undefined) return undefined;

	let ask = "";
	for (let i = replyIndex - 1; i >= 0; i--) {
		const entry = branch[i];
		if (!entry || typeof entry !== "object") continue;
		if ((entry as { type?: unknown }).type !== "message") continue;
		const message = (entry as { message?: unknown }).message;
		if (!message || typeof message !== "object") continue;
		const typed = message as { role?: unknown; content?: unknown };
		if (typed.role !== "user") continue;
		ask = messageText(typed.content).trim();
		break;
	}

	return { ask, reply };
}

export function suggestCacheKey(ask: string, reply: string): string {
	return createHash("sha1").update(`${ask.trim()}\u0000${reply.trim()}`).digest("hex");
}

/**
 * LRU cache of suggestion lists plus in-flight deduplication. Empty lists are
 * cached too; failures are not.
 */
export class SuggestionCache {
	private readonly entries = new Map<string, string[]>();
	private readonly pending = new Map<string, Promise<string[] | undefined>>();

	constructor(private readonly maxSize = SUGGEST_CACHE_SIZE) {}

	get(key: string): string[] | undefined {
		const hit = this.entries.get(key);
		if (hit === undefined) return undefined;
		this.entries.delete(key);
		this.entries.set(key, hit);
		return hit;
	}

	set(key: string, replies: string[]): void {
		this.entries.delete(key);
		this.entries.set(key, replies);
		while (this.entries.size > this.maxSize) {
			const oldest = this.entries.keys().next().value;
			if (oldest === undefined) break;
			this.entries.delete(oldest);
		}
	}

	getOrLoad(key: string, load: () => Promise<string[] | undefined>): Promise<string[] | undefined> {
		const hit = this.get(key);
		if (hit !== undefined) return Promise.resolve(hit);
		const existing = this.pending.get(key);
		if (existing) return existing;

		const promise = load()
			.then((replies) => {
				if (replies !== undefined) this.set(key, replies);
				return replies;
			})
			.catch((error: unknown) => {
				const message = error instanceof Error ? error.message : String(error);
				console.warn(`[prompt-optimizer] suggestion request failed: ${message}`);
				return undefined;
			})
			.finally(() => {
				this.pending.delete(key);
			});
		this.pending.set(key, promise);
		return promise;
	}
}

export function readSuggestionsFromSettings(settings: unknown): boolean | undefined {
	if (!settings || typeof settings !== "object") return undefined;
	const section = (settings as Record<string, unknown>)[SUGGESTIONS_SETTINGS_SECTION];
	if (!section || typeof section !== "object") return undefined;
	const value = (section as Record<string, unknown>)[SUGGESTIONS_SETTINGS_KEY];
	return typeof value === "boolean" ? value : undefined;
}

export function resolveSuggestionsEnabled(input: { env?: unknown; settings?: unknown }): boolean {
	if (typeof input.env === "string") {
		const value = input.env.trim().toLowerCase();
		if (["0", "false", "off", "no"].includes(value)) return false;
		if (["1", "true", "on", "yes"].includes(value)) return true;
	}
	const fromSettings = readSuggestionsFromSettings(input.settings);
	return fromSettings ?? true;
}

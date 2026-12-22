export const MAX_DRAFT_CHARS = 24_000;
export const MAX_CONTEXT_MESSAGE_CHARS = 200;
export const MAX_CONTEXT_TOTAL_CHARS = 1_500;
export const MAX_CONTEXT_MESSAGES = 8;

export type ContextMessage = {
	role: "user" | "assistant";
	text: string;
};

export type OptimizationContext = {
	cwd?: string;
	sessionName?: string;
	recentMessages?: ContextMessage[];
};

export function truncateDraft(draft: string): string {
	return draft.length > MAX_DRAFT_CHARS ? draft.slice(0, MAX_DRAFT_CHARS) : draft;
}

function normalizeInline(text: string): string {
	return text.replace(/\s+/g, " ").trim();
}

function sanitizeContextValue(text: string): string {
	return normalizeInline(text).replace(/<\/context>/gi, "<\\/context>");
}

export function summarizeContextMessage(text: string): string {
	const normalized = normalizeInline(text);
	if (normalized.length <= MAX_CONTEXT_MESSAGE_CHARS) return normalized;
	return `${normalized.slice(0, MAX_CONTEXT_MESSAGE_CHARS - 1).trimEnd()}…`;
}

function extractMessageText(content: unknown): string {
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
	return parts.join(" ");
}

/**
 * Collects the most recent user/assistant messages from a Pi session branch,
 * skipping tool results and non-message entries.
 */
export function extractRecentMessagesFromBranch(branch: readonly unknown[]): ContextMessage[] {
	const messages: ContextMessage[] = [];
	for (let i = branch.length - 1; i >= 0 && messages.length < MAX_CONTEXT_MESSAGES; i--) {
		const entry = branch[i];
		if (!entry || typeof entry !== "object") continue;
		if ((entry as { type?: unknown }).type !== "message") continue;

		const message = (entry as { message?: unknown }).message;
		if (!message || typeof message !== "object") continue;

		const role = (message as { role?: unknown }).role;
		if (role !== "user" && role !== "assistant") continue;

		const text = summarizeContextMessage(extractMessageText((message as { content?: unknown }).content));
		if (!text) continue;

		messages.push({ role, text });
	}
	return messages.reverse();
}

function formatRecentMessageLines(messages: readonly ContextMessage[]): string[] {
	const formatted: string[] = [];
	for (const message of messages) {
		const text = sanitizeContextValue(summarizeContextMessage(message.text));
		if (!text) continue;
		formatted.push(`${message.role}: ${text}`);
	}

	const kept: string[] = [];
	let total = 0;
	for (let i = formatted.length - 1; i >= 0; i--) {
		const line = formatted[i]!;
		const nextTotal = total + line.length + (kept.length > 0 ? 1 : 0);
		if (nextTotal > MAX_CONTEXT_TOTAL_CHARS) break;
		kept.push(line);
		total = nextTotal;
	}
	return kept.reverse();
}

export function buildContextBlock(context: OptimizationContext): string {
	const lines: string[] = [];

	const cwd = context.cwd ? sanitizeContextValue(context.cwd) : "";
	if (cwd) lines.push(`cwd: ${cwd}`);

	const sessionName = context.sessionName ? sanitizeContextValue(context.sessionName) : "";
	if (sessionName) lines.push(`session: ${sessionName}`);

	const messageLines = formatRecentMessageLines(context.recentMessages ?? []);
	if (messageLines.length > 0) {
		lines.push("recent messages:");
		lines.push(...messageLines);
	}

	if (lines.length === 0) return "";
	return `<context>\n${lines.join("\n")}\n</context>`;
}

export function buildOptimizerUserMessage(draft: string, context?: OptimizationContext): string {
	const contextBlock = context ? buildContextBlock(context) : "";
	return contextBlock ? `${contextBlock}\n\n${draft}` : draft;
}

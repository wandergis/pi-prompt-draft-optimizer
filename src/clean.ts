const QUOTE_PAIRS: ReadonlyArray<readonly [open: string, close: string]> = [
	['"', '"'],
	["'", "'"],
	["“", "”"],
	["「", "」"],
];

function startsWithQuote(text: string): boolean {
	const first = text.trimStart().charAt(0);
	return QUOTE_PAIRS.some(([open, close]) => first === open || first === close);
}

/**
 * Strips one outer markdown code fence when the whole text is wrapped in it
 * and the inner content contains no other fence lines.
 */
export function stripOuterCodeFence(text: string): string {
	const trimmed = text.trim();
	const lines = trimmed.split(/\r?\n/);
	if (lines.length < 2) return trimmed;

	const opening = lines[0] ?? "";
	const openingMatch = opening.match(/^(`{3,}|~{3,})(.*)$/);
	if (!openingMatch) return trimmed;

	const fence = openingMatch[1] ?? "";
	const info = openingMatch[2] ?? "";
	if (!fence) return trimmed;
	if (fence.startsWith("`") && info.includes("`")) return trimmed;

	const closing = lines[lines.length - 1] ?? "";
	const closeChar = fence[0] === "`" ? "`" : "~";
	const closingPattern = new RegExp(`^${closeChar}{${fence.length},}[ \\t]*$`);
	if (!closingPattern.test(closing)) return trimmed;

	const innerLines = lines.slice(1, -1);
	if (innerLines.some((line) => /^[ \t]*(`{3,}|~{3,})/.test(line))) return trimmed;

	return innerLines.join("\n").trim();
}

function isWrappedByPair(text: string, open: string, close: string): boolean {
	if (text.length < 2 || !text.startsWith(open) || !text.endsWith(close)) return false;

	if (open === close) {
		let count = 0;
		for (const ch of text) {
			if (ch === open) count++;
		}
		return count === 2;
	}

	let depth = 0;
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (ch === open) {
			depth++;
		} else if (ch === close) {
			depth--;
			if (depth < 0) return false;
			if (depth === 0 && i < text.length - 1) return false;
		}
	}
	return depth === 0;
}

/**
 * Strips paired outer quotes unless the original draft already starts with a
 * quote character. Quote pairs inside the text are left alone so that cases
 * like `"a" and "b"` are not cut in half.
 */
export function stripOuterQuotes(text: string, original: string): string {
	const trimmed = text.trim();
	if (startsWithQuote(original)) return trimmed;

	for (const [open, close] of QUOTE_PAIRS) {
		if (isWrappedByPair(trimmed, open, close)) {
			return trimmed.slice(open.length, trimmed.length - close.length).trim();
		}
	}
	return trimmed;
}

/**
 * Cleans the model output before it is written back to the editor. Falls back
 * to the original draft when nothing usable remains.
 */
export function cleanOptimizedText(raw: string, original: string): string {
	const withoutFence = stripOuterCodeFence(raw);
	if (!withoutFence) return original;

	const withoutQuotes = stripOuterQuotes(withoutFence, original);
	return withoutQuotes.length > 0 ? withoutQuotes : original;
}

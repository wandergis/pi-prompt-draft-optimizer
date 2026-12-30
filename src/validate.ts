type CodeBlockRange = {
	start: number;
	end: number;
	value: string;
};

type LineWithOffset = {
	text: string;
	start: number;
	end: number;
};

const REFERENCE_LINK_PATTERN = /@\[[^\]\r\n]*\]\([^)\r\n]*\)/g;
const MENTION_PATTERN = /(?<![\w@])@[A-Za-z0-9_][A-Za-z0-9_./-]*/g;
const COMMAND_PATTERN = /(?<![\w/])\/[A-Za-z][A-Za-z0-9_:-]*/g;
const PLACEHOLDER_PATTERN = /\[(?:Image #\d+|paste #\d+ [^\]\r\n]+)\]/g;

function getLinesWithOffsets(text: string): LineWithOffset[] {
	const lines: LineWithOffset[] = [];
	let index = 0;
	while (index <= text.length) {
		const newline = text.indexOf("\n", index);
		if (newline === -1) {
			const raw = text.slice(index);
			lines.push({ text: raw.replace(/\r$/, ""), start: index, end: index + raw.length });
			break;
		}
		const raw = text.slice(index, newline);
		const clean = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
		lines.push({ text: clean, start: index, end: newline });
		index = newline + 1;
		if (index === text.length) break;
	}
	return lines;
}

export function findCodeBlockRanges(text: string): CodeBlockRange[] {
	const lines = getLinesWithOffsets(text);
	const blocks: CodeBlockRange[] = [];
	let open: { char: string; length: number; startLineIndex: number } | undefined;

	for (let i = 0; i < lines.length; i++) {
		const line = lines[i]!;
		if (!open) {
			const opening = line.text.match(/^[ \t]*(`{3,}|~{3,})(.*)$/);
			if (!opening) continue;
			const fence = opening[1]!;
			const info = opening[2] ?? "";
			if (fence[0] === "`" && info.includes("`")) continue;
			open = { char: fence[0]!, length: fence.length, startLineIndex: i };
			continue;
		}

		const closingPattern = new RegExp(`^[ \\t]*${open.char}{${open.length},}[ \\t]*$`);
		if (!closingPattern.test(line.text)) continue;

		const start = lines[open.startLineIndex]!.start;
		blocks.push({ start, end: line.end, value: text.slice(start, line.end) });
		open = undefined;
	}

	if (open) {
		const start = lines[open.startLineIndex]!.start;
		blocks.push({ start, end: text.length, value: text.slice(start) });
	}
	return blocks;
}

export function extractCodeBlocks(text: string): string[] {
	return findCodeBlockRanges(text).map((block) => block.value);
}

function maskRanges(text: string, ranges: readonly CodeBlockRange[]): string {
	if (ranges.length === 0) return text;
	let masked = "";
	let cursor = 0;
	for (const range of ranges) {
		masked += text.slice(cursor, range.start);
		masked += " ".repeat(range.end - range.start);
		cursor = range.end;
	}
	return masked + text.slice(cursor);
}

/**
 * Extracts tokens from the draft that must survive optimization verbatim:
 * inline reference links, @ mentions, slash commands, attachment/paste
 * placeholders, and fenced code blocks.
 */
export function extractPreservedTokens(draft: string): string[] {
	const found: Array<{ index: number; token: string }> = [];

	const codeBlocks = findCodeBlockRanges(draft);
	for (const block of codeBlocks) {
		found.push({ index: block.start, token: block.value });
	}

	const textWithoutCodeBlocks = maskRanges(draft, codeBlocks);
	for (const match of textWithoutCodeBlocks.matchAll(REFERENCE_LINK_PATTERN)) {
		found.push({ index: match.index ?? 0, token: match[0] });
	}
	for (const match of textWithoutCodeBlocks.matchAll(MENTION_PATTERN)) {
		found.push({ index: match.index ?? 0, token: match[0].replace(/[.,;:!?]+$/, "") });
	}
	for (const match of textWithoutCodeBlocks.matchAll(COMMAND_PATTERN)) {
		found.push({ index: match.index ?? 0, token: match[0] });
	}
	for (const match of textWithoutCodeBlocks.matchAll(PLACEHOLDER_PATTERN)) {
		found.push({ index: match.index ?? 0, token: match[0] });
	}

	found.sort((a, b) => a.index - b.index);

	const tokens: string[] = [];
	const seen = new Set<string>();
	for (const { token } of found) {
		if (!token || seen.has(token)) continue;
		seen.add(token);
		tokens.push(token);
	}
	return tokens;
}

export function findMissingPreservedTokens(draft: string, optimized: string): string[] {
	return extractPreservedTokens(draft).filter((token) => !optimized.includes(token));
}

export function formatMissingTokens(tokens: readonly string[], limit = 3): string {
	const shown = tokens.slice(0, limit).map((token) => {
		const oneLine = token.replace(/\s+/g, " ").trim();
		return oneLine.length > 60 ? `${oneLine.slice(0, 57)}...` : oneLine;
	});
	const suffix = tokens.length > limit ? ` 等 ${tokens.length} 项` : "";
	return `${shown.join("、")}${suffix}`;
}

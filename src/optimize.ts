import { cleanOptimizedText } from "./clean.js";
import { findMissingPreservedTokens } from "./validate.js";

export type FinalizedOptimization = {
	/** Text to write back: the cleaned output, or the original draft when a required token was lost. */
	text: string;
	/** Tokens from the draft that the model dropped; non-empty means the original draft is kept. */
	missingTokens: string[];
	/** The model returned no usable text. */
	isEmpty: boolean;
};

/**
 * Cleans the model's raw output and validates it against the draft, shared by
 * every host adapter (Pi extension, Claude Code mod, ...).
 */
export function finalizeOptimizedText(
	raw: string,
	original: string,
	modelDraft: string = original,
): FinalizedOptimization {
	const cleaned = cleanOptimizedText(raw, original);
	const isEmpty = raw.trim().length === 0;
	const missingTokens = findMissingPreservedTokens(modelDraft, cleaned);
	if (missingTokens.length > 0) {
		return { text: original, missingTokens, isEmpty };
	}
	return { text: cleaned, missingTokens: [], isEmpty };
}

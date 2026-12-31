export type PromptFillRefusal = "no_composer" | "dialog" | "unanswered";

export type PromptFillResultLike = {
	isFilled: boolean;
	refusal?: PromptFillRefusal;
};

export type PromptFillDisposition = "filled" | "no_composer" | "refused";

/**
 * Classifies a Claude Code mod `$.prompt.fill` result for write-backs.
 *
 * Only the engine's own `no_composer` refusal means there is no prompt box
 * (headless `claude -p`). Every other unsuccessful fill — `dialog`,
 * `unanswered`, or a refusal with no cause (a hook's refusal carries none, so
 * the state of the box is unknown) — is `refused`: the optimized prompt must
 * not be printed as command output, because plain hook text enters the
 * model's later requests before the user has reviewed it.
 */
export function classifyPromptFill(result: PromptFillResultLike): PromptFillDisposition {
	if (result.isFilled) return "filled";
	return result.refusal === "no_composer" ? "no_composer" : "refused";
}

export function describeRefusedFill(refusal: PromptFillRefusal | undefined): string {
	if (refusal === "dialog") {
		return "输入框正被对话框占用，优化结果未写回。请关闭对话框后重试。";
	}
	if (refusal === "unanswered") {
		return "输入框没有响应，优化结果未写回；内容可能已填入输入框，请检查。";
	}
	return "优化结果未能写入输入框，可能被其他插件拦截，请重试。";
}

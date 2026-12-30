import type { Component, TuiMouseEvent, TuiMouseEventResult } from "@earendil-works/pi-tui";
import { truncateToWidth } from "@earendil-works/pi-tui";

export const SUGGEST_WIDGET_TITLE = "✦ 建议回复  (点击或按 Alt+1/2/3 填入)";
export const SUGGEST_TITLE_ROWS = 1;

export type SuggestRow = {
	index: number;
	number: string;
	text: string;
};

export function buildSuggestionRows(replies: readonly string[]): SuggestRow[] {
	return replies.map((text, index) => ({
		index,
		number: `${index + 1})`,
		text,
	}));
}

export function suggestionRowText(row: SuggestRow): string {
	return ` ${row.number}  ${row.text}`;
}

/** Maps a widget row (0 is the title row) to a suggestion index. */
export function suggestionIndexAtRow(y: number, count: number): number | undefined {
	if (!Number.isInteger(y)) return undefined;
	const index = y - SUGGEST_TITLE_ROWS;
	if (index < 0 || index >= count) return undefined;
	return index;
}

/** Maps a component-local point to a suggestion index, or undefined for titles, gaps, or the margin. */
export function suggestionIndexAtPoint(
	x: number,
	y: number,
	width: number,
	count: number,
): number | undefined {
	if (!Number.isInteger(x) || x < 0 || x >= width) return undefined;
	return suggestionIndexAtRow(y, count);
}

export class SuggestWidgetModel {
	readonly rows: SuggestRow[];
	private hovered: number | undefined;

	constructor(readonly replies: readonly string[]) {
		this.rows = buildSuggestionRows(replies);
	}

	get hoveredIndex(): number | undefined {
		return this.hovered;
	}

	rowIndexAt(y: number): number | undefined {
		return suggestionIndexAtRow(y, this.rows.length);
	}

	setHoverAt(y: number): boolean {
		const next = this.rowIndexAt(y);
		if (next === this.hovered) return false;
		this.hovered = next;
		return true;
	}

	clearHover(): boolean {
		if (this.hovered === undefined) return false;
		this.hovered = undefined;
		return true;
	}
}

export type SuggestWidgetTheme = {
	fg(color: "accent" | "text", text: string): string;
	bg(color: "selectedBg" | "userMessageBg", text: string): string;
	bold(text: string): string;
};

export type SuggestWidgetTui = {
	requestRender(): void;
};

export type SuggestWidgetOptions = {
	replies: readonly string[];
	tui: SuggestWidgetTui;
	theme: SuggestWidgetTheme;
	onAccept: (index: number) => void;
};

export type SuggestWidgetComponent = Component & {
	handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined;
};

export function createSuggestWidgetComponent(options: SuggestWidgetOptions): SuggestWidgetComponent {
	const { replies, tui, theme, onAccept } = options;
	const model = new SuggestWidgetModel(replies);
	let cachedWidth: number | undefined;
	let cachedLines: string[] | undefined;

	const invalidate = () => {
		cachedWidth = undefined;
		cachedLines = undefined;
	};

	const render = (width: number): string[] => {
		if (cachedLines !== undefined && cachedWidth === width) return cachedLines;
		const safeWidth = Math.max(0, width);
		const title = theme.bold(theme.fg("accent", SUGGEST_WIDGET_TITLE));
		const lines: string[] = [truncateToWidth(title, safeWidth)];
		for (const row of model.rows) {
			const fitted = truncateToWidth(suggestionRowText(row), safeWidth, "…", true);
			const hovered = model.hoveredIndex === row.index;
			const styled = hovered
				? theme.bg("selectedBg", theme.bold(theme.fg("accent", fitted)))
				: theme.bg("userMessageBg", theme.fg("text", fitted));
			lines.push(truncateToWidth(styled, safeWidth));
		}
		cachedWidth = width;
		cachedLines = lines;
		return lines;
	};

	return {
		render(width: number): string[] {
			return render(width);
		},
		handleMouse(event: TuiMouseEvent): TuiMouseEventResult | undefined {
			if (event.type === "move") {
				const next = suggestionIndexAtPoint(event.x, event.y, event.width, model.rows.length);
				const previous = model.hoveredIndex;
				if (next === undefined) {
					model.clearHover();
				} else if (next !== previous) {
					model.setHoverAt(event.y);
				}
				if (model.hoveredIndex !== previous) {
					invalidate();
					tui.requestRender();
				}
				return { handled: true, render: false };
			}
			if (event.type === "click" && event.button === "left") {
				const index = suggestionIndexAtPoint(event.x, event.y, event.width, model.rows.length);
				if (index === undefined) return undefined;
				onAccept(index);
				return { handled: true };
			}
			return undefined;
		},
		invalidate,
	};
}

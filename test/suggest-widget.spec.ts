import type { TuiMouseEvent } from "@earendil-works/pi-tui";
import { visibleWidth } from "@earendil-works/pi-tui";
import { describe, expect, it, vi } from "vitest";

import {
	buildSuggestionRows,
	createSuggestWidgetComponent,
	SUGGEST_WIDGET_TITLE,
	SuggestWidgetModel,
	suggestionIndexAtPoint,
	suggestionIndexAtRow,
} from "../src/suggest-widget.js";

function mouseEvent(overrides: Partial<TuiMouseEvent> = {}): TuiMouseEvent {
	return {
		type: "click",
		button: "left",
		x: 1,
		y: 1,
		width: 40,
		height: 3,
		screenX: 1,
		screenY: 11,
		shift: false,
		alt: false,
		ctrl: false,
		...overrides,
	};
}

const tagTheme = {
	fg: (color: string, text: string) => `[fg:${color}]${text}[/fg]`,
	bg: (color: string, text: string) => `[bg:${color}]${text}[/bg]`,
	bold: (text: string) => `[b]${text}[/b]`,
};

const ansiTheme = {
	fg: (color: string, text: string) => `\x1b[${color === "accent" ? 36 : 37}m${text}\x1b[39m`,
	bg: (color: string, text: string) => `\x1b[${color === "selectedBg" ? 44 : 48}m${text}\x1b[49m`,
	bold: (text: string) => `\x1b[1m${text}\x1b[22m`,
};

describe("suggestion widget layout", () => {
	it("builds numbered rows", () => {
		expect(buildSuggestionRows(["提交吧", "先跑测试"])).toEqual([
			{ index: 0, number: "1)", text: "提交吧" },
			{ index: 1, number: "2)", text: "先跑测试" },
		]);
	});

	it("maps rows below the title to suggestion indexes", () => {
		expect(suggestionIndexAtRow(0, 3)).toBeUndefined();
		expect(suggestionIndexAtRow(1, 3)).toBe(0);
		expect(suggestionIndexAtRow(2, 3)).toBe(1);
		expect(suggestionIndexAtRow(3, 3)).toBe(2);
		expect(suggestionIndexAtRow(4, 3)).toBeUndefined();
		expect(suggestionIndexAtRow(-1, 3)).toBeUndefined();
	});

	it("rejects points outside the component width", () => {
		expect(suggestionIndexAtPoint(0, 1, 40, 3)).toBe(0);
		expect(suggestionIndexAtPoint(-1, 1, 40, 3)).toBeUndefined();
		expect(suggestionIndexAtPoint(40, 1, 40, 3)).toBeUndefined();
		expect(suggestionIndexAtPoint(1, 0, 40, 3)).toBeUndefined();
	});
});

describe("SuggestWidgetModel", () => {
	it("tracks hover state changes", () => {
		const model = new SuggestWidgetModel(["a", "b"]);
		expect(model.hoveredIndex).toBeUndefined();
		expect(model.setHoverAt(2)).toBe(true);
		expect(model.hoveredIndex).toBe(1);
		expect(model.setHoverAt(2)).toBe(false);
		expect(model.setHoverAt(0)).toBe(true);
		expect(model.hoveredIndex).toBeUndefined();
		expect(model.setHoverAt(0)).toBe(false);
		expect(model.setHoverAt(1)).toBe(true);
		expect(model.clearHover()).toBe(true);
		expect(model.clearHover()).toBe(false);
	});
});

describe("suggestion widget component", () => {
	it("renders the title hint, numbered suggestions, and styled rows", () => {
		const tui = { requestRender: vi.fn() };
		const component = createSuggestWidgetComponent({
			replies: ["提交吧", "先跑测试", "改一下再提交"],
			tui,
			theme: tagTheme,
			onAccept: vi.fn(),
		});

		const lines = component.render(200);

		expect(lines).toHaveLength(4);
		expect(lines[0]).toBe(`[b][fg:accent]${SUGGEST_WIDGET_TITLE}[/fg][/b]`);
		expect(lines[0]).toContain("Alt+1/2/3");
		expect(lines[1]).toContain("1)");
		expect(lines[1]).toContain("提交吧");
		expect(lines[1]).toContain("[bg:userMessageBg]");
		expect(lines[2]).toContain("2)");
		expect(lines[2]).toContain("先跑测试");
		expect(lines[3]).toContain("3)");
		expect(lines[3]).toContain("改一下再提交");
	});

	it("keeps every line within the given width with ANSI styles and wide text", () => {
		const tui = { requestRender: vi.fn() };
		const component = createSuggestWidgetComponent({
			replies: ["这是一条很长很长的建议回复", "Run all tests"],
			tui,
			theme: ansiTheme,
			onAccept: vi.fn(),
		});

		for (const width of [4, 8, 12, 20]) {
			const lines = component.render(width);
			expect(lines).toHaveLength(3);
			for (const line of lines) {
				expect(visibleWidth(line)).toBeLessThanOrEqual(width);
			}
		}
	});

	it("caches renders until invalidated", () => {
		const component = createSuggestWidgetComponent({
			replies: ["提交吧"],
			tui: { requestRender: vi.fn() },
			theme: tagTheme,
			onAccept: vi.fn(),
		});

		const first = component.render(60);
		expect(component.render(60)).toBe(first);
		component.invalidate();
		expect(component.render(60)).not.toBe(first);
	});

	it("highlights the hovered row and requests a render when it changes", () => {
		const tui = { requestRender: vi.fn() };
		const component = createSuggestWidgetComponent({
			replies: ["提交吧", "先跑测试"],
			tui,
			theme: tagTheme,
			onAccept: vi.fn(),
		});

		expect(component.render(100)[2]).toContain("userMessageBg");
		expect(component.handleMouse(mouseEvent({ type: "move", button: "none", y: 2 }))).toEqual({
			handled: true,
			render: false,
		});
		expect(tui.requestRender).toHaveBeenCalledTimes(1);
		expect(component.render(100)[2]).toContain("selectedBg");
		expect(component.render(100)[2]).toContain("fg:accent");

		component.handleMouse(mouseEvent({ type: "move", button: "none", y: 2 }));
		expect(tui.requestRender).toHaveBeenCalledTimes(1);

		component.handleMouse(mouseEvent({ type: "move", button: "none", y: 0 }));
		expect(tui.requestRender).toHaveBeenCalledTimes(2);
		expect(component.render(100)[2]).toContain("userMessageBg");
	});

	it("accepts a left click on a suggestion row", () => {
		const onAccept = vi.fn();
		const component = createSuggestWidgetComponent({
			replies: ["提交吧", "先跑测试"],
			tui: { requestRender: vi.fn() },
			theme: tagTheme,
			onAccept,
		});

		expect(component.handleMouse(mouseEvent({ x: 3, y: 2 }))).toEqual({ handled: true });
		expect(onAccept).toHaveBeenCalledWith(1);
	});

	it("ignores clicks on the title, gaps, out-of-range rows, and other buttons", () => {
		const onAccept = vi.fn();
		const component = createSuggestWidgetComponent({
			replies: ["提交吧", "先跑测试"],
			tui: { requestRender: vi.fn() },
			theme: tagTheme,
			onAccept,
		});

		expect(component.handleMouse(mouseEvent({ y: 0 }))).toBeUndefined();
		expect(component.handleMouse(mouseEvent({ y: 5 }))).toBeUndefined();
		expect(component.handleMouse(mouseEvent({ x: 40, y: 1 }))).toBeUndefined();
		expect(component.handleMouse(mouseEvent({ button: "right", y: 1 }))).toBeUndefined();
		expect(onAccept).not.toHaveBeenCalled();
	});
});

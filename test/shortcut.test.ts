import { describe, expect, it } from "vitest";

import {
	DEFAULT_SHORTCUT,
	SHORTCUT_ENV,
	SHORTCUT_FLAG,
	formatShortcutLabel,
	formatShortcutSource,
	isValidShortcut,
	normalizeShortcut,
	parseShortcutKeyId,
	readShortcutFromSettings,
	resolveShortcutChoice,
} from "../src/shortcut.js";

describe("resolveShortcutChoice", () => {
	it("uses the default shortcut when nothing is configured", () => {
		expect(resolveShortcutChoice({})).toEqual({
			kind: "key",
			key: DEFAULT_SHORTCUT,
			source: "default",
		});
	});

	it("skips empty values and uses the next source", () => {
		expect(resolveShortcutChoice({ flag: "  ", env: "", settings: "ctrl+alt+p" })).toEqual({
			kind: "key",
			key: "ctrl+alt+p",
			source: "settings",
		});
	});

	it("prefers flag over env and settings", () => {
		expect(
			resolveShortcutChoice({
				flag: "alt+enter",
				env: "ctrl+alt+p",
				settings: "ctrl+shift+u",
			}),
		).toEqual({ kind: "key", key: "alt+enter", source: "flag" });
	});

	it("prefers env over settings", () => {
		expect(
			resolveShortcutChoice({
				env: "ctrl+alt+p",
				settings: "ctrl+shift+u",
			}),
		).toEqual({ kind: "key", key: "ctrl+alt+p", source: "env" });
	});

	it("normalizes case and surrounding whitespace", () => {
		expect(resolveShortcutChoice({ env: "  Ctrl+Alt+P  " })).toEqual({
			kind: "key",
			key: "ctrl+alt+p",
			source: "env",
		});
	});

	it("accepts off from any source, case-insensitively", () => {
		expect(resolveShortcutChoice({ flag: " OFF " })).toEqual({ kind: "off", source: "flag" });
		expect(resolveShortcutChoice({ env: "off" })).toEqual({ kind: "off", source: "env" });
		expect(resolveShortcutChoice({ settings: "Off" })).toEqual({ kind: "off", source: "settings" });
	});

	it.each(["ctrl+ctrl+a", "ctrl+", "foo", "ctrl+alt", "a+b", "123", "ctrl+alt+p+q", "ctrl+alt+"])(
		"reports %s as invalid with the default fallback",
		(value) => {
			expect(resolveShortcutChoice({ env: value })).toEqual({
				kind: "invalid",
				value,
				source: "env",
				fallback: DEFAULT_SHORTCUT,
			});
		},
	);

	it("reports non-string settings values as invalid", () => {
		expect(resolveShortcutChoice({ settings: 42 })).toEqual({
			kind: "invalid",
			value: "42",
			source: "settings",
			fallback: DEFAULT_SHORTCUT,
		});
	});
});

describe("shortcut key ids", () => {
	it.each([
		"ctrl+alt+o",
		"ctrl+alt+p",
		"ctrl+shift+p",
		"alt+enter",
		"shift+tab",
		"super+k",
		"f9",
		"escape",
		"pageUp",
		"ctrl++",
		"ctrl+-",
	])("accepts valid key id %s", (value) => {
		expect(isValidShortcut(value)).toBe(true);
		expect(parseShortcutKeyId(value)).toBeDefined();
	});

	it("normalizes to lowercase", () => {
		expect(normalizeShortcut(" Ctrl+Alt+P ")).toBe("ctrl+alt+p");
		expect(normalizeShortcut("PageUp")).toBe("pageup");
		expect(normalizeShortcut("ctrl++")).toBe("ctrl++");
	});

	it("rejects duplicate modifiers and unknown keys", () => {
		expect(parseShortcutKeyId("ctrl+ctrl+a")).toBeUndefined();
		expect(parseShortcutKeyId("ctrl+alt")).toBeUndefined();
		expect(parseShortcutKeyId("f13")).toBeUndefined();
		expect(parseShortcutKeyId("")).toBeUndefined();
		expect(normalizeShortcut("foo")).toBeUndefined();
	});

	it("formats readable labels", () => {
		expect(formatShortcutLabel("ctrl+alt+o")).toBe("Ctrl+Alt+O");
		expect(formatShortcutLabel("alt+enter")).toBe("Alt+Enter");
		expect(formatShortcutLabel("shift+tab")).toBe("Shift+Tab");
		expect(formatShortcutLabel("super+k")).toBe("Super+K");
		expect(formatShortcutLabel("f9")).toBe("F9");
		expect(formatShortcutLabel("ctrl++")).toBe("Ctrl++");
		expect(formatShortcutLabel("pageUp")).toBe("PageUp");
	});

	it("formats configuration source labels", () => {
		expect(formatShortcutSource("flag")).toBe(`--${SHORTCUT_FLAG}`);
		expect(formatShortcutSource("env")).toBe(SHORTCUT_ENV);
		expect(formatShortcutSource("settings")).toBe("settings.json promptOptimizer.shortcut");
	});
});

describe("readShortcutFromSettings", () => {
	it("reads promptOptimizer.shortcut safely", () => {
		expect(readShortcutFromSettings({ promptOptimizer: { shortcut: "ctrl+alt+p" } })).toBe("ctrl+alt+p");
		expect(readShortcutFromSettings({ promptOptimizer: {} })).toBeUndefined();
		expect(readShortcutFromSettings({ promptOptimizer: "bad" })).toBeUndefined();
		expect(readShortcutFromSettings({})).toBeUndefined();
		expect(readShortcutFromSettings(null)).toBeUndefined();
		expect(readShortcutFromSettings("settings")).toBeUndefined();
	});
});

export const DEFAULT_SHORTCUT = "ctrl+alt+o";
export const SHORTCUT_ENV = "PI_PROMPT_OPTIMIZER_SHORTCUT";
export const SHORTCUT_FLAG = "optimize-shortcut";
export const SHORTCUT_SETTINGS_SECTION = "promptOptimizer";
export const SHORTCUT_SETTINGS_KEY = "shortcut";

export type ShortcutSource = "flag" | "env" | "settings" | "default";

export type ShortcutChoice =
	| { kind: "key"; key: string; source: ShortcutSource }
	| { kind: "off"; source: Exclude<ShortcutSource, "default"> }
	| { kind: "invalid"; value: string; source: Exclude<ShortcutSource, "default">; fallback: string };

export type ShortcutInput = {
	flag?: unknown;
	env?: unknown;
	settings?: unknown;
};

const MODIFIERS = ["ctrl", "shift", "alt", "super"] as const;
type Modifier = (typeof MODIFIERS)[number];

const SPECIAL_KEYS = new Set([
	"escape",
	"esc",
	"enter",
	"return",
	"tab",
	"space",
	"backspace",
	"delete",
	"insert",
	"clear",
	"home",
	"end",
	"pageup",
	"pagedown",
	"up",
	"down",
	"left",
	"right",
	"f1",
	"f2",
	"f3",
	"f4",
	"f5",
	"f6",
	"f7",
	"f8",
	"f9",
	"f10",
	"f11",
	"f12",
]);

const SYMBOL_KEYS = new Set([
	"`",
	"-",
	"=",
	"[",
	"]",
	"\\",
	";",
	"'",
	",",
	".",
	"/",
	"!",
	"@",
	"#",
	"$",
	"%",
	"^",
	"&",
	"*",
	"(",
	")",
	"_",
	"+",
	"|",
	"~",
	"{",
	"}",
	":",
	"<",
	">",
	"?",
]);

export type ParsedShortcut = {
	modifiers: Modifier[];
	key: string;
};

/**
 * Parses a Pi KeyId string (e.g. "ctrl+alt+p", "f9", "super+k").
 * Returns undefined for malformed or unknown keys.
 */
export function parseShortcutKeyId(value: string): ParsedShortcut | undefined {
	let rest = value.trim().toLowerCase();
	if (!rest) return undefined;

	const modifiers: Modifier[] = [];
	while (true) {
		const modifier = MODIFIERS.find((name) => rest.startsWith(`${name}+`));
		if (!modifier) break;
		if (modifiers.includes(modifier)) return undefined;
		modifiers.push(modifier);
		rest = rest.slice(modifier.length + 1);
	}

	if (!rest) return undefined;
	if (rest.includes("+") && rest !== "+") return undefined;

	const isLetter = /^[a-z]$/.test(rest);
	const isDigit = /^[0-9]$/.test(rest);
	const isSpecial = SPECIAL_KEYS.has(rest);
	const isSymbol = SYMBOL_KEYS.has(rest);
	if (!isLetter && !isDigit && !isSpecial && !isSymbol) return undefined;

	return { modifiers, key: rest };
}

export function isValidShortcut(value: string): boolean {
	return parseShortcutKeyId(value) !== undefined;
}

export function normalizeShortcut(value: string): string | undefined {
	const parsed = parseShortcutKeyId(value);
	if (!parsed) return undefined;
	return [...parsed.modifiers, parsed.key].join("+");
}

export function formatShortcutLabel(value: string): string {
	const parsed = parseShortcutKeyId(value);
	if (!parsed) return value;

	const modifierLabels: Record<Modifier, string> = {
		ctrl: "Ctrl",
		shift: "Shift",
		alt: "Alt",
		super: "Super",
	};

	let keyLabel = parsed.key;
	if (/^[a-z]$/.test(keyLabel) || /^f([1-9]|1[0-2])$/.test(keyLabel)) {
		keyLabel = keyLabel.toUpperCase();
	} else if (keyLabel === "esc") {
		keyLabel = "Esc";
	} else if (keyLabel === "pageup") {
		keyLabel = "PageUp";
	} else if (keyLabel === "pagedown") {
		keyLabel = "PageDown";
	} else if (SPECIAL_KEYS.has(keyLabel)) {
		keyLabel = keyLabel.charAt(0).toUpperCase() + keyLabel.slice(1);
	}

	return [...parsed.modifiers.map((modifier) => modifierLabels[modifier]), keyLabel].join("+");
}

export function formatShortcutSource(source: ShortcutSource): string {
	switch (source) {
		case "flag":
			return `--${SHORTCUT_FLAG}`;
		case "env":
			return SHORTCUT_ENV;
		case "settings":
			return `settings.json ${SHORTCUT_SETTINGS_SECTION}.${SHORTCUT_SETTINGS_KEY}`;
		default:
			return "default";
	}
}

export function readShortcutFromSettings(settings: unknown): unknown {
	if (!settings || typeof settings !== "object") return undefined;
	const section = (settings as Record<string, unknown>)[SHORTCUT_SETTINGS_SECTION];
	if (!section || typeof section !== "object") return undefined;
	return (section as Record<string, unknown>)[SHORTCUT_SETTINGS_KEY];
}

function pickRawShortcut(input: ShortcutInput): { value: string; source: Exclude<ShortcutSource, "default"> } | undefined {
	const sources: Array<Exclude<ShortcutSource, "default">> = ["flag", "env", "settings"];
	for (const source of sources) {
		const raw = input[source];
		if (raw === undefined || raw === null) continue;
		if (typeof raw === "string") {
			const trimmed = raw.trim();
			if (trimmed.length === 0) continue;
			return { value: trimmed, source };
		}
		return { value: String(raw), source };
	}
	return undefined;
}

export function resolveShortcutChoice(input: ShortcutInput): ShortcutChoice {
	const picked = pickRawShortcut(input);
	if (!picked) {
		return { kind: "key", key: DEFAULT_SHORTCUT, source: "default" };
	}

	const normalizedInput = picked.value.toLowerCase();
	if (normalizedInput === "off") {
		return { kind: "off", source: picked.source };
	}

	const normalized = normalizeShortcut(normalizedInput);
	if (!normalized) {
		return { kind: "invalid", value: picked.value, source: picked.source, fallback: DEFAULT_SHORTCUT };
	}

	return { kind: "key", key: normalized, source: picked.source };
}

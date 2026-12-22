# pi-prompt-draft-optimizer

[中文](README.md)

A Pi extension that rewrites a prompt draft (either the editor content or the text after `/optimize`) with the current model and writes the result back to the editor. It never sends the message automatically; you review the result and press Enter yourself.

## What it does

- Sends one request with the current session model (`ctx.model`): the system prompt is an English prompt-optimizer instruction set, and the user message contains a `<context>` block followed by the draft.
- The context block includes the current working directory, session name, and brief excerpts of recent user/assistant messages. It is only used to understand the project and intent, and never copied into the output.
- Drafts longer than 24000 characters are truncated before sending to the model.
- Matches the original language and preserves `@[label](...)` references, `@file`/`@path`/`@agent`/`@skill` mentions, `/command` and its arguments, paths, URLs, code blocks, inline code, error messages, variable names, and symbol names.
- Rewrites only the prompt itself, keeps one-sentence questions short, and adds structure (bullet points, numbered steps, expected output format, or clarifying constraints) only when it improves clarity.
- Uses minimal reasoning (`streamSimple` with `reasoning: "minimal"`), `cacheRetention: "none"`, and a 45-second timeout.
- Cleans the model output: trims whitespace, strips one outer markdown code fence wrapping the whole text, strips paired outer quotes (skipped when the original draft starts with a quote), and falls back to the original draft when nothing remains.
- Post-validates that `@[...](...)` references, @ mentions, `/command` tokens, and code blocks from the draft survived; if anything is missing it warns and keeps the original draft.
- Shows `优化中…` in the status bar while the request runs and clears it on success, failure, or timeout.
- Reports errors with a readable notification instead of letting the Pi process crash.

## Install

Install from npm (the `pi-prompt-optimizer` name is already taken on npm, so the package is published as `pi-prompt-draft-optimizer`):

```bash
pi install npm:pi-prompt-draft-optimizer
```

Install from GitHub:

```bash
pi install git:github.com/wandergis/pi-prompt-draft-optimizer
```

Install from a local directory (use an absolute path):

```bash
pi install /absolute/path/to/pi-prompt-draft-optimizer
```

Load once without changing settings:

```bash
pi -e /absolute/path/to/pi-prompt-draft-optimizer
```

## Usage

Type `/optimize` followed by the colloquial prompt you would normally write, then press Enter:

```
/optimize check the error in @src/app.ts and run the tests
```

The status bar shows `优化中…`, then the optimized text is written back to the editor. Review or edit it, then press Enter to send. Everything after `/optimize` is the draft itself; write what you want to say without adding instructions like "rewrite this prompt".

You can also write a draft in the editor and press `Ctrl+Alt+O` to optimize the current editor content directly. Pi 1.10.0 clears the editor before running a slash command, so plain `/optimize` with no text sees an empty editor and shows a notice that there is no draft to optimize.

`/revert` writes the text from before the last optimization back to the editor. That original text is kept in memory only and is lost after Pi restarts. `setEditorText` also enters the editor undo stack, so `Ctrl+-` can undo it as well.

## Shortcut configuration

The default shortcut is `Ctrl+Alt+O`. Override it with one of the following options; priority runs from high to low:

1. CLI flag:

```bash
pi --optimize-shortcut ctrl+alt+p
```

2. Environment variable:

```bash
PI_PROMPT_OPTIMIZER_SHORTCUT=ctrl+alt+p pi
```

3. `~/.pi/agent/settings.json`:

```json
{
  "promptOptimizer": {
    "shortcut": "ctrl+alt+p"
  }
}
```

The shortcut uses Pi's KeyId format (for example `ctrl+alt+p`, `shift+tab`, `f9`). Set it to `off` to skip shortcut registration; `/optimize` and `/revert` keep working. Invalid values show a warning and fall back to `Ctrl+Alt+O`. Restart Pi or run `/reload` after changing the setting.

## Development

```bash
npm install
npm run typecheck
npm test
```

- `extensions/prompt-optimizer/index.ts`: extension entry point; registers `/optimize`, `/revert`, and `Ctrl+Alt+O`.
- `src/prompt.ts`: system prompt for the optimizer.
- `src/clean.ts`: output cleanup helpers (fences and quotes).
- `src/context.ts`: draft truncation and session context block builder.
- `src/validate.ts`: preserved-content extraction and validation (references, mentions, commands, code blocks).
- `src/shortcut.ts`: shortcut config parsing, validation, and formatting.
- `test/`: unit tests for cleanup and extension commands.

---

Inspired by Alma.

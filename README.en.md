# pi-prompt-draft-optimizer

[中文](README.md)

A Pi extension and a Claude Code mod that rewrite a prompt draft (either the input content or the text after `/optimize`) with the current model and write the result back to the input box. Nothing is sent automatically; you review the result and press Enter yourself.

Both hosts share the system prompt, context block, output cleanup, and preserved-token validation in `src/`.

## What it does

- Sends one request with the current session model (`ctx.model`): the system prompt is an English prompt-optimizer instruction set, and the user message contains a `<context>` block followed by the draft.
- The context block includes the current working directory, session name, and brief excerpts of recent user/assistant messages. It is only used to understand the project and intent, and never copied into the output.
- Drafts longer than 24000 characters are truncated before sending to the model.
- Matches the original language and preserves `@[label](...)` references, `@file`/`@path`/`@agent` mentions, `[Image #N]`/`[paste #N ...]` attachment and paste placeholders, `/command` and its arguments, paths, URLs, code blocks, inline code, error messages, variable names, and symbol names.
- Rewrites only the prompt itself, keeps one-sentence questions short, and adds structure (bullet points, numbered steps, expected output format, or clarifying constraints) only when it improves clarity.
- Uses minimal reasoning (`streamSimple` with `reasoning: "minimal"`), `cacheRetention: "none"`, and a 45-second timeout.
- Cleans the model output: trims whitespace, strips one outer markdown code fence wrapping the whole text, strips paired outer quotes (skipped when the original draft starts with a quote), and falls back to the original draft when nothing remains.
- Post-validates that `@[...](...)` references, @ mentions, `[Image #N]`/`[paste #N ...]` placeholders, `/command` tokens, and code blocks from the draft survived; if anything is missing it warns and keeps the original draft.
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

## Auto reply suggestions (Pi extension)

After each agent turn finishes (`agent_settled`, after any automatic retry or compaction), the Pi extension asks the current model for 0 to 3 short replies you might send next. They appear above the editor in a custom widget titled `✦ 建议回复  (点击或按 Alt+1/2/3 填入)`. Each suggestion has its own numbered row with a highlight background, and the row under the cursor is highlighted. Nothing is shown when the model returns no replies, the run was aborted, there is no UI (print/JSON mode), the last message is from the user, or the request fails or times out (20 seconds).

- In fullscreen mode, left-click a suggestion row, or press `Alt+1`, `Alt+2`, or `Alt+3`, to put the matching suggestion into the editor. Nothing is sent automatically, and accepting a suggestion clears the widget.
- Run `/suggest` to pick a suggestion from a keyboard list (Enter fills it in). It shows a notice when there are no suggestions.
- Regular mode leaves the mouse to the terminal; use `Alt+1/2/3` or `/suggest` there.
- Sending a new message or starting a new run clears the current suggestions.
- To turn the feature off, set `promptOptimizer.suggestions` to `false` in `~/.pi/agent/settings.json`:

```json
{
  "promptOptimizer": {
    "suggestions": false
  }
}
```

Or set `PI_PROMPT_OPTIMIZER_SUGGESTIONS=off`. The default is on. Restart Pi or run `/reload` after changing the setting.

This feature only exists in the Pi extension; the Claude Code mod does not have it.

## Claude Code mod

The repository root is also a Claude Code plugin (`.claude-plugin/plugin.json` + `hooks/hooks.json` + `hooks/register.ts`). It uses the Mods API (`$.prompt.read()` / `$.prompt.fill()`) to rewrite the input box in place, giving the same experience as the Pi extension. Requires Claude Code v2.1.287 or later (tested on v2.1.358).

Load it for one session (use an absolute path):

```bash
claude --plugin-dir /absolute/path/to/pi-prompt-draft-optimizer
```

Install from GitHub (the repo root ships `.claude-plugin/marketplace.json`):

```bash
claude plugin marketplace add wandergis/pi-prompt-draft-optimizer
claude plugin install prompt-draft-optimizer@pi-prompt-draft-optimizer
```

Or inside a Claude Code session: `/plugin marketplace add wandergis/pi-prompt-draft-optimizer` and `/plugin install prompt-draft-optimizer@pi-prompt-draft-optimizer`.

Usage:

```
/optimize check the error in @src/app.ts and run the tests
```

- `/optimize <draft>`: optimizes the text after the command and writes it back to the input box without sending.
- Optimize a draft already in the input box from a key: bind `command:optimize` in `~/.claude/keybindings.json`, for example:

```json
{
  "bindings": [
    {
      "context": "Chat",
      "bindings": {
        "ctrl+alt+o": "command:optimize"
      }
    }
  ]
}
```

- `/revert`: writes the text from before the last optimization back to the input box.
- Where there is no input box (such as `claude -p "/optimize ..."`), the optimized prompt is printed as the command output.

Differences from the Pi version:

- Uses `$.model.complete` with the current session model (`$.session.model()`), `effort: "low"`, thinking off, `maxTokens: 8192`, and a 45-second timeout; if the session model is refused it retries once with `haiku`.
- The context block comes from `$.session.cwd()` and recent session messages (no session name).
- The shortcut relies on Claude Code's `command:optimize` keybinding.

## Development

```bash
npm install
npm run typecheck
npm test                 # vitest: test/*.spec.ts
claude plugin test .     # Claude Code mod tests: tests/*.test.ts
claude plugin validate . # validate the Claude Code plugin manifest and hooks module
```

- `extensions/prompt-optimizer/index.ts`: extension entry point; registers `/optimize`, `/revert`, `/suggest`, `Ctrl+Alt+O`, and the reply suggestion widget and shortcuts.
- `hooks/register.ts`: Claude Code mod entry; registers `/optimize` and `/revert` and writes back with `$.prompt.fill`.
- `src/optimize.ts`: cleanup + validation + fallback shared by the Pi and Claude Code adapters.
- `src/fill.ts`: classifies Claude Code mod `$.prompt.fill` results (only `no_composer` takes the printed fallback; other refusals only toast and stay out of the transcript).
- `src/prompt.ts`: system prompt for the optimizer.
- `src/clean.ts`: output cleanup helpers (fences and quotes).
- `src/context.ts`: draft truncation and session context block builder.
- `src/validate.ts`: preserved-content extraction and validation (references, mentions, commands, attachment/paste placeholders, code blocks).
- `src/shortcut.ts`: shortcut config parsing, validation, and formatting.
- `src/suggest.ts`: reply suggestion system prompt, prompt builder, output parsing and cleaning, cache, and settings helpers.
- `src/suggest-widget.ts`: suggestion widget row layout, row mapping, hover state, and the custom render/mouse component.
- `test/`: vitest unit tests (`*.spec.ts`); `tests/`: Claude Code mod tests run by `claude plugin test` (`*.test.ts`).

---

Inspired by Alma.

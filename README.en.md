# pi-prompt-optimizer

[中文](README.md)

A Pi extension that rewrites the prompt draft in the input editor with the current model and writes the result back to the editor. It never sends the message automatically; you review the result and press Enter yourself.

## What it does

- Sends one request with the current session model (`ctx.model`): the system prompt contains prompt-optimizer instructions, and the user message is the original draft.
- Keeps the original language and preserves `@[label](alma://...)`, `@file`, `@path`, `/command` and its arguments, paths, URLs, code blocks, inline code, and variable names.
- Rewrites only the prompt itself. It does not expand a one-sentence question into a long answer and adds structure only when it improves clarity.
- Uses a 45-second timeout and `cacheRetention: "none"`.
- Cleans the model output: trims whitespace, strips one outer markdown code fence wrapping the whole text, strips paired outer quotes (skipped when the original draft starts with a quote), and falls back to the original draft when nothing remains.
- Shows `优化中…` in the status bar while the request runs and clears it on success, failure, or timeout.
- Reports errors with a readable notification instead of letting the Pi process crash.

## Install

Install from npm (the package uses the `@wandergis` scope because the unscoped `pi-prompt-optimizer` name is already taken on npm):

```bash
pi install npm:@wandergis/pi-prompt-optimizer
```

Install from GitHub:

```bash
pi install git:github.com/wandergis/pi-prompt-optimizer
```

Install from a local directory (use an absolute path):

```bash
pi install /absolute/path/to/pi-prompt-optimizer
```

Load once without changing settings:

```bash
pi -e /absolute/path/to/pi-prompt-optimizer
```

## Usage

Write a draft in the editor and press `Ctrl+Alt+O`. The status bar shows `优化中…`, then the optimized text replaces the draft in the editor. Review or edit it, then press Enter to send.

`/optimize` reads the current editor draft and also accepts the draft as an argument:

```
/optimize Rewrite this prompt: check the error in @src/app.ts ...
```

Pi 1.10.0 clears the editor before running a slash command, so plain `/optimize` sees an empty editor in the interactive UI. Use `Ctrl+Alt+O` when the draft is still in the editor, or pass the draft after `/optimize`.

`/revert` writes the text from before the last optimization back to the editor. That original text is kept in memory only and is lost after Pi restarts. `setEditorText` also enters the editor undo stack, so `Ctrl+-` can undo it as well.

## Publishing

The repository publishes to npm through [`.github/workflows/publish.yml`](.github/workflows/publish.yml).

- Package name: `@wandergis/pi-prompt-optimizer`.
- Triggers: pushing a `v*` tag, or manually running the `publish` workflow (`workflow_dispatch`) from the Actions page.
- Node version: the workflow uses Node 24; the package itself requires Node `>=22.19.0`.
- Authentication: repository secret `NPM_TOKEN`. Create an npm granular access token with Read and write permission (or an automation token) on npmjs.com and store it as the secret. The workflow lets `actions/setup-node` write `.npmrc` through `registry-url`, then runs `npm publish --access public` with `NODE_AUTH_TOKEN`.
- Steps before publishing: verify the tag matches `package.json` (tag runs only), run `npm ci`, `npm run typecheck`, and `npm test`.

Set the secret locally (after `gh auth login`):

```bash
gh secret set NPM_TOKEN --repo wandergis/pi-prompt-optimizer
```

To release a new version, update `version` in `package.json` and `CHANGELOG.md`, commit, then create and push a matching tag:

```bash
version=$(node -p 'require("./package.json").version')
git add package.json package-lock.json CHANGELOG.md
git commit -m "chore: release v$version"
git tag -a "v$version" -m "v$version"
git push origin main "v$version"
```

You can also skip the tag and publish the current `package.json` version manually:

```bash
gh workflow run publish.yml --repo wandergis/pi-prompt-optimizer
```

npm rejects publishing the same version twice, so bump the version before publishing again.

## Development

```bash
npm install
npm run typecheck
npm test
```

- `extensions/prompt-optimizer/index.ts`: extension entry point; registers `/optimize`, `/revert`, and `Ctrl+Alt+O`.
- `src/prompt.ts`: system prompt for the optimizer.
- `src/clean.ts`: output cleanup helpers (fences and quotes).
- `test/`: unit tests for cleanup and extension commands.
- `.github/workflows/publish.yml`: npm publish workflow.

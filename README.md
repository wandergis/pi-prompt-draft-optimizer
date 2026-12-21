# pi-prompt-optimizer

[English](README.en.md)

Pi 扩展：用当前模型改写输入框里的提示词草稿，把结果写回输入框。不会自动发送，内容仍由你检查后按回车发送。

## 做什么

- 用当前会话模型（`ctx.model`）发一次请求，system prompt 是提示词优化器指令，user 消息是草稿原文。
- 保留原文语言，以及 `@[label](alma://...)`、`@file`、`@path`、`/command` 及其参数、路径、URL、代码块、行内代码、变量名。
- 只改写提示词本身；一句话的问题不扩写；只在能提升清晰度时加结构。
- 请求超时 45 秒，`cacheRetention: "none"`。
- 清理模型输出：去首尾空白，剥掉包住整段的一层 markdown 围栏，剥掉成对的外层引号（原文本身以引号开头时不剥）；清理后为空则保留原文。
- 调用期间在状态栏显示“优化中…”，成功、失败、超时后都会清除。
- 出错时用通知显示原因，不会让 Pi 进程崩溃。

## 安装

从 npm 安装（包名带 `@wandergis` scope，npm 上不带 scope 的 `pi-prompt-optimizer` 已被其他人占用）：

```bash
pi install npm:@wandergis/pi-prompt-optimizer
```

从 GitHub 安装：

```bash
pi install git:github.com/wandergis/pi-prompt-optimizer
```

从本地目录安装（路径写绝对路径）：

```bash
pi install /absolute/path/to/pi-prompt-optimizer
```

临时加载一次，不写入设置：

```bash
pi -e /absolute/path/to/pi-prompt-optimizer
```

## 用法

在输入框写好草稿，按 `Ctrl+Alt+O`。状态栏显示“优化中…”后，优化结果会替换输入框里的草稿。检查并按需修改，按回车发送。

`/optimize` 读取输入框当前草稿，也可以直接带参数：

```
/optimize 把这段提示词改清楚：帮我看看这个报错 ...
```

Pi 1.10.0 在提交斜杠命令前会清空输入框，所以在交互界面里直接输入 `/optimize` 时输入框是空的。保留草稿的场景请用 `Ctrl+Alt+O`，或者把草稿放在 `/optimize` 后面。

`/revert` 把上一次优化前的原文写回输入框。这份原文只存在内存里，重启 Pi 后失效。`setEditorText` 本身也会进撤销栈，`Ctrl+-` 同样能撤销。

## 发布

仓库通过 [`.github/workflows/publish.yml`](.github/workflows/publish.yml) 发布到 npm。

- 包名：`@wandergis/pi-prompt-optimizer`。
- 触发条件：推送 `v*` tag，或在 Actions 页面手动运行 `publish`（`workflow_dispatch`）。
- Node 版本：workflow 使用 Node 24；包本身要求 Node `>=22.19.0`。
- 认证：仓库 secret `NPM_TOKEN`。在 npmjs.com 创建一个有 Read and write 权限的 granular access token（或 automation token），写入 secret。workflow 通过 `actions/setup-node` 的 `registry-url` 生成 `.npmrc`，再用 `NODE_AUTH_TOKEN` 执行 `npm publish --access public`。
- 发布前步骤：校验 tag 与 `package.json` 版本一致（只在 tag 触发时）、`npm ci`、`npm run typecheck`、`npm test`。

在本机配置 secret（需要先 `gh auth login`）：

```bash
gh secret set NPM_TOKEN --repo wandergis/pi-prompt-optimizer
```

发布新版本的流程：先更新 `package.json` 的 `version` 和 `CHANGELOG.md`，提交后创建同名 tag 并推送：

```bash
version=$(node -p 'require("./package.json").version')
git add package.json package-lock.json CHANGELOG.md
git commit -m "chore: release v$version"
git tag -a "v$version" -m "v$version"
git push origin main "v$version"
```

也可以不创建 tag，手动触发当前 `package.json` 版本的发布：

```bash
gh workflow run publish.yml --repo wandergis/pi-prompt-optimizer
```

npm 不允许重复发布同一个版本号，再次发布前需要先提升版本号。

## 开发

```bash
npm install
npm run typecheck
npm test
```

- `extensions/prompt-optimizer/index.ts`：扩展入口，注册 `/optimize`、`/revert` 和 `Ctrl+Alt+O`。
- `src/prompt.ts`：优化器的 system prompt。
- `src/clean.ts`：输出清理函数（剥围栏、剥引号）。
- `test/`：清理函数和扩展命令的单测。
- `.github/workflows/publish.yml`：npm 发布 workflow。

# pi-prompt-draft-optimizer

[English](README.en.md)

Pi 扩展 / Claude Code mod：把输入框里的提示词草稿（或 `/optimize` 后面的内容）用当前模型改写得更清晰，再把结果写回输入框。不会自动发送，内容仍由你检查后按回车发送。

两个宿主共用 `src/` 里的 system prompt、上下文块、输出清理和保留内容校验逻辑。

## 做什么

- 用当前会话模型（`ctx.model`）发一次请求，system prompt 是英文提示词优化器指令；user 消息由 `<context>` 上下文块和待优化草稿组成。
- 上下文块包含当前工作目录、session 名和最近几条 user/assistant 消息摘要；它只用于理解项目和意图，不进入优化结果。
- 草稿超过 24000 字符时截断后再发给模型。
- 输出语言与原文一致，并保留 `@[label](...)` 引用、`@file`/`@path`/`@agent` 提及、`[Image #N]`/`[paste #N ...]` 附件和粘贴占位符、`/command` 及其参数、路径、URL、代码块、行内代码、错误信息、变量名和符号名。
- 只改写提示词本身；一句话的问题不扩写；只在能提升清晰度时添加结构（分点、步骤、输出格式、补充约束等）。
- 使用最小思考（`streamSimple`，`reasoning: "minimal"`）、`cacheRetention: "none"` 和 45 秒超时。
- 清理模型输出：去首尾空白，剥掉包住整段的一层 markdown 围栏，剥掉成对的外层引号（原文本身以引号开头时不剥）；清理后为空则保留原文。
- 后置校验：检查优化结果是否保留了草稿里的 `@[...](...)` 引用、@ 提及、`[Image #N]`/`[paste #N ...]` 占位符、`/command` 和代码块；缺失时发出警告并回退保留原文。
- 调用期间在状态栏显示“优化中…”，成功、失败、超时后都会清除。
- 出错时用通知显示原因，不会让 Pi 进程崩溃。

## 安装

从 npm 安装（`pi-prompt-optimizer` 已被其他人占用，所以包名用 `pi-prompt-draft-optimizer`）：

```bash
pi install npm:pi-prompt-draft-optimizer
```

从 GitHub 安装：

```bash
pi install git:github.com/wandergis/pi-prompt-draft-optimizer
```

从本地目录安装（路径写绝对路径）：

```bash
pi install /absolute/path/to/pi-prompt-draft-optimizer
```

临时加载一次，不写入设置：

```bash
pi -e /absolute/path/to/pi-prompt-draft-optimizer
```

## 用法

直接输入 `/optimize`，后面跟上你平时写的口语化提示词，回车：

```
/optimize 帮我看看 @src/app.ts 刚才报的错是怎么回事，顺便跑下测试
```

状态栏显示“优化中…”后，优化结果会写回输入框。检查并按需修改，按回车发送。`/optimize` 后面的内容就是待优化的草稿，直接写你想说的话，不需要额外加“帮我优化这段提示词”之类的说明。

也可以先在输入框写好草稿，再按 `Ctrl+Alt+O`，直接优化输入框里的当前内容。Pi 1.10.0 在提交斜杠命令前会清空输入框，所以单独输入 `/optimize` 时读不到之前的草稿，会提示没有可优化的草稿。

`/revert` 把上一次优化前的原文写回输入框。这份原文只存在内存里，重启 Pi 后失效。`setEditorText` 本身也会进撤销栈，`Ctrl+-` 同样能撤销。

## 配置快捷键

默认快捷键是 `Ctrl+Alt+O`。可以用以下方式修改，优先级从高到低：

1. CLI 参数：

```bash
pi --optimize-shortcut ctrl+alt+p
```

2. 环境变量：

```bash
PI_PROMPT_OPTIMIZER_SHORTCUT=ctrl+alt+p pi
```

3. `~/.pi/agent/settings.json`：

```json
{
  "promptOptimizer": {
    "shortcut": "ctrl+alt+p"
  }
}
```

快捷键使用 Pi 的 KeyId 格式（例如 `ctrl+alt+p`、`shift+tab`、`f9`）。设为 `off` 时不注册快捷键，`/optimize` 和 `/revert` 仍然可用。配置非法时会显示警告并回退到默认快捷键 `Ctrl+Alt+O`。修改后重启 Pi 或运行 `/reload` 生效。

## 自动建议回复（Pi 扩展）

每轮 agent 结束后（`agent_settled`，已经过自动重试和 compaction），Pi 扩展会调用当前模型生成 0 到 3 条你可能接下来要发的短回复，显示在输入框上方的自定义 widget 里。标题是 `✦ 建议回复  (点击或按 Alt+1/2/3 填入)`，每条建议单独一行，带序号和高亮背景，鼠标悬停时高亮当前行。模型返回空、本轮被中止、没有 UI（print/JSON 模式）、最后一条消息来自用户，或者请求失败/超过 20 秒时，不显示 widget。

- 在 fullscreen 模式下用鼠标左键点击某条建议，或按 `Alt+1`、`Alt+2`、`Alt+3`，把对应建议填入输入框，不会自动发送；填入后 widget 清除。
- 也可以输入 `/suggest`，用选择列表挑一条建议（回车填入）。没有当前建议时会提示。
- regular 模式下终端接管鼠标，用 `Alt+1/2/3` 或 `/suggest`。
- 自己发送新消息或开始新的 run 时，旧建议会清除。
- 关闭方法：在 `~/.pi/agent/settings.json` 里把 `promptOptimizer.suggestions` 设为 `false`：

```json
{
  "promptOptimizer": {
    "suggestions": false
  }
}
```

或者设置环境变量 `PI_PROMPT_OPTIMIZER_SUGGESTIONS=off`。默认开启。修改后重启 Pi 或运行 `/reload` 生效。

这个功能只在 Pi 扩展里，Claude Code mod 没有。

## Claude Code mod

仓库根目录同时是一个 Claude Code 插件（`.claude-plugin/plugin.json` + `hooks/hooks.json` + `hooks/register.ts`），用 Mods API 的 `$.prompt.read()` / `$.prompt.fill()` 原地改写输入框，体验和 Pi 扩展一致。需要 Claude Code v2.1.287 或更高版本（在 v2.1.358 上测试过）。

临时加载一次（路径写绝对路径）：

```bash
claude --plugin-dir /absolute/path/to/pi-prompt-draft-optimizer
```

从 GitHub 安装（仓库根目录带 `.claude-plugin/marketplace.json`）：

```bash
claude plugin marketplace add wandergis/pi-prompt-draft-optimizer
claude plugin install prompt-draft-optimizer@pi-prompt-draft-optimizer
```

或在 Claude Code 会话里用 `/plugin marketplace add wandergis/pi-prompt-draft-optimizer` 和 `/plugin install prompt-draft-optimizer@pi-prompt-draft-optimizer`。

用法：

```
/optimize 帮我看看 @src/app.ts 刚才报的错是怎么回事，顺便跑下测试
```

- `/optimize <草稿>`：优化后面的内容并写回输入框（不发送）。
- 在输入框写好草稿后按快捷键：`~/.claude/keybindings.json` 里把 `command:optimize` 绑到一个按键，例如：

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

- `/revert`：把上一次优化前的原文写回输入框。
- 无输入框的场景（如 `claude -p "/optimize ..."`）会直接把优化结果作为命令输出打印出来。

和 Pi 版的差异：

- 模型调用走 `$.model.complete`，使用当前会话模型（`$.session.model()`），`effort: "low"`、不开启 thinking、`maxTokens: 8192`、45 秒超时；会话模型被拒绝时回退到 `haiku` 重试一次。
- 上下文块来自 `$.session.cwd()` 和最近几条会话消息（不含 session 名）。
- 没有 `pi.on("input")` 式的自动发送 hook 注册；快捷键依赖 Claude Code 的 `command:optimize` keybinding。

## 开发

```bash
npm install
npm run typecheck
npm test                 # vitest：test/*.spec.ts
claude plugin test .     # Claude Code mod 测试：tests/*.test.ts
claude plugin validate . # 校验 Claude Code 插件清单和 hooks 模块
```

- `extensions/prompt-optimizer/index.ts`：扩展入口，注册 `/optimize`、`/revert`、`/suggest`、`Ctrl+Alt+O`，以及建议回复 widget 和快捷键。
- `hooks/register.ts`：Claude Code mod 入口，注册 `/optimize`、`/revert` 并调用 `$.prompt.fill` 写回输入框。
- `src/optimize.ts`：清理 + 校验 + 回退逻辑，供 Pi 和 Claude Code 两个适配器共用。
- `src/fill.ts`：Claude Code mod 的 `$.prompt.fill` 结果分类（仅 `no_composer` 走打印回退，其余拒绝只提示、不写入对话）。
- `src/prompt.ts`：优化器的 system prompt。
- `src/clean.ts`：输出清理函数（剥围栏、剥引号）。
- `src/context.ts`：草稿截断、会话上下文块构建。
- `src/validate.ts`：保留内容（引用、提及、命令、附件/粘贴占位符、代码块）提取与校验。
- `src/shortcut.ts`：快捷键配置解析、校验和格式化。
- `src/suggest.ts`：建议回复的 system prompt、提示词拼接、输出解析与清洗、缓存和开关读取。
- `src/suggest-widget.ts`：建议回复 widget 的行布局、行号映射、悬停状态和自定义组件渲染/鼠标处理。
- `test/`：vitest 单测（`*.spec.ts`）；`tests/`：`claude plugin test` 跑的 Claude Code mod 测试（`*.test.ts`）。

---

Inspired by Alma.

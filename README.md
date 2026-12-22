# pi-prompt-draft-optimizer

[English](README.en.md)

Pi 扩展：把输入框里的提示词草稿（或 `/optimize` 后面的内容）用当前模型改写得更清晰，再把结果写回输入框。不会自动发送，内容仍由你检查后按回车发送。

## 做什么

- 用当前会话模型（`ctx.model`）发一次请求，system prompt 是英文提示词优化器指令；user 消息由 `<context>` 上下文块和待优化草稿组成。
- 上下文块包含当前工作目录、session 名和最近几条 user/assistant 消息摘要；它只用于理解项目和意图，不进入优化结果。
- 草稿超过 24000 字符时截断后再发给模型。
- 输出语言与原文一致，并保留 `@[label](...)` 引用、`@file`/`@path`/`@agent`/`@skill` 提及、`/command` 及其参数、路径、URL、代码块、行内代码、错误信息、变量名和符号名。
- 只改写提示词本身；一句话的问题不扩写；只在能提升清晰度时添加结构（分点、步骤、输出格式、补充约束等）。
- 使用最小思考（`streamSimple`，`reasoning: "minimal"`）、`cacheRetention: "none"` 和 45 秒超时。
- 清理模型输出：去首尾空白，剥掉包住整段的一层 markdown 围栏，剥掉成对的外层引号（原文本身以引号开头时不剥）；清理后为空则保留原文。
- 后置校验：检查优化结果是否保留了草稿里的 `@[...](...)` 引用、@ 提及、`/command` 和代码块；缺失时发出警告并回退保留原文。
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

## 开发

```bash
npm install
npm run typecheck
npm test
```

- `extensions/prompt-optimizer/index.ts`：扩展入口，注册 `/optimize`、`/revert` 和 `Ctrl+Alt+O`。
- `src/prompt.ts`：优化器的 system prompt。
- `src/clean.ts`：输出清理函数（剥围栏、剥引号）。
- `src/context.ts`：草稿截断、会话上下文块构建。
- `src/validate.ts`：保留内容（引用、提及、命令、代码块）提取与校验。
- `src/shortcut.ts`：快捷键配置解析、校验和格式化。
- `test/`：清理函数和扩展命令的单测。

---

Inspired by Alma.

# Changelog

## [0.6.1] - 2027-01-01

### Added

- 新增 `src/fill.ts`（`classifyPromptFill`、`describeRefusedFill`）和 `test/fill.spec.ts`，把 Claude Code mod 的 `$.prompt.fill` 结果分类为纯函数并单测。
- 发布 workflow 在 `npm test` 之后安装固定版本 Claude Code CLI（2.1.358），运行 `claude plugin validate .` 和 `claude plugin test .`，发布前校验并测试 Claude Code mod。

### Fixed

- Claude Code mod：只有 `$.prompt.fill` 返回引擎自身的 `no_composer`（无输入框的 headless 场景）时才把优化结果作为命令输出打印，并标记 `isTextDisplayOnly: true`；`dialog`、`unanswered` 以及无原因的插件 hook 拒绝只 toast 提示，不再把优化结果或原文写进对话/模型后续请求。
- 补充 `tests/claude-code-mod.test.ts` 中填充被拒绝时不打印优化结果和原文的用例。

## [0.6.0] - 2026-12-30

### Added

- 建议回复改为输入框上方的自定义 widget：标题 `✦ 建议回复  (点击或按 Alt+1/2/3 填入)`，每条建议带序号和高亮背景，鼠标悬停时高亮当前行，所有行按终端宽度截断。
- 支持鼠标左键点击建议填入输入框（fullscreen 模式）；新增 `/suggest` 命令用键盘选择建议；保留 `Alt+1` / `Alt+2` / `Alt+3` 快捷键。
- 新增 `src/suggest-widget.ts`（行布局、坐标映射、悬停状态和组件）和 `test/suggest-widget.spec.ts`。
- 优化器 system prompt 和保留 token 校验新增附件/粘贴占位符：`[Image #N]`、`[paste #N ...]`（如 `[paste #1 +123 lines]`、`[paste #1 1234 chars]`）。改写时原样保留，缺失时触发原有的回退原文逻辑。
- 补充 `test/prompt.spec.ts` 和 `test/validate.spec.ts` 中的占位符测试。

### Changed

- 建议回复 widget 从输入框下方（`belowEditor`）移到默认的输入框上方（`aboveEditor`）。
- `package.json` 的 `peerDependencies` 增加 `@earendil-works/pi-tui`。

## [0.5.0] - 2026-12-29

### Added

- Pi 扩展新增自动建议回复：每轮 agent 结束（`agent_settled`）后调用当前模型生成 0 到 3 条用户可能发送的短回复，显示在输入框下方的「建议回复：」widget 里。
- 按 `Alt+1` / `Alt+2` / `Alt+3` 把对应建议填入输入框（不自动发送），接受后清除 widget；用户输入或新 run 开始时也会清除。
- 可通过 `settings.json` 的 `promptOptimizer.suggestions: false` 或环境变量 `PI_PROMPT_OPTIMIZER_SUGGESTIONS=off` 关闭，默认开启。
- 新增 `src/suggest.ts`（提示词、输出解析与清洗、LRU 缓存和请求去重、开关读取）、`test/suggest.spec.ts`，以及 `test/extension.spec.ts` 中的接线测试。
- 优化器 system prompt 按 Pi 语法调整：保留清单删掉不存在的 `@skill`（Pi 的技能命令 `/skill:name` 由 `/command` 覆盖），并补充目标环境说明，要求面向仓库工作区的 coding agent 给出直接、具体、偏工程的指令。

### Changed

- 扩展在 `session_start` 时额外注册 `alt+1`、`alt+2`、`alt+3` 三个快捷键。

## [0.4.0] - 2026-12-26

### Added

- Claude Code mod 适配：仓库根目录新增 `.claude-plugin/plugin.json`、`hooks/hooks.json` 和 `hooks/register.ts`，通过 Mods API 的 `$.prompt.read()` / `$.prompt.fill()` 注册 `/optimize`、`/revert`，原地改写输入框而不发送；无输入框时（`claude -p`）打印优化结果。快捷键通过 `~/.claude/keybindings.json` 把 `command:optimize` 绑到按键。
- 新增 `src/optimize.ts`（`finalizeOptimizedText`），统一清理、保留内容校验和回退逻辑，Pi 扩展和 Claude Code mod 共用。
- 新增 `tests/claude-code-mod.test.ts`（`claude plugin test` 运行）和 `test/optimize.spec.ts`。

### Changed

- system prompt 的 "Pi environment note" 改为通用的 "Environment context note"。
- vitest 测试文件由 `test/*.test.ts` 改名为 `test/*.spec.ts`，并新增 `vitest.config.ts` 只收集 `test/**/*.spec.ts`，避免和 `claude plugin test` 扫描的 `tests/*.test.ts` 冲突。

## [0.3.0] - 2026-12-22

### Changed

- `src/prompt.ts` 换成英文提示词优化器 system prompt：同语言输出，保留引用、提及、命令、代码、错误信息和符号名，不扩写简短问题，并列出可添加的具体结构类型。
- 优化请求加入 `<context>` 上下文块（当前工作目录、session 名、最近几条 user/assistant 消息摘要）；system prompt 说明 context 只用于理解项目/意图，不进入输出。
- 草稿超过 24000 字符时截断后再发送给模型。
- 优化调用改用 `ctx.modelRegistry.streamSimple`，设置 `reasoning: "minimal"`、`cacheRetention: "none"` 和 45 秒超时信号。

### Added

- 后置校验：提取草稿中的 `@[...](...)` 引用、@ 提及、`/command` 和代码块，优化结果缺失时发出警告并回退保留原文。
- 新增 `src/context.ts`、`src/validate.ts` 及对应单元测试。

## [0.2.0] - 2026-12-22

### Added

- 快捷键可配置：支持 `--optimize-shortcut`、环境变量 `PI_PROMPT_OPTIMIZER_SHORTCUT` 和 `settings.json` 的 `promptOptimizer.shortcut`，优先级为 CLI 参数 > 环境变量 > settings > 默认值。
- 设为 `off` 时跳过快捷键注册，`/optimize` 和 `/revert` 继续可用。
- 非法快捷键配置会显示警告并回退到默认快捷键 `Ctrl+Alt+O`。
- 新增 `src/shortcut.ts` 及对应单元测试。

### Changed

- 快捷键在 `session_start` 阶段解析并注册，空草稿提示显示当前生效的快捷键。

## [0.1.3] - 2026-12-21

### Changed

- `.github/workflows/publish.yml` 改用 npm Trusted Publishing（OIDC），不再使用 `NPM_TOKEN`。

## [0.1.2] - 2026-12-21

### Changed

- GitHub 仓库名改为 `pi-prompt-draft-optimizer`，与 npm 包名一致；更新 `package.json` 的仓库链接和 README 的 GitHub 安装地址。

## [0.1.1] - 2026-12-21

### Added

- `.github/workflows/publish.yml`：推送 `v*` tag 或手动触发时运行类型检查、测试并发布到 npm。
- `README.en.md`：英文版本，包含安装和使用说明。
- `RELEASING.md`：npm 发布流程、secret 配置和发布命令。

### Changed

- npm 包名改为 `pi-prompt-draft-optimizer`。`pi-prompt-optimizer` 已被其他人发布到 npm。
- `package.json` 增加 `publishConfig.access: "public"`、`homepage` 和 `bugs`。
- 提示词和 README 里的引用示例改成通用的 `@[label](...)`，不再写死特定协议的链接格式。

## [0.1.0] - 2026-12-21

### Added

- `/optimize`：读取输入框草稿（或命令参数里的草稿），用当前模型改写后写回输入框，不自动发送。
- `/revert`：把上一次优化前的原文还原到输入框。
- `Ctrl+Alt+O`：保留草稿时直接优化输入框内容。
- 输出清理：去首尾空白、剥掉包住整段的一层 markdown 围栏、剥掉成对引号，清理后为空时退回原文。
- 45 秒超时、`cacheRetention: "none"`、状态栏“优化中…”提示和可读错误通知。
- 清理函数与扩展命令的单元测试。

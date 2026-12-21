# Changelog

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

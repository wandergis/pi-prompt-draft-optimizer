# 发布说明

仓库通过 [`.github/workflows/publish.yml`](.github/workflows/publish.yml) 发布到 npm，使用 npm Trusted Publishing（OIDC），不需要 `NPM_TOKEN` secret。

## 配置

- 包名：`pi-prompt-draft-optimizer`。
- 触发条件：推送 `v*` tag，或在 Actions 页面手动运行 `publish`（`workflow_dispatch`）。
- Node 版本：workflow 使用 Node 24；包本身要求 Node `>=22.19.0`。
- 认证：在 npmjs.com 打开包设置 → Trusted publishing → GitHub Actions，填写：
  - Organization or user：`wandergis`
  - Repository：`pi-prompt-draft-optimizer`
  - Workflow filename：`publish.yml`
  - Environment name：留空
  - Allowed actions：勾选允许直接 `npm publish`
- workflow 通过 `permissions.id-token: write` 让 npm CLI 换取短期发布凭证。Trusted Publishing 要求 npm CLI `>=11.5.1`，workflow 在发布前执行 `npm install -g npm@latest`。
- 发布前步骤：校验 tag 与 `package.json` 版本一致（只在 tag 触发时）、`npm ci`、`npm run typecheck`、`npm test`。

## 发布新版本

先更新 `package.json`、`.claude-plugin/plugin.json` 的 `version` 和 `CHANGELOG.md`，提交后创建同名 tag 并推送：

```bash
version=$(node -p 'require("./package.json").version')
git add package.json package-lock.json CHANGELOG.md
git commit -m "chore: release v$version"
git tag -a "v$version" -m "v$version"
git push origin main "v$version"
```

也可以不创建 tag，手动触发当前 `package.json` 版本的发布：

```bash
gh workflow run publish.yml --repo wandergis/pi-prompt-draft-optimizer
```

发布后验证：

```bash
npm view pi-prompt-draft-optimizer version dist-tags --json
```

npm 不允许重复发布同一个版本号，再次发布前需要先提升版本号。

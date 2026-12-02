# 发版

> 一条命令发版：**改版本 → 打 tag → push**。发布前六道门全绿、版本一致性校验、发完自动回读 registry。

## 一次性配置（只做一次）

npm 现在鼓励 **Trusted Publishing（OIDC）**——不用把长期 token 放进 GitHub secrets。
这也正好躲开 2027-01 起「bypass-2FA 的 token 不能再直接发布」的限制。

1. 给 npm 账号**开 2FA**：npmjs.com → 头像 → Account → Two-Factor Authentication
2. 配 **Trusted Publisher**：npmjs.com → 你的包 `cxstudy-toolkit` → Settings → **Trusted Publishing**
   - Provider：**GitHub Actions**
   - Organization/User：`liuhaolong16`
   - Repository：`chaoxing-assistant`
   - Workflow filename：**`publish.yml`**（必须与 `.github/workflows/publish.yml` 完全一致）
   - Environment：留空

配好之后，`.github/workflows/publish.yml` 里那句 `npm publish --provenance` 就能用 GitOIDC 身份发布，**不需要任何 secret**。

<details>
<summary>不想配 Trusted Publishing 的话（备选：用 token）</summary>

1. 生成 **Granular Access Token**（Read and write，Packages 允许 `cxstudy-toolkit`）
2. GitHub 仓库 → Settings → Secrets and variables → Actions → New repository secret
   - Name：`NPM_TOKEN`
   - Value：那个 token
3. 把 `publish.yml` 的 `npm publish` 那步加一行：

```yaml
        env:
          NODE_AUTH_TOKEN: ${{ secrets.NPM_TOKEN }}
```

**代价**：长期 token 放在 secrets 里，2027-01 后 bypass-2FA 的 token 会被禁；届时要再回来换成 OIDC。
</details>

## 每次发版（三步）

```bash
# 1. 改版本号（会自动打一个 commit + tag）
npm version patch      # 0.12.0 → 0.12.1
# npm version minor    # 0.12.0 → 0.13.0
# npm version major    # 0.12.0 → 1.0.0

# 2. 顺手把 CHANGELOG 的 [Unreleased] 改成这一版（手动，别让脚本猜）

# 3. 推上去
git push --follow-tags
```

推上去之后 Actions 里的 **publish** 会依次做：

| 步骤 | 判据 |
|---|---|
| 单测 | 872 条（CI 上 4 条集成检查会显形为 skip，不算失败） |
| 自检 | 29 项 |
| 文档断链 / 凭据扫描 / 仓库地址 / 打包预检 | 各 1 道 |
| **版本一致性** | **tag 必须等于 `package.json` 的 version**，否则直接拒发 |
| 发布 | `npm publish --provenance`（OIDC 身份 + 来源证明） |
| **回读** | 真的去 `registry.npmjs.org/cxstudy-toolkit/<版本>` 查 HTTP 200，最多等 60 秒 |

**「publish 退出 0」不算成功**——registry 上查不到就报红。这一步是真判据：发过一次「退出 0 但 registry 上没有」的假绿。

## 手动跑（不发布，只验）

Actions → **publish** → Run workflow → `dry_run` 保持勾选 → 只跑门和 `npm pack --dry-run`，**不发**。

## 失败了怎么办

| 现象 | 原因 | 处理 |
|---|---|---|
| `版本一致性` 红 | tag 与 package.json 不同 | 改 `package.json` → 提交 → 删掉错 tag（`git tag -d vX` + `git push origin :vX`）→ 重打 |
| `发布` 报 `E403` / `E401` | Trusted Publisher 没配或配错 | 回「一次性配置」核对 workflow 文件名 |
| `发布` 报 `E404` | 用的 token 无效（npm 对无效 token 故意回 404） | 换 token 或改用 OIDC |
| `回读` 超时 | registry 传播慢，或进了 staged 队列 | 等 2 分钟重跑；仍不行去 npmjs.com 看包页是否有待批准提示 |
| `0.0.0-stage` 出现在版本列表 | npm 首次发布自动建的占位（**无害**） | 删它需要带 2FA 的 token 或网页操作；不删也不影响安装 |

## 为什么不做自动判断版本号

`npm version` 由人决定 patch/minor/major——**破坏性变更算不算 major 是产品判断，不是脚本能猜的**。
脚本只做「不许发错版本」的校验（tag ≠ package.json 就拒发），不做「该发哪个版本」的决定。

# Prisma Postgres 本机数据迁移记录

> 2026-12-24 更新：已额外应用 `20261224120000_user_identity_demo_and_rate_limits`（用户级订阅/权益、`user_tokens`、`is_demo`、`api_rate_limits`），云库现有 16 张 public 表；并新增 `db:migrate:pending:cloud` 用于按顺序应用尚未应用的 migration。以下内容保留为 2026-12-22 的初始导入记录。

## 本次目标和结果

目标为 Prisma Console 截图所示 `hilarious-violet-mink` 项目：`main` branch 下名为 `Development` 的 Prisma Postgres 数据库。通过配置文件中的 **direct / connection pooling off** 连接串，读取确认连到 PostgreSQL 17.2 数据库 `postgres`。连接串、用户名、密码和 session bearer token 均未写入本文件。

截至 2026-12-22，本次已完成：

1. 连接云数据库前做只读预检，确认 `public` 中尚无本项目业务表。
2. 在云库应用初始 migration、`20261222010000_funnel_checkout_foundation` 扩展 migration 和 token lifecycle migration，创建六张核心表和七张漏斗扩展表及 Prisma migration history。再次读取 `_prisma_migrations`，确认三次 migration 的名称、SHA-256 checksum 和完成状态匹配。
3. 在一个事务中从本机持久化 PGlite 导入用户、session、session token、答案、结果和订阅；session token 重新签发，数据库只保存新 token 的 SHA-256 哈希。
4. 行数、主键、所有 session 字段、JSON 答案/结果、BMI/目标日期/曲线、订阅字段以及恢复 token hash 均逐项核验。
5. 再运行只读核验命令，确认本地和云库内容一致，migration history 未漂移。

核验行数：`users=3`、`assessment_sessions=3`、`session_tokens=3`、`assessment_answers=9`、`assessment_results=3`、`subscriptions=3`，共 24 条业务记录；三个 session 均已完成，结果和模拟订阅状态均存在。`public` schema 另有 `_prisma_migrations` 表。

云端可复用的已支付演示 session ID（不包含 bearer token）：`1b3aa408-ced9-4ed2-8120-96fc84b2dbe0`、`90d45988-6aff-49f2-9b0f-6881e920377e`、`96b4a534-2a2d-4871-84d1-cb1c390d9565`。需读取对应 cookie 时，只在本机私下从恢复映射取该 ID 对应 token；不要粘贴 token 到聊天或 README。

## 本机文件和凭据保护

- `.env.migration.local`：本机 migration 的 direct URL 和可选 pooled URL。此文件被 `.gitignore` 忽略，不能提交或发送。
- `data/migration-private/pglite-source-backup.tar.gz`：导入前的压缩 PGlite 数据目录备份。
- `data/migration-private/session-recovery.json`：3 个已导入 session 的新原始 token 与 session ID 映射。它相当于 bearer credential；不要提交、复制到 README 或发到聊天。云库只存 token hash；本机浏览器原来持有的旧 cookie 不会自动适用于云库。
- `data/migration-private/migration-report.json`：不含连接串/原始 token 的迁移摘要。

整个 `data/migration-private/` 已加入 `.gitignore`。README、源码和 CI 不包含云端连接串。

## 你本机重做 / 复核的方法

第一次设置时，把 Prisma Console 的 direct / pooling off URL 填入 `.env.migration.local`：

```dotenv
DIRECT_URL="<direct PostgreSQL URL with pooling off>"
DATABASE_URL="<pooled PostgreSQL URL for app runtime>"
```

`DIRECT_URL` 和 `DATABASE_URL` 要来自同一个 Prisma 数据库；不能把 `DATABASE_URL` 的池化地址填到 `DIRECT_URL`。**当前数据库已迁移并有数据，所以不要再次运行首次迁移/导入命令。扩展表和演示方案已存在，后续只做只读核验。**安全的只读复核命令：

```powershell
npm run db:check-cloud
npm run db:verify-local-import:cloud
```

第一个命令输出 PostgreSQL 版本、表名、migration checksum 和 session 状态，但不输出连接串或原始 token。第二个命令对照本地 PGlite 和 Prisma Postgres 的行数、ID、数据内容及 recovery token hash；可以重复运行。

**以下命令只用于新建的空 Prisma 数据库，当前已经运行过，避免再跑：**

```powershell
npm run db:migrate:cloud
npm run db:import-local:cloud
```

迁移脚本有空目标检查，非空目标会停止；不要绕开该检查、清表或重导入。如果之后要更改 Prisma Schema，要新增 migration，不要改已应用的 initial migration。当前工作区已加入并执行 `20261222010000_funnel_checkout_foundation`：它补入当前/目标 BMI、分类和曲线 BMI 点，预留 health consent/contact，并创建 plan、offer、order、payment event、entitlement 模型；云库目前有 14 张 public 表，旧结果已经 backfill 且通过核验。

## 在线上复用旧 session

导入时为每个 session 重新签发 token。要用原有已支付演示 session 做 API 验证，在本机私下打开 `data/migration-private/session-recovery.json`，按目标 session ID 找对应 token，再在本地 PowerShell 中临时使用：

```powershell
$base = "https://<your-vercel-domain>"
$token = "<从本机 recovery 文件复制；不要发给任何人>"
Invoke-RestMethod -Uri "$base/api/sessions/current/result" -Headers @{ Cookie = "assessment_session=$token" }
```

返回完整结果表示恢复 token 可用；读取结果不修改数据。若只想演示 funnel，也可以直接在 Vercel 页面新建 session 并走完整流程。确认不再需要恢复旧 session 后，可自行删除包含明文 token 的 recovery 文件；请保留压缩数据库备份到确定不再需要回滚后再删除。

## Vercel 后续配置

在 Vercel 项目的 Environment Variables 中设置：

- `DATABASE_URL`：截图数据库的 pooled connection string，Next.js Prisma runtime 使用。
- `DIRECT_URL`：同一数据库的 direct / pooling off connection string，Prisma migration 使用。

至少配置实际部署用到的环境；若 Preview 和 Production 共用同一数据库，Preview 构建也可能运行 migration，生产项目更推荐给 Preview 使用单独数据库。`vercel-build` 会运行 `prisma generate && prisma migrate deploy && next build`。当前开发数据库已应用初始 migration，所以部署时 `migrate deploy` 应识别已完成 migration 而不会重复创建表；部署后再从 `GET /api/health` 和完整 funnel 做线上检查。

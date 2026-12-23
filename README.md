# 衡好健康测评原型

[![Test](https://github.com/moismin/health-assessment-funnel-demo/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/moismin/health-assessment-funnel-demo/actions/workflows/test.yml) · [GitHub 仓库](https://github.com/moismin/health-assessment-funnel-demo)（private）

一个可本机运行、可部署到 Vercel 的 Next.js App Router 健康测评 funnel 原型，覆盖分步保存、进度恢复、服务端评估、免费/会员结果差异和模拟支付，并带 Node 测试与 Playwright 浏览器端到端测试。前端使用 React/Next.js，API 使用 Next.js Route Handler，数据层使用 Prisma + PostgreSQL。无 `DATABASE_URL` 时，本地 `npm run dev` 用项目内持久化 PGlite 辅助开发；Vercel 部署必须配置托管 PostgreSQL。

## 本机运行

要求 Node.js 24 或更新版本。第一次在项目目录安装依赖并生成 Prisma Client：

```powershell
npm ci
npm run db:generate
npm run dev
```

打开 <http://127.0.0.1:3000>。第一次访问会创建匿名测评 session；按步骤填写后刷新页面，可以从数据库恢复已保存答案。结束时先看到免费结果，再点“查看计划与支付方式”走完邮箱、方案与支付确认，验证状态变化。`app/` 是 Next.js App Router 页面，`app/api/[[...path]]/route.ts` 是统一 API Route Handler。

本地开发默认使用持久化 PGlite。使用托管 PostgreSQL 时设置 `DATABASE_URL`（运行时 pooled URL）和 `DIRECT_URL`（Prisma migration 使用的 direct URL），再运行 `npm run db:migrate` 和 `npm run start`。Vercel 项目建议使用 `vercel-build`：它会生成 Prisma Client、执行迁移并构建 Next.js。不要在 Vercel 配置 `PGHOST`、`PGPORT` 或暴露 PGlite 开发 socket。

## 功能与接口

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `POST` | `/api/sessions` | 创建匿名测评 session，返回 session ID，并设置 HttpOnly cookie |
| `GET` | `/api/sessions/current` | 恢复当前 session 的答案、版本和会员状态 |
| `POST` | `/api/sessions/current/token/rotate` | 轮换 bearer token，旧 token 立即撤销，新的有效期为 1 天 |
| `POST` | `/api/sessions/current/token/revoke` | 撤销当前 bearer token 并清除 cookie |
| `PUT` | `/api/sessions/current/steps/:stepKey` | 增量保存 `profile`、`body` 或 `activity`；用 JSON `version` 或 `If-Match` 做乐观并发控制 |
| `POST` | `/api/sessions/current/complete` | 检查全部步骤后由服务端计算和保存结果 |
| `GET` | `/api/sessions/current/result` | 未订阅时只返回预览字段；订阅后才返回日期、曲线和输入快照 |
| `GET` | `/api/demo/sessions/:sessionId/result` | 只读演示入口；仅允许名单内 session，可用 `?view=preview` 强制查看付费前投影；无需 cookie |
| `POST` | `/api/sessions/current/contact` | 保存邮箱、通知同意和可选地区/时区；不实际发邮件 |
| `GET/POST` | `/api/sessions/current/health-consents` | 读取/记录健康数据同意占位；当前 UI 不强制装配 |
| `POST` | `/api/sessions/current/offers` | 创建并返回 7/28/84 天模拟方案的 offer snapshot |
| `POST` | `/api/sessions/current/orders` | 以支付宝/微信为模拟渠道创建 CNY 演示订单；不调用真实支付接口 |
| `POST` | `/api/orders/:orderId/simulate-payment` | 记录幂等 mock payment event，激活订单/订阅/概念权益 |
| `GET` | `/api/sessions/current/entitlements` | 返回付款后的概念内容权益 |
| `POST` | `/api/pay` | 模拟支付并激活当前 session 的订阅；拒绝客户端传入会员状态 |
| `GET` | `/api/health` | 健康检查 |

API 错误统一返回 `{ "error": { "code": "...", "message": "..." } }`。session cookie 中的随机 token 只存浏览器；数据库仅保存 token 的 SHA-256 哈希。session token 有 1 天过期时间，支持服务端撤销和轮换。结果接口由服务端分别组装 preview/full 响应，非会员响应本身不含 `targetDate`、`trajectory` 或 `inputs`，不只是前端遮挡。

### 数据关系

```mermaid
erDiagram
  USER ||--o{ ASSESSMENT_SESSION : owns
  ASSESSMENT_SESSION ||--|| SESSION_TOKEN : authenticates
  ASSESSMENT_SESSION ||--o{ ASSESSMENT_ANSWER : saves
  ASSESSMENT_SESSION ||--o| ASSESSMENT_RESULT : calculates
  ASSESSMENT_SESSION ||--|| SUBSCRIPTION : gates
```

Prisma schema 和 PostgreSQL migration 现在还包含 `health_consents`、`questionnaire_contacts`、`plan_catalog`、`offer_exposures`、`orders`、`payment_events` 和 `entitlements`。字段、关系、复合主键、唯一约束、索引和级联行为见 [`docs/database-schema.md`](docs/database-schema.md)。答案以 `(session_id, step_key)` 为唯一键，使用当前版本号更新会 upsert；带旧版本号的重试返回 `409`，目前没有 `Idempotency-Key` 机制。session 的 `version` 用于拒绝陈旧页面覆盖新答案。结果保存输入快照、当前/目标 BMI、分类、算法版本和带 BMI 点的曲线。

### 模拟支付调用

下面命令使用同一个 cookie jar。先建 session，再依次保存三步（版本号从 0 递增到 3），最后完成测评、读取免费结果、模拟支付并读取完整结果。Windows PowerShell 请用 `curl.exe`，避免命中 PowerShell 的 `curl` 别名。

```bash
BASE=http://127.0.0.1:3000
JAR=.cookies.txt

curl -sS -c "$JAR" -b "$JAR" -H 'Content-Type: application/json' -d '{}' "$BASE/api/sessions"
curl -sS -c "$JAR" -b "$JAR" -X PUT -H 'Content-Type: application/json' -d '{"version":0,"data":{"gender":"female","ageBand":"18_29","goal":"lose_weight","currentBuild":"plus_sized","targetBuild":"mid_sized"}}' "$BASE/api/sessions/current/steps/profile"
curl -sS -c "$JAR" -b "$JAR" -X PUT -H 'Content-Type: application/json' -d '{"version":1,"data":{"age":28,"heightCm":168,"weightKg":70,"targetWeightKg":64}}' "$BASE/api/sessions/current/steps/body"
curl -sS -c "$JAR" -b "$JAR" -X PUT -H 'Content-Type: application/json' -d '{"version":2,"data":{"frequency":"moderate"}}' "$BASE/api/sessions/current/steps/activity"
curl -sS -c "$JAR" -b "$JAR" -X POST -H 'Content-Type: application/json' -d '{"version":3}' "$BASE/api/sessions/current/complete"
curl -sS -b "$JAR" "$BASE/api/sessions/current/result"
curl -sS -c "$JAR" -b "$JAR" -X POST -H 'Content-Type: application/json' -d '{}' "$BASE/api/pay"
curl -sS -b "$JAR" "$BASE/api/sessions/current/result"
```

每次新建的 session ID 都不同；部署后把 `BASE` 替换为 Vercel 域名即可重放。不要把包含 session cookie 的文件提交到 Git。

### 已支付演示 session 与付费前后对比

鉴权使用 cookie 中的私有 token，因此 `sessionId` 本身不能直接读取普通接口。为了让评审不持有 token 也能对比付费前后的响应，项目提供了只读、无副作用的演示入口 `/api/demo/sessions/:sessionId/result`，只允许以下内置演示 session（不存在或不在名单内一律 `404`）：

| 状态 | sessionId |
| --- | --- |
| 已支付（`subscription=active`，返回完整结果） | `1b3aa408-ced9-4ed2-8120-96fc84b2dbe0` |
| 已支付 | `90d45988-6aff-49f2-9b0f-6881e920377e` |
| 已支付 | `96b4a534-2a2d-4871-84d1-cb1c390d9565` |
| 已完成但未支付（返回脱敏预览） | `3c5da504-e8f8-4124-aa83-72249da4b725` |

```bash
BASE=http://127.0.0.1:3000
# 已支付 session 的完整结果
curl -sS "$BASE/api/demo/sessions/1b3aa408-ced9-4ed2-8120-96fc84b2dbe0/result"
# 同一个已支付 session 的“付费前”视角（只有 BMI 端点，没有日期/周数/轨迹/输入快照）
curl -sS "$BASE/api/demo/sessions/1b3aa408-ced9-4ed2-8120-96fc84b2dbe0/result?view=preview"
# 未支付 session 默认返回预览；显式索要完整结果会得到 402
curl -sS "$BASE/api/demo/sessions/3c5da504-e8f8-4124-aa83-72249da4b725/result"
curl -sS "$BASE/api/demo/sessions/3c5da504-e8f8-4124-aa83-72249da4b725/result?view=full"
```

如果部署指向另一个数据库，用逗号分隔的 `DEMO_SESSION_IDS` 环境变量覆盖内置名单；`view=preview` 始终可用，`view=full` 只有在 session 订阅为 `active` 时才返回完整数据，否则返回 `402 SUBSCRIPTION_REQUIRED`。该入口不接受写操作，也不会返回或暴露 session token。

### Vercel 环境变量

在 Vercel 的 Production 和 Preview 环境中配置：

```text
DATABASE_URL=postgres://...pooled.../postgres?sslmode=require
DIRECT_URL=postgres://...direct.../postgres?sslmode=require
```

`DATABASE_URL` 用于应用运行时连接，`DIRECT_URL` 给 `prisma migrate deploy` 使用。不要把真实密码写入仓库或 README。Prisma Postgres 支持通过 Prisma Console 创建空数据库；如果要把已有 PostgreSQL 快照导入 Prisma Postgres，应按 `pg_dump` → `pg_restore` → 行数核对 → 切换连接串的流程操作。当前本地 PGlite 数据只有演示记录，Vercel 不会读取本地 `data/pglite` 目录。

本机已把 `data/pglite/` 的初始演示数据导入截图所示 Prisma Postgres Development 数据库，并完成三次 migration、行数/ID/内容、migration checksum 与 session token hash 核验。扩展 migration 后云库为 14 张 public 表；后续演示 session 的数量会随走查变化，以只读核验命令输出为准。部署和完整说明见 [`docs/prisma-postgres-migration.md`](docs/prisma-postgres-migration.md)。迁移 URL 保存在 Git 忽略的 `.env.migration.local`；`data/migration-private/` 保存本机压缩源库备份和恢复 token 文件，均不得提交或分享。

可重复执行以下只读检查：

```powershell
npm run db:check-cloud
# 只有在云库尚未产生新的演示 session 时，才运行初始快照的逐行核验
npm run db:verify-local-import:cloud
```

`db:check-cloud` 会检查 14 张表和三次 migration checksum。`db:verify-local-import:cloud` 是初始 PGlite 快照的严格行数/内容核验；云端后来新增 session 后，它会如实报告行数漂移，不应为了让它通过而清理云数据。不要再运行首次用的 `npm run db:migrate:cloud` 或 `npm run db:import-local:cloud`；当前云库已有表和数据，重新执行会被空库保护检查拒绝。

## 算法假设

- 仅接收成人测评：年龄 18–100 岁（整数）、身高 120–230 cm、体重和目标体重 30–300 kg；身高和体重最多保留 1 位小数。服务端拒绝非有限数字、额外字段和无效枚举。
- 目标体重需在当前体重的 70%–130% 范围内；减重/增重目标方向必须与目标一致；维持目标与当前体重的差值不超过 3%。这些是本原型的输入边界，不是医学标准。
- BMI = 体重(kg) / 身高(m)²。
- 热量是透明的演示估算：静息估值 `10×体重 + 6.25×身高 - 5×年龄 - 78`，其中 `-78` 是 Mifflin–St Jeor 两个常见性别系数 `+5` 与 `-161` 的中点，不按性别答案切换系数。再乘活动系数（1.2 / 1.375 / 1.55 / 1.725），按减重、维持或增重分别调整 -300 / 0 / +300 千卡，最后限制在 1200–4500。该估算未经过临床验证，限制值也不是个体化处方。
- 预测速度按每周当前体重的 0.5% 估算，并限制在 0.25–0.75 kg/周；目标日期是该假设下的推算，不是保证。

估算仅用于演示产品流程，不是营养处方或医疗建议。真实产品应由合格专业人员审定算法与边界后再开放使用。

### 本轮竞品数据流补充

- 问卷现在收集性别、年龄区间、精确年龄、身高、当前体重、当前体型、目标体重、目标体型和运动频率。年龄区间与体型会进入 JSONB 答案快照；它们不改变后续问卷分支。
- 服务端用身高和当前/目标体重计算两个 BMI，并按性别选择演示展示分类（偏瘦 / 正常 / 偏重）。这是产品展示假设，不是医学诊断标准；人物性别示意图可以由前端依据 `gender` 选择，算法仍保存并使用原始答案快照。
- 免费结果返回 BMI、目标 BMI、分类和两个预览曲线端点；完整结果才返回按周体重/BMI 轨迹和目标日期。
- 付款前需要填写邮箱；邮箱同意与健康同意分开建模。付款成功时只记录 `pending` 或 `suppressed` 的通知状态，不实际发送邮件。
- 方案、订单、支付事件和权益已分开建模。支付宝/微信只是模拟渠道，价格是项目内“演示价”，不代表 BetterMe 报价，也不调用真实支付接口。

## 自动化测试

```powershell
npm test          # 27 个单元/HTTP/Prisma 集成测试
npm run test:e2e  # Playwright Chromium 浏览器端到端测试
```

`npm test` 使用 Node 内置 test runner。当前 27 个测试涵盖：

- 算法单元测试：BMI、摄入估值、目标日期、热量上下限、年龄区间、目标体重 70%/130% 与维持 ±3% 边界、缺失/非有限/非数字/越界/额外字段；
- 保存与恢复集成测试：分步 upsert、中断后恢复、乱序、重复提交、版本冲突、双并发更新、cookie 隔离；
- 数据校验 HTTP 边界：字符串数值、null、非整数年龄、空步骤、超范围身高/体重/目标体重、两位小数、`1e999`（解析为 Infinity）、会员字段注入；
- 鉴权投影：非会员响应不含 `trajectory`、`targetDate`、`inputs`，也不含 `week`/`date`（避免用周数反推目标日期）；会员返回完整结果；
- `/api/pay` 幂等支付，以及 UI 订单支付路径（orders + simulate-payment）后结果由 preview 变为 full；
- 演示只读入口：付费前后投影、未支付时 `view=full` 返回 402、非名单 ID 返回 404；
- PostgreSQL migration 的表、索引、CHECK 约束。

API 集成测试通过 [`tests/http-harness.ts`](tests/http-harness.ts) 的薄适配层直接调用生产 `handleApiRequest`，不再复制路由实现。GitHub Actions 启动 PostgreSQL 16、执行 `prisma migrate deploy` 后运行上述测试、`npm run typecheck`、`npm run build`，再用 Chromium 对 `next start` 跑 Playwright。`npm run test:e2e` 覆盖：填写 9 个问题 → 中途刷新后端恢复进度 → 免费预览 → 邮箱/方案/模拟支付 → 完整结果 → 再刷新仍为完整结果。本地跑 E2E 前需要执行一次 `npx playwright install chromium`（若本机已有 Chrome/Edge，可设 `E2E_CHANNEL=chrome` 或 `E2E_CHANNEL=msedge` 直接复用，不需要下载）。

### 覆盖取舍与暂未覆盖

优先覆盖算法边界、服务端权限投影、版本并发和支付前后的状态迁移，因为这些位置一旦出错，会导致错误健康结论、付费内容泄漏或数据被陈旧写入覆盖。以下暂未覆盖，原因是本轮聚焦后端核心链路与单浏览器主流程：

- 真实支付服务商的异步 webhook、验签、退款/拒付：题目只要求模拟支付；当前 `payment_events` 仅记录 mock 事件。
- 真实邮件发送、通知队列与退信处理：目前只保存通知状态（`pending` / `suppressed`），不实际投递。
- 多浏览器/多标签页人工并发与断网重试：服务端已用版本号 + `Serializable` 事务覆盖并发写入；未做浏览器级混沌测试，也未引入 `Idempotency-Key`。
- 压力测试与性能基准：原型的演示数据量很小，优先保证正确性。
- 浏览器兼容性矩阵：CI 目前只跑 Chromium。
- 算法医学/营养学审核：性别中性公式、BMI 分类阈值、热量上下限与减重速度均为演示假设，不是临床标准。

远程 CI 状态以本页徽章及 [Actions 记录](https://github.com/moismin/health-assessment-funnel-demo/actions/workflows/test.yml)为准。

## 参考竞品：BetterMe Quiz Funnel

完整产品调研与走查记录见 [`docs/funnel-observations.md`](docs/funnel-observations.md)；逐页原始记录保留在 [`docs/betterme-walkthrough.md`](docs/betterme-walkthrough.md)。本轮落地过程见 [`docs/funnel-implementation.md`](docs/funnel-implementation.md)。整合文档把真实浏览器走查、用户补充的 BMI/offer/付款边界观察，以及本地 HTML、`__NEXT_DATA__`、bundle 中的页面配置、答案结构、接口线索和推荐数据库设计放在同一条数据流里。虚构问卷数据仅用于走查；具体 BMI 和价格未写入记录，支付未确认；61%/71% 促销标为动态走查观察。

## AI 协作复盘

- AI 协助把题目拆成 session/答案/结果/订阅数据关系、接口契约、算法纯函数和对应测试用例；本地执行测试后再根据实际行为调整。
- 我采用了版本号乐观锁、答案 upsert 和免费/会员两种服务端响应投影。测试不只检查页面是否隐藏曲线，也检查免费 JSON 中没有 `trajectory`、`targetDate` 和输入快照。
- 一开始 npm 默认源解析 Prisma 包很慢，Docker 服务也未启动；随后切换到可用的 npm 镜像、将 Prisma binary mirror 配到对应镜像，并手动完成 Prisma engines 下载，最终成功生成 Prisma Client 和接通本地 PGlite。PGlite 的 PostgreSQL-wire 兼容用于本地开发与测试；Prisma Postgres Development 已完成扩展 migration、演示数据导入和只读核验；Vercel 公网部署已完成，本轮未重新执行线上 smoke test。
- 算法中的性别中性估值、摄入量上下限和目标变化速度都是演示假设，不是临床标准。它们需要产品/专业人员复核后才适合真实用户使用。

## 两天实施思路与顺序

挑战说明的标题和交付要求写“2 天”，文末建议节奏却列出“第 1 天 / 第 2 天 / 第 3 天”。本原型按更严格的 **2 天** 排序，先确保后端闭环和线上演示，弱化像素级 UI；拆分与本次代码对应的任务见 [`docs/implementation-plan.md`](docs/implementation-plan.md)。

## 第一版范围与尚未完成项

当前运行时已从 SQLite 改为 Prisma Client + PostgreSQL provider，并完成 Next.js App Router 迁移；本地/自动化测试使用持久化或临时 PGlite 数据库。本机 PGlite 的初始演示数据也已导入截图所示 Prisma Postgres Development 数据库，扩展 migration 与只读核验均已完成。完整 row counts、字段/ID、migration checksum 和 token-hash 核验见 [`docs/prisma-postgres-migration.md`](docs/prisma-postgres-migration.md)。Vercel 公网部署已完成；本轮未重新执行线上 cookie smoke test，真实邮件和真实支付 provider 仍未接入。

## 本轮补充实施记录

本次对 SQLite→Prisma/PostgreSQL、竞品走查、算法、测试和 schema 图的修改/验证过程记录于 [`docs/implementation-update-2026-12-21.md`](docs/implementation-update-2026-12-21.md)。云端数据导入和部署连接变量记录于 [`docs/prisma-postgres-migration.md`](docs/prisma-postgres-migration.md)；BetterMe 后续页面走查范围亦在对应说明中注明。

# 衡好健康测评原型

[![Test](https://github.com/moismin/health-assessment-funnel-demo/actions/workflows/test.yml/badge.svg?branch=main)](https://github.com/moismin/health-assessment-funnel-demo/actions/workflows/test.yml) · [线上演示](https://health-assessment-funnel-demo.vercel.app) · [GitHub 仓库](https://github.com/moismin/health-assessment-funnel-demo)（private）

> **线上演示：<https://health-assessment-funnel-demo.vercel.app>**（公网可访问，无需登录）
>
> Vercel 生成的部署专用地址（`*-<随机后缀>-moismin.vercel.app`）默认受 Vercel Authentication 保护，未登录会返回 401；评审和演示请使用上面的生产别名。如果生产别名也出现 401，请在 Vercel 项目设置中关闭 Deployment Protection，或把评审邮箱加入团队。

一个可本机运行、已部署到 Vercel 的 Next.js App Router 健康测评 funnel 原型。覆盖分步保存、进度恢复、服务端健康评估、免费/会员结果差异、模拟支付和只读演示对比入口；前端使用 React/Next.js，API 使用 Next.js Route Handler，数据层使用 Prisma + PostgreSQL。无 `DATABASE_URL` 时，本地 `npm run dev` 使用项目内持久化 PGlite 辅助开发；Vercel 部署使用托管 PostgreSQL。

## 交付物速览

| 题目要求 | 本项目交付 |
| --- | --- |
| 完整可演示的线上链接 | <https://health-assessment-funnel-demo.vercel.app> |
| `/pay` 可重放调用方式 | 见下文“完整 `/pay` 重放”；同样可用于线上 |
| 已支付测试 sessionId | 见“演示 session 与付费前后对比”（3 个已支付 + 1 个未支付 session） |
| 代码仓库 + README + API 文档 | [GitHub 仓库](https://github.com/moismin/health-assessment-funnel-demo)（private，需邀请评审邮箱）及本 README |
| 自动化测试 + CI | `npm test`（27 个测试）、`npm run test:e2e`（Playwright）、GitHub Actions 一键运行并已通过 |
| 数据库 Schema 图 | 见“数据模型”；字段级完整版见 [`docs/database-schema.md`](docs/database-schema.md) |
| AI 使用复盘（含被否决的方案） | 见“AI 协作复盘” |
| 参考竞品调研与走查记录 | 见 [`docs/funnel-observations.md`](docs/funnel-observations.md)、[`docs/betterme-walkthrough.md`](docs/betterme-walkthrough.md) |

## 线上验收

### 1. 健康检查与免费/会员对比

```bash
BASE=https://health-assessment-funnel-demo.vercel.app

# 健康检查
curl -sS "$BASE/api/health"

# 已支付 session：完整结果（含 targetDate、trajectory、inputs）
curl -sS "$BASE/api/demo/sessions/1b3aa408-ced9-4ed2-8120-96fc84b2dbe0/result"

# 同一个已支付 session 的“付费前”视角：服务端只返回 BMI 端点和预览字段
curl -sS "$BASE/api/demo/sessions/1b3aa408-ced9-4ed2-8120-96fc84b2dbe0/result?view=preview"

# 未支付且已完成测评的 session：默认只返回预览；显式索要完整结果返回 402
curl -sS "$BASE/api/demo/sessions/3c5da504-e8f8-4124-aa83-72249da4b725/result"
curl -sS "$BASE/api/demo/sessions/3c5da504-e8f8-4124-aa83-72249da4b725/result?view=full"
```

Windows PowerShell 请使用 `curl.exe`，避免命中 PowerShell 的 `curl` 别名。

### 2. 浏览器完整走查

打开 <https://health-assessment-funnel-demo.vercel.app>，按页面依次选择性别、年龄段、目标、当前/目标体型，填写年龄、身高、当前体重、目标体重和运动频率；中途刷新页面应回到已保存的下一步。提交后先看到免费预览，点击“查看计划与支付方式”，经邮箱、方案、支付确认后即可看到目标日期和完整预测曲线；再次刷新页面，完整结果仍会从数据库恢复。

## 本机运行

要求 Node.js 24 或更新版本。首次安装依赖并生成 Prisma Client：

```powershell
npm ci
npm run db:generate
npm run dev
```

打开 <http://127.0.0.1:3000>。本地开发默认使用持久化 PGlite，并在 `data/pglite/` 下保存数据；`data/pglite/` 已被 Git 忽略。

使用托管 PostgreSQL 时，设置 `DATABASE_URL`（运行时 pooled URL）和 `DIRECT_URL`（migration 使用的 direct URL），再运行：

```powershell
npm run db:migrate
npm run build
npm run start
```

Vercel 使用 `npm run vercel-build`（`prisma generate && prisma migrate deploy && next build`）。不要把真实密码、数据库连接串、cookie、session token 写入仓库或 README。`PGHOST`、`PGPORT` 仅用于本地 PGlite 开发，不要在 Vercel 配置。

## 功能与接口

| 方法 | 路径 | 用途 |
| --- | --- | --- |
| `POST` | `/api/sessions` | 创建匿名测评 session，返回 session ID，并设置 HttpOnly cookie |
| `GET` | `/api/sessions/current` | 恢复当前 session 的答案、版本、完成状态和会员状态 |
| `POST` | `/api/sessions/current/token/rotate` | 轮换 bearer token，旧 token 立即撤销，新 token 有效期 1 天 |
| `POST` | `/api/sessions/current/token/revoke` | 撤销当前 bearer token 并清除 cookie |
| `PUT` | `/api/sessions/current/steps/:stepKey` | 增量保存 `profile`、`body` 或 `activity`；用 JSON `version` 或 `If-Match` 做乐观并发控制 |
| `POST` | `/api/sessions/current/complete` | 校验全部步骤后，由服务端计算并持久化评估结果 |
| `GET` | `/api/sessions/current/result` | 根据订阅状态由服务端组装预览或完整结果 |
| `GET` | `/api/demo/sessions/:sessionId/result` | 只读演示入口；仅允许名单内 session，`?view=preview` 可查看付费前投影；无需 cookie |
| `POST` | `/api/sessions/current/contact` | 保存邮箱、通知同意和可选地区/时区；不实际发送邮件 |
| `GET/POST` | `/api/sessions/current/health-consents` | 读取/记录健康数据同意占位；当前 UI 不强制装配 |
| `POST` | `/api/sessions/current/offers` | 创建并返回 7/28/84 天演示方案的 offer snapshot |
| `POST` | `/api/sessions/current/orders` | 以支付宝/微信为演示渠道创建 CNY 演示订单；不调用真实支付接口 |
| `POST` | `/api/orders/:orderId/simulate-payment` | 记录幂等 mock payment event，激活订单、订阅和概念权益 |
| `GET` | `/api/sessions/current/entitlements` | 返回付款后的概念内容权益 |
| `POST` | `/api/pay` | 模拟支付并激活当前 session 的订阅；拒绝客户端传入会员状态 |
| `GET` | `/api/health` | 健康检查 |

API 错误统一返回 `{ "error": { "code": "...", "message": "..." } }`。session cookie 中的随机 token 只保存在浏览器；数据库只保存 token 的 SHA-256 哈希。session token 有 1 天有效期，支持服务端撤销和轮换。结果接口由服务端分别组装 preview/full 响应，非会员响应本身不含 `targetDate`、`trajectory` 或 `inputs`，也不返回周数/日期，避免通过“当前日期 + 周数”反推出被保护的目标日期。

## 演示 session 与付费前后对比

普通接口通过 cookie 中的私有 token 鉴权，`sessionId` 本身不能直接读取结果。为了让评审不持有 token 也能直接对比付费前后的服务端返回，项目提供只读、无副作用的 `/api/demo/sessions/:sessionId/result`：

- 只允许下列虚构演示 session；不存在的或不在名单内的 ID 一律返回 `404`；
- 不需要 cookie，也不会返回或暴露任何 session token；
- `view=preview` 始终返回脱敏预览；
- `view=full` 只在 session 的实际订阅为 `active` 时返回完整结果，否则返回 `402 SUBSCRIPTION_REQUIRED`；
- 不提供任何写操作。

| 状态 | sessionId |
| --- | --- |
| 已支付（完整结果） | `1b3aa408-ced9-4ed2-8120-96fc84b2dbe0` |
| 已支付（完整结果） | `90d45988-6aff-49f2-9b0f-6881e920377e` |
| 已支付（完整结果） | `96b4a534-2a2d-4871-84d1-cb1c390d9565` |
| 已完成但未支付（预览） | `3c5da504-e8f8-4124-aa83-72249da4b725` |

这些 session 均为走查时生成的虚构演示数据。若部署指向其他数据库，用逗号分隔的 `DEMO_SESSION_IDS` 环境变量覆盖内置名单；不设置时使用上表默认名单。

## 完整 `/pay` 重放

以下命令使用同一个 cookie jar：先建 session，再依次保存三步（版本号从 0 递增到 3），完成测评、读取免费结果、调用 `/api/pay`、再读取完整结果。`BASE` 默认指向线上生产别名；本地重放时改为 `http://127.0.0.1:3000`。每次运行都会新建 session，不会影响其他 session。

```bash
BASE=https://health-assessment-funnel-demo.vercel.app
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

说明：

- 支付前的结果响应为 `member: false`，只有 BMI、分类、建议摄入量和两个 BMI 端点；支付后为 `member: true`，包含 `targetDate`、完整 `trajectory` 和输入快照。
- `/api/pay` 不接受客户端传入会员状态或支付结果字段；重复调用保持幂等。
- 页面结账使用显式订单接口（`offers → orders → simulate-payment`），内部复用同一套订阅和权益状态；`/api/pay` 作为题目要求的兼容入口保留，也经过订单、支付事件和权益路径。
- 托管 PostgreSQL 为远程数据库，`/api/pay` 等包含多次写入的接口可能需要几秒；服务端已将交互式事务预算调至 30 秒，路由 `maxDuration` 设为 60 秒。
- 不要把 `.cookies.txt` 提交到 Git 或发送给他人。

## 数据模型

```mermaid
erDiagram
  USER ||--o{ ASSESSMENT_SESSION : owns
  ASSESSMENT_SESSION ||--|| SESSION_TOKEN : authenticates
  ASSESSMENT_SESSION ||--o{ ASSESSMENT_ANSWER : saves
  ASSESSMENT_SESSION ||--o| ASSESSMENT_RESULT : calculates
  ASSESSMENT_SESSION ||--|| SUBSCRIPTION : gates
  ASSESSMENT_SESSION ||--o{ HEALTH_CONSENT : records
  ASSESSMENT_SESSION ||--o| QUESTIONNAIRE_CONTACT : contacts
  PLAN_CATALOG ||--o{ OFFER_EXPOSURE : defines
  ASSESSMENT_SESSION ||--o{ OFFER_EXPOSURE : sees
  OFFER_EXPOSURE ||--o{ ORDER : snapshots
  ASSESSMENT_SESSION ||--o{ ORDER : places
  ORDER ||--o{ PAYMENT_EVENT : receives
  ORDER ||--o{ ENTITLEMENT : grants
```

核心设计：

- `users` 只保存匿名 ID，一个 session 目前对应一个匿名 user；保留一对多关系以便后续支持同一 user 多次测评。
- `assessment_answers` 以 `(session_id, step_key)` 为复合主键，保存 `profile` / `body` / `activity` 的 JSONB 增量答案；session 的 `version` 做乐观并发控制，`Serializable` 事务防止并发覆盖。
- `assessment_results` 按 `session_id` 唯一，保存当前/目标 BMI、分类、建议摄入量、可空目标日期、轨迹快照、输入快照和算法版本。
- `subscriptions` 按 `session_id` 唯一，是结果权限的唯一开关；`orders`、`payment_events`、`entitlements` 把模拟订单、幂等支付事件和付款后内容权益分开建模。
- `plan_catalog` 的演示价格会复制为 `offer_exposures` 的展示快照，再复制为订单的 `plan_snapshot` / `pricing_snapshot`，历史订单不依赖目录后续变化。
- 所有金额使用最小货币单位（分）的整数；JSON 答案的字段级校验在 API 层完成，数据库层负责唯一性、外键、检查约束和级联。
- 字段级 ER 图、约束、索引和枚举见 [`docs/database-schema.md`](docs/database-schema.md)；DDL 在 `prisma/migrations/`。

## 算法假设

- 仅接收成人测评：年龄 18–100 岁（整数）、身高 120–230 cm、体重和目标体重 30–300 kg；身高和体重最多保留 1 位小数。服务端拒绝非有限数字、额外字段和无效枚举。
- 目标体重需在当前体重的 70%–130% 范围内；减重/增重目标方向必须与目标一致；维持目标与当前体重的差值不超过 3%。这些是本原型的输入边界，不是医学标准。
- BMI = 体重(kg) / 身高(m)²；当前和目标 BMI 均保留 1 位小数，并按性别使用演示展示分类（偏瘦 / 正常 / 偏重）。这是产品展示假设，不是医学诊断标准。
- 热量是透明的演示估算：静息估值 `10×体重 + 6.25×身高 - 5×年龄 - 78`，其中 `-78` 是 Mifflin–St Jeor 两个常见性别系数 `+5` 与 `-161` 的中点，不按性别答案切换系数。再乘活动系数（1.2 / 1.375 / 1.55 / 1.725），按减重、维持或增重分别调整 -300 / 0 / +300 千卡，最后限制在 1200–4500。该估算未经过临床验证。
- 预测速度按每周当前体重的 0.5% 估算，并限制在 0.25–0.75 kg/周；目标日期是该假设下的推算，不是保证。维持目标没有目标日期。
- 估算仅用于演示产品流程，不是营养处方或医疗建议。真实产品应由合格专业人员审定算法与边界后再开放使用。

## 自动化测试与 CI

```powershell
npm test          # 27 个单元/HTTP/Prisma 集成测试
npm run test:e2e  # Playwright Chromium 浏览器端到端测试
npm run typecheck # TypeScript 静态检查
```

`npm test` 使用 Node 内置 test runner。当前 27 个测试涵盖：

- 算法单元测试：BMI、摄入估值、目标日期、热量上下限、年龄区间、目标体重 70%/130% 与维持 ±3% 边界、缺失/非有限/非数字/越界/额外字段；
- 保存与恢复集成测试：分步 upsert、中断后恢复、乱序、重复提交、版本冲突、双并发更新、cookie 隔离；
- 数据校验 HTTP 边界：字符串数值、null、非整数年龄、空步骤、超范围身高/体重/目标体重、两位小数、`1e999`（解析为 Infinity）、会员字段注入；
- 鉴权投影：非会员响应不含 `trajectory`、`targetDate`、`inputs`，也不含 `week`/`date`；会员返回完整结果；
- `/api/pay` 幂等支付，以及 UI 订单支付路径（orders + simulate-payment）后结果由 preview 变为 full；
- 演示只读入口：付费前后投影、未支付时 `view=full` 返回 402、非名单 ID 返回 404；
- PostgreSQL migration 的表、索引、CHECK 约束。

API 集成测试通过 [`tests/http-harness.ts`](tests/http-harness.ts) 的薄适配层直接调用生产 `handleApiRequest`，不复制路由实现。GitHub Actions 启动 PostgreSQL 16、执行 `prisma migrate deploy` 后运行测试、类型检查和构建，再用 Chromium 对 `next start` 跑 Playwright。`npm run test:e2e` 覆盖：填写 9 个问题 → 中途刷新后端恢复进度 → 免费预览 → 邮箱/方案/确认支付 → 完整结果 → 再刷新仍为完整结果。本地跑 E2E 前需要执行一次 `npx playwright install chromium`（若本机已有 Chrome/Edge，可设 `E2E_CHANNEL=chrome` 或 `E2E_CHANNEL=msedge` 直接复用）。

### 覆盖取舍与暂未覆盖

优先覆盖算法边界、服务端权限投影、版本并发和支付前后的状态迁移，因为这些位置一旦出错，会导致错误健康结论、付费内容泄漏或数据被陈旧写入覆盖。以下暂未覆盖，原因是本轮聚焦后端核心链路与单浏览器主流程：

- 真实支付服务商的异步 webhook、验签、退款/拒付：题目只要求模拟支付；当前 `payment_events` 仅记录 mock 事件。
- 真实邮件发送、通知队列与退信处理：目前只保存通知状态（`pending` / `suppressed`），不实际投递。
- 多浏览器/多标签页人工并发与断网重试：服务端已用版本号 + `Serializable` 事务覆盖并发写入；未做浏览器级混沌测试，也未引入 `Idempotency-Key`。
- 压力测试与性能基准：原型的演示数据量很小，优先保证正确性。
- 浏览器兼容性矩阵：CI 目前只跑 Chromium。
- 算法医学/营养学审核：性别中性公式、BMI 分类阈值、热量上下限与减重速度均为演示假设，不是临床标准。

当前 CI 状态见页首徽章与 [Actions 记录](https://github.com/moismin/health-assessment-funnel-demo/actions/workflows/test.yml)。

## 安全与隐私

- 仓库、README、CI 和交付物不包含数据库真实连接串、密码、session token、cookie 或云端私钥。需要本机私有配置的文件（`.env`、`.env.*`、`.env.migration.local`、`data/pglite/`、`data/migration-private/`、`.cookies.txt`、`.npm-cache/`、`node_modules/`、`.next/`）均在 `.gitignore` 中；`.env.example` 只有占位符。CI 中的 `postgres/postgres` 只用于本地临时测试服务。
- session token 由服务端随机生成，浏览器只保存 HttpOnly + SameSite=Lax cookie（生产 HTTPS 下带 Secure）；数据库只保存 SHA-256 哈希，token 1 天过期，支持轮换与撤销。
- 结果权限在服务端裁剪响应，前端无法通过改本地状态拿到被保护字段；非会员预览不返回周数、日期、轨迹或输入快照。
- 演示只读入口只接受显式名单中的虚构 session，没有写操作、不返回 token；名单可通过 `DEMO_SESSION_IDS` 覆盖。请勿把真实用户 session 加入该名单。
- 演示 session、邮箱（如 `demo@example.com`、`e2e@example.com`）和走查数据均为虚构。真实接入前需要补充真实的支付验签、隐私合规、数据保留和访问审计。
- 本项目是演示原型：模拟支付不会调用支付宝/微信、不会发生真实扣款；健康评估结果不是医疗建议。

## 部署与数据库运维

Vercel 的 Production / Preview 环境需要配置：

```text
DATABASE_URL=postgres://...pooled.../postgres?sslmode=require
DIRECT_URL=postgres://...direct.../postgres?sslmode=require
```

`DATABASE_URL` 用于应用运行时连接，`DIRECT_URL` 供 `prisma migrate deploy` 使用。当前部署使用托管 Prisma Postgres，已应用三次 PostgreSQL migration，`public` schema 共 14 张表（13 张业务表 + `_prisma_migrations`）；`plan_catalog` 预置 7/28/84 天方案。应用不会读取本地 `data/pglite/`。

本机如需做云端只读核验，可运行（需要本机私有 `.env.migration.local`，该文件不随仓库或交付物分发）：

```powershell
npm run db:check-cloud
```

更完整的迁移、备份与本机恢复说明见 [`docs/prisma-postgres-migration.md`](docs/prisma-postgres-migration.md)。该文档不包含连接串或原始 token。

## 参考竞品：BetterMe Quiz Funnel

完整产品调研与走查记录见 [`docs/funnel-observations.md`](docs/funnel-observations.md)；逐页原始记录保留在 [`docs/betterme-walkthrough.md`](docs/betterme-walkthrough.md)；落地说明见 [`docs/funnel-implementation.md`](docs/funnel-implementation.md)。文档把真实浏览器走查、用户补充的 BMI/offer/付款边界观察，以及本地 HTML、`__NEXT_DATA__`、bundle 中的页面配置、答案结构、接口线索和推荐数据库设计放在同一条数据流里。虚构问卷数据仅用于走查；具体 BMI 和价格未写入记录；支付未确认；61%/71% 促销标为动态走查观察。

## AI 协作复盘

### 如何使用 AI

- **数据建模与接口契约**：AI 协助把题目拆成 session / 答案 / 结果 / 订阅数据关系，生成 Prisma 模型、迁移草稿、错误结构和测试用例，再由本地实际运行结果修正。
- **算法与测试数据**：AI 起草了 BMI、摄入估值、目标日期和轨迹的纯函数及边界表（年龄、身高、体重、目标体重、活动频率、缺失/非法输入）；Mock 数据使用虚构问卷答案，不采集真实健康数据。
- **复杂逻辑**：版本号乐观锁、答案 upsert、服务端 preview/full 投影、订单/支付事件/权益分离、token 轮换/撤销均由 AI 先给方案，再通过 PGlite、CI PostgreSQL 16 和云端 Postgres 实际验证调整。
- **工程化验证**：AI 协助把测试 harness 从“复制路由”改为调用生产 `handleApiRequest`，并补充 HTTP 边界、演示入口和 Playwright 全流程测试。

### 被否决的 AI 方案或测试

- **前端隐藏即可满足鉴权（否决）**：早期方案倾向于让前端根据会员状态隐藏曲线/日期，但响应 JSON 里仍带着被保护字段。最终改为服务端两套投影，并加测试直接断言非会员 JSON 中不存在 `trajectory`、`targetDate`、`inputs`。
- **预览响应复用周数（否决）**：某版预览响应直接复用 `trajectory.at(-1).week` 作为预览曲线端点。评审时发现非会员可以用“当前日期 + 周数”反推出被隐藏的目标日期；该方案被否决，预览改为只返回起止 BMI，并增加“响应中不得出现 `week`/`date`”的回归测试。
- **复制一份路由做测试（否决）**：早前测试 harness 复制了整套路由和响应逻辑，导致测试通过但生产 handler 可能已经漂移。现已改为薄适配层直接调用生产 `handleApiRequest`。
- **把 `data/pglite` 目录直接上传到云数据库（否决）**：PGlite 是本地文件型数据目录，不是可挂载到 Vercel 的数据库。最终使用托管 PostgreSQL、Prisma migration 和只读演示入口；本地和 CI 仍使用 PGlite/PostgreSQL 16 做测试。
- **只查“字段不存在”而不查推导泄漏（否决）**：最初的鉴权测试只断言 `targetDate` 不存在，无法发现周数泄漏；后续补充了递归/字符串断言和演示入口的付费前后对比测试。

## 实施记录与文档索引

- [`docs/database-schema.md`](docs/database-schema.md)：14 张表的字段级 ER 图、主键/外键/唯一约束/索引说明。
- [`docs/funnel-implementation.md`](docs/funnel-implementation.md)：问卷字段、结果投影、支付链路和未完成边界。
- [`docs/funnel-observations.md`](docs/funnel-observations.md)、[`docs/betterme-walkthrough.md`](docs/betterme-walkthrough.md)：BetterMe 竞品调研与走查证据。
- [`docs/implementation-plan.md`](docs/implementation-plan.md)：两天实施顺序与当前状态。
- [`docs/implementation-update-2026-12-21.md`](docs/implementation-update-2026-12-21.md)：SQLite → Prisma/PostgreSQL、Next.js 迁移和算法复核记录。
- [`docs/prisma-postgres-migration.md`](docs/prisma-postgres-migration.md)：云端数据库迁移、核验和凭据保护记录。

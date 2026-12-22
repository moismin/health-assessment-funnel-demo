# 本轮补充实施记录

## 本轮结论

| 项目 | 结果 |
| --- | --- |
| Prisma + PostgreSQL 数据层 | 本地切换到 Prisma Client；截图中的 Prisma Postgres Development 数据库已应用 schema migration，现存 PGlite 数据已导入并通过内容核验 |
| BetterMe 走查 | 记录了首屏年龄选项和政策链接；后续流程因浏览器安全检查拒绝触发条款同意页面动作而未完成 |
| 测试与边界 | 增至 19 项；PGlite + Prisma HTTP 集成测试和 `tsc --noEmit` 通过 |
| 算法复核 | 公式和参数写明，输入/目标边界及浮点误差处理已补测试 |
| Schema 图 | 新增字段级 Mermaid 图，并对照 Prisma schema 和执行过的 migration SQL |

## 2026-12-22 Prisma Postgres 云端迁移完成

- 用户在忽略提交的 `.env.migration.local` 配置了截图所示 Development 数据库的 direct 和 pooled URL。只读预检确认目标是 PostgreSQL 17.2、database `postgres`，初始为空，没有业务表。
- 通过 `npm run db:migrate:cloud` 将项目初始 migration 应用到目标库，确认创建六张应用表，并记录同名 migration 的 SHA-256 checksum 与完成状态。后续只读检查已确认 migration history 的 checksum 与仓库 migration SQL 一致。
- `npm run db:import-local:cloud` 在单个 PostgreSQL transaction 中导入所有本地数据。执行前在 `data/migration-private/` 留存了压缩源库备份；目标空库 guard 已启用，避免覆盖已有云数据。
- 本地 PGlite 与云库核验结果一致：3 users、3 assessment sessions、3 tokens、9 answers、3 results、3 subscriptions。除行数外还比较了所有 user/session/answer/result/subscription 字段内容和主要 IDs。session token 为安全起见重新签发；核对了 recovery 文件 token 与云库 SHA-256 hash 对应。
- `npm run db:verify-local-import:cloud` 可重复进行只读行数、主键、内容和 token hash 对照；`npm run db:check-cloud` 可检查连接、schema 与 migration checksum。两个复核命令均已成功。
- 本机代理使用 fake-IP 做 TLS 出站路由，Prisma 原生查询引擎在开发机无法正确通过该路由访问 Prisma Postgres。云端一次性管理/导入脚本因此使用 `@prisma/adapter-pg`/`pg` direct TCP driver；部署应用仍使用项目现有 Prisma Client 数据层。GitHub Actions 的标准 PostgreSQL 服务继续运行 Prisma migration、19 项测试、类型检查和 Next build。

安全文件当前位于 Git 忽略的 `data/migration-private/`：压缩源数据库备份、含 session recovery bearer tokens 的恢复映射、无凭据的迁移报告。recovery file 不提交、不发给别人；选择要复用的 session 时在本机按 session ID 找 token，并只在本地 terminal/browser test 中使用。

## Next.js App Router 与 Prisma Postgres 部署适配（本轮新增）

- 新增 `app/page.tsx`、`app/layout.tsx` 和 `app/globals.css`，前端从静态 HTML/`public/app.js` 迁移到 Next.js App Router + React client component；测评状态仍由 HttpOnly cookie 关联的 session 恢复。
- 新增 `app/api/[[...path]]/route.ts` 和 `src/api-handler.ts`。原有 API 路径保持不变，Route Handler 使用 Web `Request`/`Response` API，运行时显式为 Node.js。
- `package.json` 增加 `next`、`react`、`react-dom`、`build` 和 `vercel-build`；`npm run build` 成功输出 `/` 静态页面及动态 `/api/[[...path]]` Route Handler。
- Next.js Route Handler 中只从 `DATABASE_URL` 初始化 Prisma Store；没有配置数据库时返回 503，而不是在 Vercel 上启动本地 PGlite。PGlite 只由本地 `npm run dev` 辅助脚本启动。
- Prisma schema 增加 `directUrl = env("DIRECT_URL")`：Vercel 的 `DATABASE_URL` 应使用 pooled runtime URL，`DIRECT_URL` 用于 migration。真实 Prisma Postgres 数据库的连接串仍需用户在 Prisma Console 创建后填入 Vercel。

### Prisma Postgres 能否托管本地数据库

可以，但不是把 `data/pglite` 文件夹直接上传。PGlite 是本地 PostgreSQL-compatible 数据目录，不是可直接挂载到 Prisma Postgres 的云数据库文件。正确方式是：

1. 在 Prisma Console 创建一个空 Prisma Postgres 数据库，取得 direct 和 pooled connection strings。
2. 如果源是标准 PostgreSQL，使用 PostgreSQL 17 `pg_dump`/`pg_restore` 导入，并对源/目标表数量和行数做核对；生产切换要先停止写入。Prisma 官方导入流程要求目标为空，并强调这是快照迁移。
3. 本项目当前的 PGlite 演示数据没有非空生产价值；更简单、安全的方案是在空 Prisma Postgres 上运行 `npm run db:migrate`，再让应用从零创建 session。若必须迁移 PGlite 数据，需先用兼容 PostgreSQL 客户端导出成标准 PostgreSQL dump，再按上述流程验证，不能直接把 PGlite 目录提交到 Git 或 Vercel。
4. 在 Vercel 设置 `DATABASE_URL`（pooled）和 `DIRECT_URL`（direct），使用 `vercel-build` 执行 Prisma migration 和 Next build。

## 1. SQLite → Prisma / PostgreSQL

### 实施顺序

1. 先检查本机的数据库工具：没有 `psql`、`postgres` 或 `pg_ctl`；Docker CLI 存在，但 Docker Desktop daemon 未启动，无法运行本机 PostgreSQL 容器。
2. 默认 npm registry 的 Prisma 元数据请求多次停滞。改用 `https://registry.npmmirror.com` 后可下载包；Prisma engines postinstall 又因受限的子进程执行没有完成，因此用 Prisma engines mirror 直接运行官方 postinstall JS 脚本，成功下载 Windows schema/query engines。
3. 建立 `prisma/schema.prisma`；由 `prisma migrate diff --from-empty --to-schema-datamodel ... --script` 生成初始 migration SQL，再追加 Prisma DSL 尚不能声明的 `version >= 0` 检查约束。运行 `prisma validate`、`prisma generate`，确认 schema 有效并生成 Prisma Client。
4. 用 PGlite（本地 PostgreSQL-compatible runtime）装载迁移 SQL，再将 Store 改为 Prisma Client 数据访问；API 在配置 `DATABASE_URL` 时连接标准 PostgreSQL，否则开发模式启动持久化 PGlite 和 PostgreSQL wire server。
5. 运行覆盖 session 创建、答案 upsert、恢复、并发写入、计算、订阅变更和结果读取的 API 测试，确保测试请求真实经过 Prisma Client，而非绕过 Store 直接测试 SQL。

### 验证结果和边界

- Prisma CLI `validate` 成功；Prisma Client v6.19.3 成功生成。
- migration SQL 由 Prisma `migrate diff` 生成后增加自定义版本 check。`npm run db:migrate` 已在全新临时 PGlite PostgreSQL-wire server 上成功部署，Prisma Client 随后能读取 migration history。
- `prisma/migrations/20261221120000_init/migration.sql` 也在集成测试 PGlite 中执行；测试确认 6 张表、关键索引、唯一性和 `version >= 0` 检查约束。
- 19 项测试成功；其中 11 项 HTTP/Prisma 集成测试连接 PGlite PostgreSQL-wire server。
- `npm run typecheck` 成功。
- 另用本地浏览器人工走查本项目页面：填写三步、生成免费结果、打开并确认模拟支付、查看完整预测曲线，再刷新页面验证会员结果恢复。此为人工浏览器验证，尚未整理成 Playwright 自动化测试。
- Prisma migration engine 已通过 PGlite 运行；没有在托管 PostgreSQL 上执行。可以确认本地 Prisma/PostgreSQL 兼容数据层已替换 SQLite，但不能声称托管 PostgreSQL 已上线验证。
- 原型目录中的旧 `data/assessment.sqlite` 只读盘点结果：users、sessions、answers、results、subscriptions 均为 0 行。它不是新运行时使用的文件，也没有实际数据需要迁入；针对非空生产 SQLite 的行级数据搬迁不在本轮范围内。

## 2. BetterMe funnel 走查

打开题目提供的入口，观察到：

- 首屏标题为 Home Pilates Workout Studio；
- 年龄选择为 18–29、30–39、40–49、50+；
- 继续前页面提示选择年龄并继续即同意服务条款；
- 页脚显示服务条款、隐私政策、消费者健康数据隐私、订阅管理和退款政策等链接。

用户同意用虚构 18–29 年龄段继续，但浏览器安全工具无法确认实际点击元素对应已授权的年龄选项，并拒绝该点击；依规则没有改用坐标或其他方式绕过。后续问卷、结果页和付费墙因此没有观察。具体记录在 `docs/betterme-walkthrough.md`；页面之外的流程没有猜写。

## 3. 测试覆盖

目前 19 项自动测试包括：

- 算法正常结果、预测日期、活动系数、性别中性行为和热量上下限；
- 缺失/非法/越界输入、数值精度、70%/130% 目标边界、维持 3% 边界和目标方向冲突；
- session 创建、步骤保存/恢复、乱序提交、旧版本冲突、并发更新及 cookie session 隔离；
- Content-Type、无效 JSON、请求体大小、版本前置条件和缺步骤完成；
- 免费结果不包含受保护字段，支付后返回完整结果，重复支付幂等；
- migration 后表、索引和数据库版本 check constraint 存在。

测试命令为 `npm test`；静态类型检查为 `npm run typecheck`。目前仍无 Playwright 浏览器端到端脚本；API 的权限闭环有集成测试覆盖。人工浏览器另已验证本地 UI 填写三步、查看免费结果、完成模拟支付、查看完整结果并刷新恢复。

## 4. 算法与边界复核

算法版本更新为 `demo-1.1`。静息估算使用性别中性中点公式：`10×体重(kg) + 6.25×身高(cm) - 5×年龄 - 78`；`-78` 是 Mifflin–St Jeor 两个常见性别常数 `+5` 与 `-161` 的中点。gender 会保存在输入快照中，但不决定公式系数，避免对“其他/不愿透露”答案作静默映射。

边界固定为年龄 18–100 岁整数、身高 120–230 cm、体重/目标 30–300 kg，身高和体重最多 1 位小数。目标相对当前体重限制在 70%–130%；减重和增重方向必须匹配；维持目标差值不超过 3%。加入浮点容差，避免边界值因二进制小数精度被误拒。热量估值截断到 1200–4500 千卡，目标速度按每周体重 0.5% 并限制在 0.25–0.75 kg/周。

以上只是软件测评演示假设，并未经过医学或营养专业验证，不是医疗建议或个体化处方。相应输入边界、上下限与目标冲突均增加测试。

## 5. Schema 图

`docs/database-schema.md` 现在包含 6 张表的字段级 Mermaid ER 图、主键/外键、复合键、唯一约束、索引和 JSONB/时间类型说明；可对照 `prisma/schema.prisma` 和初始 migration。测试在 PGlite 实例中确认对应表和关键索引已创建。

图的边界：PGlite 上执行迁移已验证，托管 PostgreSQL 仍需单独执行迁移并核对。

## 复现命令

```powershell
npm ci
npm run db:generate
npm run typecheck
npm test
```

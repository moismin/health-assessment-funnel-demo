# 本轮补充实施记录

## 本轮结论

| 项目 | 结果 |
| --- | --- |
| Prisma + PostgreSQL 数据层 | 本地切换到 Prisma Client；截图中的 Prisma Postgres Development 数据库已应用 schema migration，现存 PGlite 数据已导入并通过内容核验 |
| BetterMe 走查 | 实际走查首屏和部分问卷；从保存材料核对 49 个问卷页面、答案恢复和服务端接口，并补记用户观察到的 BMI 曲线、邮箱、offer 和动态折扣；未执行支付 |
| 测试与边界 | 增至 21 项；PGlite + Prisma HTTP 集成测试和 `tsc --noEmit` 通过 |
| 算法复核 | 公式和参数写明，输入/目标边界及浮点误差处理已补测试 |
| Schema 图 | 新增字段级 Mermaid 图，并对照 Prisma schema 和执行过的 migration SQL |

## 竞品数据流增强（当前版本）

- profile 现在收集性别、年龄区间、目标、当前体型和目标体型；body 收集精确年龄、身高、当前体重和目标体重；activity 收集运动频率。体型用于画像，年龄区间与年龄保存在答案中，但不改变后续题目分支。
- 服务端计算当前 BMI、目标 BMI、展示分类以及每个轨迹点的 BMI。分类是面试演示的产品假设，不是医学诊断阈值；gender 仅影响示意分类和前端可选的图片分支。
- 结果页的免费 preview 返回当前/目标 BMI、分类和两个曲线端点；会员 full 返回完整按周体重/BMI 轨迹。
- 增加了 contact、offer、order、payment event、entitlement API。邮箱/同意记录预留了通知状态；offer 和订单使用 CNY 演示价格；支付宝/微信是模拟渠道，不调用真实支付平台。
- 模拟支付只写入幂等 `payment_events`、激活订单/订阅并授予概念权益，不发送邮件。正式产品仍需真实支付验签、回调和通知队列。

## 2026-12-22 Prisma Postgres 云端迁移完成

- 用户在忽略提交的 `.env.migration.local` 配置了截图所示 Development 数据库的 direct 和 pooled URL。只读预检确认目标是 PostgreSQL 17.2、database `postgres`，初始为空，没有业务表。
- 通过 `npm run db:migrate:cloud` 将项目初始 migration 应用到目标库，再应用 `20261222010000_funnel_checkout_foundation` 扩展 migration；确认初始六张核心表和后续七张漏斗表均已创建，并记录三次 migration 的 SHA-256 checksum 与完成状态。后续只读检查已确认 migration history 的 checksum 与仓库 migration SQL 一致。扩展表使用了本轮演示所需的空结构，未把新增本地测试 session 再次导入云库。
- `npm run db:import-local:cloud` 在单个 PostgreSQL transaction 中导入所有本地数据。执行前在 `data/migration-private/` 留存了压缩源库备份；目标空库 guard 已启用，避免覆盖已有云数据。
- 本地 PGlite 与云库核验结果一致：3 users、3 assessment sessions、3 tokens、9 answers、3 results、3 subscriptions。除行数外还比较了所有 user/session/answer/result/subscription 字段内容和主要 IDs。session token 为安全起见重新签发；核对了 recovery 文件 token 与云库 SHA-256 hash 对应。
- `npm run db:verify-local-import:cloud` 可重复进行只读行数、主键、内容和 token hash 对照；`npm run db:check-cloud` 可检查连接、schema 与 migration checksum。两个复核命令均已成功。
- 本机代理使用 fake-IP 做 TLS 出站路由，Prisma 原生查询引擎在开发机无法正确通过该路由访问 Prisma Postgres。云端一次性管理/导入脚本因此使用 `@prisma/adapter-pg`/`pg` direct TCP driver；部署应用仍使用项目现有 Prisma Client 数据层。GitHub Actions 的标准 PostgreSQL 服务继续运行 Prisma migration、21 项测试、类型检查和 Next build。

安全文件当前位于 Git 忽略的 `data/migration-private/`：压缩源数据库备份、含 session recovery bearer tokens 的恢复映射、无凭据的迁移报告。recovery file 不提交、不发给别人；选择要复用的 session 时在本机按 session ID 找 token，并只在本地 terminal/browser test 中使用。

## Next.js App Router 与 Prisma Postgres 部署适配（本轮新增）

- 新增 `app/page.tsx`、`app/layout.tsx` 和 `app/globals.css`，前端从静态 HTML/`public/app.js` 迁移到 Next.js App Router + React client component；测评状态仍由 HttpOnly cookie 关联的 session 恢复。
- 新增 `app/api/[[...path]]/route.ts` 和 `src/api-handler.ts`。原有 API 路径保持不变，Route Handler 使用 Web `Request`/`Response` API，运行时显式为 Node.js。
- `package.json` 增加 `next`、`react`、`react-dom`、`build` 和 `vercel-build`；`npm run build` 成功输出 `/` 静态页面及动态 `/api/[[...path]]` Route Handler。
- Next.js Route Handler 中只从 `DATABASE_URL` 初始化 Prisma Store；没有配置数据库时返回 503，而不是在 Vercel 上启动本地 PGlite。PGlite 只由本地 `npm run dev` 辅助脚本启动。
- Prisma schema 增加 `directUrl = env("DIRECT_URL")`：Vercel 的 `DATABASE_URL` 应使用 pooled runtime URL，`DIRECT_URL` 用于 migration。真实 Prisma Postgres 数据库的连接串仍需用户在 Prisma Console 创建后填入 Vercel。

### BetterMe 本地页面的层次核对补充

- 本地保存的 HTML、`__NEXT_DATA__` 和 bundle 显示 BetterMe 将 questionnaire、answers、health-consents、email、country/tax、checkout、order/payment intent 和 order status 分成多个服务端阶段；页面上看似连续的 funnel，后端并不是一次提交。
- 本项目的 `app/assessment-wizard.tsx`、`app/api/[[...path]]/route.ts` 和 `src/store.ts` 是有意压缩后的三步闭环：没有独立问卷定义/CMS 层、邮箱/税率阶段和真实 provider 支付回调；health consent、contact、offer、order、payment event 和 entitlement 已有最小可验证占位实现。
- 用户补充的实际走查确认了 BMI/计划曲线、邮箱、前后效果图及动态 offer 页面；没有完成付款。文档将页面观察、保存材料能证明的接口线索和未核实的支付细节分开标注。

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
- `prisma/migrations/20261221120000_init/migration.sql` 与 `20261222010000_funnel_checkout_foundation/migration.sql` 都在集成测试 PGlite 中执行；测试确认核心表、漏斗扩展表、关键索引、唯一性和 `version >= 0` 检查约束。
- 21 项测试成功；其中 HTTP/Prisma 集成测试连接 PGlite PostgreSQL-wire server，并覆盖邮箱、offer、订单、模拟支付事件和权益。
- `npm run typecheck` 成功。
- 另用本地浏览器人工走查本项目页面：填写三步、生成免费结果、打开并确认模拟支付、查看完整预测曲线，再刷新页面验证会员结果恢复。此为人工浏览器验证，尚未整理成 Playwright 自动化测试。
- Prisma migration 已在 Prisma Postgres Development 目标库执行并核对 checksum；本地/CI 还用 PGlite 与 PostgreSQL 16 做重复验证。可以确认云库 schema 与演示数据导入已核验，Vercel 公网应用也已由用户完成部署；本轮未重新执行线上 smoke test。
- 原型目录中的旧 `data/assessment.sqlite` 只读盘点结果：users、sessions、answers、results、subscriptions 均为 0 行。它不是新运行时使用的文件，也没有实际数据需要迁入；针对非空生产 SQLite 的行级数据搬迁不在本轮范围内。

## 2. BetterMe funnel 走查

实际打开题目提供的入口，确认首屏标题、四个年龄段、条款提示和页脚政策入口。用户明确授权选取 30–39 岁继续；页面随即生成问卷 `order`，进入年龄相关的首屏说明和 My Profile 问题。随后按用户授权只用虚构测试答案完成问卷步骤，没有使用用户真实健康数据。进入身高页后页面另显示健康 onboarding 数据处理同意框，用户授权继续。流程走查在 offer / checkout 边界停止，没有提交支付或确认订单。

随后对仓库中保存的首屏 HTML、`__NEXT_DATA__`、`/onboarding` HTML 和 bundle 做结构核对，补充记录 49 个问卷页面（Profile、Activity、Lifestyle & Habits、Nutrition、Almost There）、`quiz_progress` 刷新恢复对象及 `/api/v3/questionnaires` 相关接口。用户补充的后续走查观察为：填写身高/体重/目标体重/年龄后展示 BMI 与计划 BMI 曲线，填写邮箱后再次展示曲线、前后效果图，再进入含 61% 限时折扣、1/4/12 周 plan 价格/折扣说明的 offer；用户观察离开付款页后出现 71% 折扣并重置倒计时。具体数字价格、币种、试用条件和 payment response 未记录，且未实际确认支付。完整说明见 `docs/funnel-observations.md`；逐页记录见 `docs/betterme-walkthrough.md`。

## 3. 测试覆盖

目前 21 项自动测试包括：

- 算法正常结果、预测日期、活动系数、当前/目标 BMI、分类、性别展示假设和热量上下限；
- 缺失/非法/越界输入、数值精度、70%/130% 目标边界、维持 3% 边界和目标方向冲突；
- session 创建、步骤保存/恢复、乱序提交、旧版本冲突、并发更新及 cookie session 隔离；
- Content-Type、无效 JSON、请求体大小、版本前置条件和缺步骤完成；
- 免费结果不包含受保护字段，支付后返回完整结果，重复支付幂等；
- migration 后表、索引和数据库版本 check constraint 存在。

测试命令为 `npm test`；静态类型检查为 `npm run typecheck`。截至 2026-12-21 当时仍无 Playwright 浏览器端到端脚本；后续已补充 `npm run test:e2e` 覆盖完整浏览器漏斗（见 README 自动化测试）。API 的权限闭环有集成测试覆盖。人工浏览器另已验证本地 UI 填写三步、查看免费结果、完成模拟支付、查看完整结果并刷新恢复。

## 4. 算法与边界复核

算法版本更新为 `demo-1.2`。静息估算使用性别中性中点公式；结果新增当前/目标 BMI、演示分类和每周轨迹点 BMI。gender 会保存在输入快照中，并用于展示分类/图片分支，但不决定热量公式系数。

边界固定为年龄 18–100 岁整数、身高 120–230 cm、体重/目标 30–300 kg，身高和体重最多 1 位小数。目标相对当前体重限制在 70%–130%；减重和增重方向必须匹配；维持目标差值不超过 3%。加入浮点容差，避免边界值因二进制小数精度被误拒。热量估值截断到 1200–4500 千卡，目标速度按每周体重 0.5% 并限制在 0.25–0.75 kg/周。

以上只是软件测评演示假设，并未经过医学或营养专业验证，不是医疗建议或个体化处方。相应输入边界、上下限与目标冲突均增加测试。

## 5. Schema 图

`docs/database-schema.md` 现在包含 14 张表的字段级 Mermaid ER 图、主键/外键、复合键、唯一约束、索引和 JSONB/时间类型说明；可对照 `prisma/schema.prisma` 和三次 migration。测试在 PGlite 实例中确认对应表和关键索引已创建。

图的边界：PGlite、CI PostgreSQL 16 与 Prisma Postgres Development 均已执行/核对 migration；仍未做 Vercel 公网 smoke test。

## 复现命令

```powershell
npm ci
npm run db:generate
npm run typecheck
npm test
```

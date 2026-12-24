# 两天实施思路与交付顺序

## 时间约束

题目标题、交付说明要求 2 天，文末推荐节奏却写成第 1 天、第 2 天、第 3 天。本方案按 **2 天 / 一个紧凑冲刺** 倒排：先保证数据持久化与权限闭环，再完成关键测试、文档和演示部署。若时间不足，优先保留后端流程和测试，缩减 UI 装饰。

## 第 1 天：把数据流和保存恢复跑通

### 顺序

1. **走读测评 funnel，列清步骤与数据边界**：记录竞品的年龄入口、分组问卷、BMI/计划曲线、邮箱、offer 和付款边界；标出匿名用户标识、哪些信息需要跨刷新保存，以及免费和付费结果的差别。BetterMe 的本地 bundle 还显示 questionnaire、health consent、email、tax/checkout、order/status 是分开的后端阶段。
2. **先定 API 合约和数据关系**：确定 session cookie、三类步骤 payload、错误格式、版本号规则，再建立 User、AssessmentSession、Answer、Result、Subscription 的关系；明确答案按步骤 upsert、结果按 session 唯一。为贴近竞品数据流，再补充 health consent、contact、offer snapshot、order/payment event 和 entitlement 的最小模型；配置驱动 questionnaire definition/CMS 仍留给后续。
3. **实现 session 和分步持久化**：创建不可预测的匿名 token，只在数据库保存哈希；实现读取进度、增量保存、字段校验和乐观版本检查。先测恢复、乱序、重复写入和并发冲突。
4. **搭出最小可走的前端流程**：三步表单调用后端保存接口；刷新时先恢复 session 和当前进度，不把页面状态当作持久化来源。
5. **收尾前做一轮 API 冒烟测试**：用浏览器或 curl 确认新 session、保存答案、重读答案和非法请求响应一致。

### 当天验收

- 新 session 可创建，cookie 不暴露在 JavaScript 中。
- 三个步骤能分次保存，刷新能恢复；重复保存不会产生重复 answer。
- 版本过期的并发写入返回 `409`，非法字段和越界数值不入库。
- 有可运行的前端骨架与基础集成测试。

## 第 2 天：算法、权限、支付、验证和交付

### 顺序

1. **固定算法输入、公式与边界**：写纯函数，先测试 BMI、摄入估算、目标日期，再将算法版本与输入快照一同保存。把所有产品假设写进 README，避免把估值说成医学结论。
2. **实现结果权限投影**：未订阅响应只含摘要，受保护字段不序列化；会员响应返回完整数据。用测试断言隐藏字段在 JSON 中确实不存在。
3. **实现模拟支付状态变更**：`/api/pay` 只在服务端更新订阅状态，拒绝客户端指定会员状态；重复调用保持幂等。
4. **跑完整流程和边界测试**：覆盖缺步骤、极端/非法数字、目标不匹配、会员前后差异、支付前置条件和重复支付；将命令收敛到 `npm test`。
5. **整理文档、CI 和线上演示**：写 API 文档、Schema 图、curl 重放流程、测试覆盖/未覆盖说明和 AI 协作复盘；接入 GitHub Actions；部署后从头走一遍 funnel，再记录公网链接及已支付 session。

### 当天验收

- 从填写到结果、模拟支付、完整结果的闭环可重放。
- 自动测试能一键运行，会员字段不能通过免费接口读取。
- README 能让他人启动项目并复现支付前后差异。
- 线上演示、公网 URL、测试 session 和 CI 状态真实可访问。

## 本原型当前状态

已完成可运行的本地 funnel、分步保存和进度恢复、当前/目标 BMI、年龄区间/体型画像、preview/full 结果隔离、强制 health consent、用户级匿名身份与订阅/权益、邮箱/地区时区、offer snapshot、CNY 模拟订单、支付宝/微信模拟支付、payment event 和用户级 entitlement、32 个单元/集成测试 + 1 个 Playwright 浏览器 E2E、Prisma schema、四次 PostgreSQL migration、字段级 Schema 图、GitHub Actions 配置、演示数据 seed/cleanup 脚本和按 IP 限流。本地开发和 Prisma 集成测试使用 PGlite PostgreSQL-wire server；标准 PostgreSQL 连接由 `DATABASE_URL` 提供。Prisma Postgres Development 数据库已完成扩展 migration 并通过核验。Vercel 公网部署已完成；真实支付、真实邮件通知和真实支付宝/微信 SDK 仍未配置。迁移背景、验证结果及 BetterMe 走查范围见 [`docs/implementation-update-2026-12-21.md`](implementation-update-2026-12-21.md)。

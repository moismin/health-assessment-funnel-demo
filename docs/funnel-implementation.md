# 竞品数据流补充实施说明

> 这是面试原型对 BetterMe 走查结论的落地说明。本文把已经实现的状态边界和仍然是占位的部分分开记录。演示价格、BMI 分类和热量估算都不是竞品事实或医疗建议。

## 1. 问卷字段与三步流程

当前页面把竞品的长问卷压缩成三步，但保留了本题要求的输入：

| 步骤 | 页面字段 | 保存位置 | 后续作用 |
| --- | --- | --- | --- |
| profile | 性别、年龄区间、目标、当前体型、目标体型 | assessment_answers.data（JSONB） | 性别驱动人物示意图和演示 BMI 分类；年龄区间、体型用于画像，不改变题目路径 |
| body | 精确年龄、身高、当前体重、目标体重 | assessment_answers.data（JSONB） | 服务端计算当前 BMI、目标 BMI、摄入估值和目标日期 |
| activity | 运动频率 | assessment_answers.data（JSONB） | 选择演示活动系数，影响摄入估值 |

每一步通过 PUT /api/sessions/current/steps/:stepKey 保存，答案以 (session_id, step_key) upsert。完成时服务端重新读取三步、校验全部字段，不接受浏览器直接传入 BMI、日期或会员状态。

### BMI 与分类

BMI = 体重(kg) / 身高(m)^2

当前和目标 BMI 都保留 1 位小数。演示分类使用 18.5 作为偏瘦边界，正常区间上界按性别展示假设为女性/其他 25、男性 26；这些阈值只用于本项目的图片和文案分支，不能当作医学诊断标准。性别示意图只影响前端人物插图，其他画像字段不会把用户带到不同的流程分支。

## 2. 结果预览与曲线

POST /api/sessions/current/complete 写入 assessment_results：

- bmi / target_bmi 及各自分类；
- recommended_calories；
- target_date；
- trajectory_json：从第 0 周到目标周的 { week, weightKg, bmi, date } 点；
- algorithm_version 和 inputs_json，用于解释与重算。

GET /api/sessions/current/result 根据订阅状态由服务端组装响应：

- 免费预览：当前/目标 BMI、分类、建议摄入量，以及只含起点和目标点的 previewCurve；响应不含完整 trajectory、targetDate 或 inputs。
- 完整结果：在会员状态成立后返回目标日期、完整按周体重/BMI 轨迹和输入快照。

曲线不是前端凭空推导：服务端先按每周当前体重约 0.5%（限制在 0.25–0.75 kg/周）生成体重点，再按同一身高重新计算每个点的 BMI。前端只负责绘制服务端允许公开的点。

## 3. 健康同意与联系信息

健康数据同意是独立资源，并在服务端完成测评前强制校验（页面最后一步需要勾选同意）：

- POST /api/sessions/current/health-consents：保存 consentType、policyVersion、consentPlace、status 和时间；
- GET /api/sessions/current/health-consents：读取当前 session 的记录；
- health_consents 以 (session_id, consent_type, policy_version) 唯一，便于同一政策版本幂等更新；
- POST /api/sessions/current/complete 会检查该 session 最新的 `health_data` 同意是否为 `granted`，否则返回 `422 HEALTH_CONSENT_REQUIRED`。

联系信息在进入方案页前填写：

- POST /api/sessions/current/contact 保存邮箱、邮箱同意，以及可选的 countryCode / timezone；
- 邮箱同意和健康同意分开存储；
- 模拟支付成功后，订单和 contact 的通知状态分别记录 pending（同意接收通知）或 suppressed（未同意/无邮箱），不会发送邮件；订单的 notificationAttemptedAt 仍为空，表示通知尚未真正投递。

## 4. Offer、订单、支付事件与付款后权益

模拟结账按下面顺序落库：

    完成测评
      → contact
      → offer_exposures（7/28/84 天方案展示快照）
      → orders（方案与价格快照、支付宝/微信模拟渠道）
      → payment_events（幂等 mock 事件）
      → orders=active + subscriptions=active
      → entitlements（饮食/运动概念内容）

offer_exposures 保存展示时的周期、币种、原价、折扣、折后价、来源和有效期；创建订单时再复制 plan_snapshot 与 pricing_snapshot，历史订单不依赖方案目录的后续变化。payment_events 用 (provider, provider_event_id) 唯一键，重复确认不会重复授予权益。

页面提供支付宝和微信支付两个模拟选项。确认按钮不会调用任何支付 SDK、不会生成二维码、不会扣款；它只写入模拟事件并展示概念权益。POST /api/pay 保留为题目要求的模拟支付入口，只幂等激活 session 所属用户的订阅；新页面使用显式订单接口，订单支付会同时写入 payment event、用户级订阅和用户级权益。两类 token（1 天 session token、180 天匿名 user token）让订阅与权益跨 session 保留。

## 5. 已完成与仍未完成

### 已完成

- 三步问卷字段、服务端 BMI/摄入/轨迹计算和输入边界；
- 免费/完整结果的字段级权限投影；
- 服务端强制健康数据同意、邮箱/联系信息和通知状态；
- offer snapshot、订单、支付事件、用户级订阅和用户级概念权益；
- 用户级匿名身份（长期 cookie）、`is_demo` 演示标记、`demo:seed` / `demo:cleanup` 脚本、按 IP 限流；
- Prisma + PostgreSQL schema、四次 migration、PGlite/CI 集成测试和 BetterMe 走查文档；
- Next.js App Router 页面中的人物示意、BMI 预览曲线、方案选择和模拟支付宝/微信支付；
- Prisma Postgres Development 云库的扩展 migration、数据导入和行数/内容/checksum 核验。

### 尚未实现或仅作占位

- BetterMe 的配置驱动 49 页问卷、CMS 文案/图片资源、raw/normalized 双层答案和条件分支；
- 真实支付宝/微信 SDK、验签、异步回调、退款/取消和支付失败重试；
- 真实邮件服务、通知队列、下载页、premium pack、upsell 和配件电商；
- 公网 cookie smoke test（Playwright 浏览器自动化已由 `npm run test:e2e` 覆盖）；
- BMI/热量算法的医学或营养专业审核。

这些未完成项不会被写成“已接入”或“已验证”；面试演示可以用当前模拟链路证明状态设计和权限边界。

## 6. 验收命令

    npm run typecheck
    npm test
    npm run db:check-cloud
    npm run db:verify-local-import:cloud

npm test 覆盖 API/Prisma 集成路径；浏览器人工走查和真实支付仍需按上面的未完成项单独标注。
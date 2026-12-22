# 竞品逐页走查记录

> 已将真实流程、本地爬取结构、接口拆分和数据库建议整合到 [docs/funnel-observations.md](funnel-observations.md)。本文件保留逐页证据表。



## 走查范围与证据

- 入口：<https://betterme-pilates.com/first-page-brand-palette?flow=2117>
- flow：2117；页面标题：Home Pilates Workout Studio。
- 走查日期：2026-12-22。
- 依据：实际打开的线上首屏，以及仓库中保存的首屏 HTML、/onboarding HTML、NEXT_DATA 初始状态和同一版本的 JavaScript bundle。

我先打开了线上首屏并读取了可访问性树，再核对保存的页面和 bundle。首次尝试时，年龄卡片的点击会按页面文案隐式接受 BetterMe 的 Terms of Service 和 Privacy Policy，因此我在没有得到可验证授权前没有提交动作；用户随后明确授权，我选择了 30–39 岁并实际进入问卷，只使用虚构测试答案推进到付款边界。因此下面明确区分证据：

1. **实际看到**：首屏布局、年龄选项、法律提示、页脚入口，以及授权后使用虚构答案走过的问卷页面。
2. **保存材料明确包含**：问卷结构、字段名、接口调用和后续页面顺序。这部分是对下载材料的结构核对，不冒充“浏览器已渲染并点击过的页面”。材料里没有带真实答案的结果快照，所以不编造 BMI 数值、日期或具体计划价格。
3. **用户补充的实际流程观察**：本轮用户说明了身高/体重/目标体重/年龄、BMI 图、邮箱和 offer 页的后续流程。下文将这部分标为用户走查补充；因没有保存具体输入和页面快照，不补写 BMI 数值、折后价格或付款响应。

## 首屏：年龄入口

| 页面 | 用户操作 | 可见内容 | 数据/状态线索 |
| --- | --- | --- | --- |
| landing /first-page-brand-palette | 选择一个年龄卡片：18–29、30–39、40–49、50+ | HOME PILATES WORKOUT STUDIO、CHOOSE YOUR AGE，四张带人物图片的卡片 | flow 数据把首屏定义为 pageId=6893、pageType=four_cards。bundle 中有 firstPageAnswerIndex 和 ageId；卡片的 contentValue 是空值，不能把卡片序号擅自解释成具体年龄 |
| landing 继续前 | 选择年龄后继续 | 页面写明“选择年龄并继续即表示同意 Terms of Service 和 Privacy Policy” | 页脚有 FAQ、Privacy Policy、Consumer Health Data Privacy Policy、Subscription Policy、Manage Subscription、Money-Back Policy、隐私设置和客服入口 |

保存的首屏 HTML 只包含以上内容，没有用户答案、BMI 或价格；首屏也没有直接要求邮箱、身高或体重。

## 用户补充的实际走查：体型数据、结果预览与 offer

用户补充的走查记录显示，年龄入口之后会继续收集身高、当前体重、目标体重和年龄。完成这些输入后，页面展示当前 BMI，并用当前 BMI 与计划 BMI 的曲线作对比；之后要求填写邮箱，再次展示这组曲线和前后减重效果图。

接下来的订阅 offer 页包括：

- 10 分钟限时提示和 61% 折扣文案；
- 1 周、4 周、12 周计划各自的折扣与价格；
- 计划内容的图示说明；
- 右上角的 `Get my plan` 按钮，点击后进入付款页。

用户还观察到，从付款页退出后会出现 71% 折扣，并重新开始折扣倒计时。本记录没有继续操作购买按钮、输入支付信息或确认订单；也没有把用户未提供的价钱、币种、试用条款和取消条件补写成事实。以上促销信息作为走查时看到的页面状态记录，不代表长期固定价格。

## 题目顺序和用户填写项

NEXT_DATA.initialState.quiz.structure["0"] 保存了 flow 2117 的 49 个问卷页面。INFO_PAGE 是说明/激励页，QUESTION 产生用户答案，LOADER 是自动处理页。问卷有答案和国家条件分支，下面的序号是结构顺序，不表示每个用户看到完全相同的文案。

| 序号 | 类型 | 页面标题 / 用户填写项 | 数据键或 questionId |
| ---: | --- | --- | --- |
| 1 | INFO_PAGE | Over 110,000 women，品牌/信任说明 | nq-8071 |
| 2 | QUESTION | Have you tried Pilates workouts before?：Yes / No | level，qid 19677 |
| 3 | INFO_PAGE | You're going to crush this! | nq-8072 |
| 4 | QUESTION | What's your main goal?：Lose weight / Maintain weight and get fit | goal、goalType，qid 19678 |
| 5 | INFO_PAGE | We know how to make that happen! | nq-8074 |
| 6 | QUESTION | What else do you hope to achieve?（多选）：肌力、体态、减压、柔韧性、None | qid 19679 |
| 7 | QUESTION | Physical build：Slim / Mid-sized / Plus-sized / Significantly overweight | qid 21378 |
| 8 | QUESTION | Dream body：Thin / Toned / Curvy / Average | qid 21379 |
| 9 | QUESTION | How does your weight typically change? | body_type，qid 21599 |
| 10 | INFO_PAGE | Just 10–20 min a day for major results | nq-8079 |
| 11 | QUESTION | How long ago were you in the best shape of your life? | qid 19683 |
| 12 | QUESTION | How flexible are you? | qid 19685 |
| 13 | QUESTION | How often do you exercise? | fitness_level、fitnessLevel，qid 19688 |
| 14 | QUESTION | Target zones（多选）：Belly / Thighs / Butt / Chest / Arms / Back | bodyZones，qid 19684 |
| 15 | INFO_PAGE | Get a flatter belly at home | nq-8080 |
| 16 | QUESTION | Do you lose your breath when taking the stairs? | qid 19686 |
| 17 | QUESTION | Limitations（多选）：Sensitive back / Sensitive knees / None | physicalLimitations，qid 19687 |
| 18 | QUESTION | How often do you go for walks? | qid 19689 |
| 19 | QUESTION | Have you tried working out with accessories before? | qid 19690 |
| 20 | QUESTION | Accessories used（多选）：Pilates circle、Dumbbells、Resistance bands、Ball、Wearable weights、Jump rope、Foam roller、Other | qid 19691 |
| 21 | QUESTION | Main concern about accessories：难度、缺器材、价格、效果、使用方法等 | qid 19692 |
| 22 | QUESTION | Why haven't you tried accessories?：同上类原因 | qid 21193 |
| 23 | INFO_PAGE | You'll ace Pilates accessories in no time | nq-8081 |
| 24 | INFO_PAGE | Quote carousel | nq-8120 |
| 25 | QUESTION | Work schedule：9 to 5 / Night shifts / Flexible / Retired or not working | qid 19693 |
| 26 | QUESTION | Typical day：久坐 / Active breaks / 一直站立 | lifestyle，qid 19694 |
| 27 | QUESTION | Energy levels during the day | energy_level，qid 19695 |
| 28 | QUESTION | Daily water intake | qid 21676 |
| 29 | QUESTION | Sleep duration | sleep_hours，qid 19697 |
| 30 | QUESTION | Breakfast time | qid 19698 |
| 31 | QUESTION | Lunch time | qid 19699 |
| 32 | QUESTION | Dinner time | qid 19700 |
| 33 | QUESTION | Diet preference：Traditional、Keto、Paleo、Vegetarian、Vegan、Mediterranean 等 | meals、dietId，qid 19701 |
| 34 | QUESTION | Habits（多选）：夜间进食、嗜甜、汽水、咸食、None | qid 19702 |
| 35 | INFO_PAGE | Top-tier experts | nq-8152 |
| 36 | QUESTION | Events linked to weight gain（多选）：关系/家庭工作/财务/COVID/压力/年龄代谢/节假日/None | qid 19703 |
| 37 | QUESTION | How tall are you? | heightCm，qid 20503 |
| 38 | QUESTION | Current weight | currentWeightKg，qid 20504 |
| 39 | QUESTION | Goal weight | targetWeightKg，qid 20505 |
| 40 | QUESTION | Age | age，qid 20506 |
| 41 | INFO_PAGE / loader | Analyzing your answers：Your Profile、Activity、Lifestyle & Habits、Nutrition | nq-8272，自动加载 |
| 42 | INFO_PAGE | Here’s your wellness profile；按 BMI 区间选择内容 | nq-8086 |
| 43 | QUESTION | Important event：Vacation、Wedding、Holiday、Sporting event、Reunion、Birthday、Other、No event | upcoming_event，qid 19704 |
| 44 | INFO_PAGE | When is your event? | nq-8088 |
| 45 | QUESTION | Event date（内部标题为 Event date (hidden)） | qid 28531，结构没有公开 contentKey |
| 46 | INFO_PAGE | Personalized graphic：目标体重、目标日期、体重图、教练引用、免责声明 | nq-12086，infoPageFlexContent |
| 47 | INFO_PAGE | Personalized milestone：目标差值、活动日期、习惯列表、教练引用、免责声明 | nq-12087，infoPageFlexContent |
| 48 | INFO_PAGE | What makes BetterMe a trusted choice：奖项/媒体背书 | nq-8166 |
| 49 | LOADER | Creating your Home Pilates Workout Plan → Your Home Pilates Workout Plan is ready! | nq-471627，结构标注约 12 秒，带 3 条评价 |

结构还把页面分为 My Profile、Activity、Lifestyle & Habits、Nutrition、Almost There 五组。这解释了第 41 步为何按四类显示分析进度，也说明结果计算依赖的不只是身高体重。

## 答案保存与刷新恢复

### 浏览器端暂存

bundle 明确实现了名为 quiz_progress 的 localStorage 记录：

~~~json
{
  "data": {
    "ageId": "<首屏年龄卡片标识>",
    "answers": "<规范化答案>",
    "rawAnswers": "<按问卷页面保存的答案>",
    "step": 0,
    "maxReachedStepIndex": 0,
    "gender": "<已选性别>",
    "healthDataConsent": false
  },
  "meta": {
    "flowId": "2117",
    "updatedAt": "<ISO 时间>",
    "version": "1"
  }
}
~~~

加载时会检查 flowId、版本号和更新时间；材料中的实现会在记录超过 365 天或格式不合法时清除它。因此刷新同一 flow 可以恢复已完成步骤、答案、最大到达步骤和首屏年龄；换 flow 不会复用这条进度。answers 与 rawAnswers 不能简单当作一个扁平的 questionId -> value 表，多选、输入题和条件题需要保留不同形态。

### 服务端问卷记录

bundle 还能确认以下请求形态（域名由线上环境配置）：

1. 创建问卷：POST /api/v3/questionnaires，创建后把问卷 ID 放进 URL 的 order 查询参数。
2. 保存答案：PUT /api/v3/questionnaires/{questionnaireId}/answers。
3. 读取问卷：GET /api/v3/questionnaires/{questionnaireId}，用于恢复服务端问卷。
4. 更新邮箱、国家和附加字段：PATCH /api/v3/questionnaires/{id}/email、.../country、.../additional-fields。
5. 进入支付：bundle 暴露了创建 order、payment intent、order status 的调用；付款之后还会有 signup、premium pack 和 upsell 状态。

这形成了“浏览器暂存保证刷新体验、服务端问卷保证跨页面和销售流程连续性”的两层状态。保存材料没有展示网络响应中的真实用户数据，所以没有把某个答案或价格写进记录。

## 结果页和订阅前后

### 结果生成和展示

从保存结构能确定：

1. 完成身高、当前体重、目标体重、年龄后进入 nq-8272 分析页，依次显示 Profile、Activity、Lifestyle & Habits、Nutrition。
2. nq-8086 是 wellness profile，按 BMI 区间选择图片，文案资源有 Your BMI、Underweight、Normal、Overweight、Obese，以及 estimated from your answers、calculating your BMI 等说明。
3. 用户补充的实际走查还看到当前 BMI 与计划 BMI 的对比曲线；邮箱步骤之后再次显示曲线和前后效果图。保存结构中 nq-12086 / nq-12087 使用目标体重、目标日期、预测周数/事件变量渲染图表与里程碑，并显示结果可能变化等免责声明。
4. 最后是约 12 秒的 plan loader，展示评价并进入销售流程。

保存材料没有一份输入了真实身高体重的结果页，因此这里只记录字段和 UI 结构，不声称某个 BMI、预测日期或体重曲线数值。

### 订阅/付款前后

按用户补充的实际走查，BMI/计划曲线和前后效果图在付款前已作为预览出现。邮箱之后进入带计时器、折扣、不同周期价格和计划内容说明的 offer 页面；`Get my plan` 是进入付款页的入口。用户报告离开付款页后会再次出现 71% 折扣并重新开始计时；本记录没有操作购买、输入支付方式或确认订单。

generatedSaleFunnel.pagesInfo 给出的页面顺序是：

~~~text
/first-page-brand-palette
/onboarding
/email
/funnel-prompts                 (name input)
/progress-graph/two-bullets 或 /progress-graph/default
/country-change
/scratch-card
/checkout/reason-to-believe
/signup
/exclusive-offer/e-comm/...
/exclusive-offer/premium-pack/generated
/exclusive-offer/one-time
/download
~~~

可验证的边界是：

- **付款前**：预览阶段可以看到 BMI/计划曲线和效果图；offer 展示多个周期的计划和优惠价格。bundle 状态包含 order、paymentData、paymentIntent 等字段，但创建订单/准备支付信息不等于支付成功。
- **付款后**：保存的漏斗结构继续到 signup、下载页以及可能的 premium pack、一次性 upsell 和配件电商页；计划下载位于 checkout 之后。bundle 中 order status 和支付响应是付款状态来源，不是前端直接改一个 `isPaid`。
- **本走查未核实**：每个周期的实际金额/币种、付款前后完整 JSON 的字段差异、优惠适用范围和退款条件。页面上的 61%/71% 是本次走查的动态促销状态，不把它们写成固定售价。

## 对本项目设计的影响

### 本项目采用的类似流程

| BetterMe 观察 | 本项目的处理 |
| --- | --- |
| 首屏年龄分组后逐步问答 | 保留分步问卷和先保存、最后完成的节奏；入口简化为 profile、body、activity 三步 |
| 答案影响后续文案、图表和销售页 | 在 complete 时由服务端统一校验并计算，不能只相信浏览器传来的 BMI/日期 |
| 问卷结构会演进，答案不是固定列 | assessment_answers.data 用 JSONB，session 记录 questionnaireVersion |
| 中途离开后需要恢复 | HttpOnly session cookie + 数据库答案；GET /api/sessions/current 返回已完成步骤和答案 |
| 结果和付款是两个状态 | GET /result 服务端投影 preview/full；POST /api/pay 只改变服务端订阅状态 |

BetterMe 在付款前展示 BMI/计划曲线和前后效果图；本项目的免费结果返回当前/目标 BMI、分类和两个曲线摘要点，并把目标日期、完整轨迹和输入快照留给完整结果。这是本项目更保守的数据投影选择，不是对 BetterMe 的复刻；完整曲线仍由服务端按会员状态控制。

### 有意做的简化

- 不复制 49 个页面、营销说明页、评价轮播、国家分支、scratch card、配件电商和 upsell，只保留能验证后端数据流的三步输入。
- 不把性别、体态、饮食习惯等字段伪装成已经实现的医学模型；当前算法只使用项目文档列出的字段和演示公式。
- 付款接口是幂等的模拟解锁，不接信用卡、不创建真实订单、不声称产生订阅扣款。
- BetterMe 走查展示了按计划周期变动的价格/折扣和重新入场 offer。真实支付版本应保存计划周期、币种、标价/折后价、优惠来源与有效时间的订单快照，并由服务端创建订单、校验支付结果；不能只在 `subscriptions` 上把状态切成 active。本项目已经用 offer snapshot、order、payment event 和 entitlement 表实现了模拟版状态链路；真实 provider 验签、回调、退款仍未接入。
- 不保存 BetterMe 广告/分析事件。若以后需要漏斗分析，应另建事件表或事件队列，不能把分析事件混入健康答案表。

## 这些观察如何落到 API 和数据库

### 本地保存网页揭示的前后端层次（与实际页面的补充对照）

这部分不是根据页面名称推测，而是从本地保存的 HTML、`__NEXT_DATA__` 和 bundle 中核对出的实现线索：

| 层次 | 本地材料看到的安排 | 对数据流的含义 |
| --- | --- | --- |
| 服务端首屏/配置 | 首屏 HTML 内有 `__NEXT_DATA__`，其中包含 flow `2117`、`appNavigation`、`generatedSaleFunnel.pagesInfo`、题目结构、图片资源 ID 和文案变量 | 题目结构、页面顺序、条件分支和页面文案由服务端下发；前端不是把 49 个页面硬编码在一个 React 组件里 |
| 浏览器状态 | bundle 有 Redux 风格状态，保存 `answers`、`rawAnswers`、当前步骤、最大到达步骤、`healthDataConsent` 等；另有 localStorage key `quiz_progress` | 刷新恢复至少有一层浏览器暂存；`answers` 与 `rawAnswers` 分开，说明规范化答案和原始问卷答案不能混成一个字段 |
| 问卷 API | bundle 直接实现 `POST /api/v3/questionnaires`、`PUT /api/v3/questionnaires/{id}/answers`、`GET /api/v3/questionnaires/{id}`；健康同意走 `POST /api/v3/questionnaires/{id}/health-consents` | 首屏/问卷实例在服务端有独立 questionnaire ID；答案和健康同意是可分别持久化的写操作 |
| 分步答案/后续输入 | bundle 还出现 `post-onboarding-answers`、邮箱、国家、additional-fields、phone 和 checkout-opened 等请求 | 问卷主答案、健康数据同意、邮箱、地区/税率、附加字段和结账事件属于不同数据阶段，不应全部塞进一个“完成问卷”的请求 |
| 订单/支付 | bundle 通过 questionnaire ID 创建 order/payment intent，读取 order status；还出现 upsell、premium pack 和 Shopify 配件订单接口 | offer 页面只是订单/付款编排的一部分；支付成功应以 provider/order status 为准，不能由前端折扣倒计时或按钮点击直接代表订阅成功 |
| 资源与内容 | 图片、评价、教练、奖项和 BMI 文案由配置中的资源 ID/变量渲染 | 结果页面既有计算数据，也有 CMS/配置内容；两者可以分开缓存、版本化和审计 |

**与实际页面的补充/差异说明：**页面上看到的是连续的卡片、说明页、图表和 offer；本地 bundle 则显示它们背后分成 questionnaire、answer update、health consent、email、tax/checkout、order/status 多个后端阶段。页面表现为“一路往下”，后端并不是一次提交。另一方面，保存材料能证明接口名称和状态对象，但不能证明某个具体网络响应的完整 JSON、支付 provider 的最终事件内容或真实价格；这些仍标为未核实。

| 观察到的数据流 | 本项目 API | 数据表/约束 |
| --- | --- | --- |
| 创建可恢复的问卷实例 | POST /api/sessions | users、assessment_sessions、session_tokens；cookie 只放随机 token，数据库只放 SHA-256 hash |
| 每完成一步保存 | PUT /api/sessions/current/steps/:stepKey | assessment_answers 以 (session_id, step_key) 为复合主键，重复提交采用 upsert |
| 防止旧页面覆盖新答案 | JSON version / If-Match | assessment_sessions.version 乐观锁；旧版本返回 409 VERSION_CONFLICT |
| 完成后才生成结果 | POST /api/sessions/current/complete | 服务端读取全部答案、重新校验、计算并写入 assessment_results；缺步骤不能完成 |
| 结果可复现、算法可升级 | GET /api/sessions/current/result | 保存 inputs_json、trajectory_json 和 algorithm_version，而不是只存最终文案 |
| 付费后开放完整计划 | POST /api/pay + GET /result | subscriptions 一对一关联 session；preview 响应本身不含 targetDate、trajectory 或输入快照 |

### 本项目与竞品的层次差异

本项目当前是一个更小的后端闭环：Next.js 页面由 `app/assessment-wizard.tsx` 负责三步交互，Route Handler 统一接收 `/api/sessions*` 和 `/api/pay`，`Store` 通过 Prisma 写 PostgreSQL/PGlite，`domain.ts` 做输入校验和结果算法。它没有 BetterMe 那样独立的 questionnaire definition/CMS 层、raw/normalized 答案层、地区/税率阶段和真实 payment intent/provider 回调，也没有把图片、评价、offer 文案做成服务端配置资源；本项目已提供 health consent、contact、offer、order、payment event 和 entitlement 的最小占位闭环。

这不是遗漏，而是当前原型的范围选择：

- 竞品：`flow → questionnaire → answers/consent → derived result → email/checkout → order/payment → signup/download/upsell`。
- 本项目：`session → step answers → server calculation → preview/full projection → simulated subscription`。

如果把本项目推进到真实订阅，建议新增 `questionnaire_definitions`、`questionnaire_events`、`health_consents`、`orders`、`order_items/plan_snapshots`、`payment_events` 和 `offer_exposures`，并将 plan 周期、原价、折后价、币种、倒计时/优惠来源作为订单快照保存。不要把 BetterMe 的动态 61%/71% 文案直接硬编码为业务事实。

如果未来要接近 BetterMe，应增加问卷定义表（flow_id、question_id、选项、条件表达式、版本）和答案事件/审计表；当前三步原型没有为了“像竞品”而提前引入这些表。健康数据隐私说明、删除 session、真实订阅取消和支付 provider 事件应在正式上线前补齐。

## 结论

BetterMe 的核心不是某一张 BMI 图，而是一个持续保存状态的漏斗：首屏年龄 → 分组问卷 → 计算/解释结果 → 邮箱和订单 → 付款 → 计划下载。它把规范化答案、原始答案、问卷版本、用户画像变量和订单状态分开处理，并允许结果页先于付款出现。本项目保留了这条后端主线，但把页面和算法缩到能在本地测试的范围，并把权限边界放在服务端。

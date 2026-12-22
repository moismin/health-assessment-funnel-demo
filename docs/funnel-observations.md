# BetterMe Quiz Funnel 产品调研与走查记录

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

## 竞品架构整合与后端参考

> 本节把真实浏览器走查、用户补充的完整路径和本地爬取材料里的配置/接口线索合在一起，专门回答“竞品搭建成什么样、数据如何流转、接口怎样拆、数据库如何组织”。上面的逐页走查表保留页面级事实；本节解释这些页面背后的系统层次。

## A. 证据边界

- **实际页面**：实际选取 30–39 岁并使用虚构测试答案走到 offer / checkout 边界；没有输入支付方式或确认订单。
- **用户补充**：身高、当前体重、目标体重、年龄之后展示当前 BMI/计划 BMI 曲线；邮箱后再次展示曲线和前后效果图；offer 展示 10 分钟、61% 折扣、1/4/12 周计划；退出付款页后观察到 71% 折扣和倒计时重置。
- **本地爬取材料**：HTML、NEXT_DATA 和 bundle 能证明 flow 配置、49 个页面、quiz_progress、questionnaire API 路径和 order/payment 调用形态，但不能证明未保存的网络响应、真实金额或支付 webhook 内容。
- **设计建议**：下面的资源、接口和表是用于搭建类似后端的建议，不声称是 BetterMe 的内部 schema。

## B. 竞品的系统分层

BetterMe 更像配置驱动的多阶段状态机，而不是一次提交的问卷：

```text
flow 配置
  ├─ 页面顺序、题目、选项、条件、营销文案、图片和评价资源
  └─ checkout、signup、download、upsell 路由

浏览器状态
  ├─ 当前页、最大到达页
  ├─ rawAnswers / normalized answers
  ├─ 首屏年龄、healthDataConsent
  └─ quiz_progress localStorage

服务端 questionnaire
  ├─ questionnaire ID / flow version
  ├─ 分步答案
  ├─ health consent
  ├─ email、country、additional fields
  └─ 计算结果和结果输入快照

商业状态
  ├─ result preview / BMI graph / offer
  ├─ plan、周期、币种、折扣、税率
  ├─ order / payment intent / payment method
  ├─ order status / payment event
  └─ signup、download、premium pack、upsell entitlement
```

页面上看起来是“点下一步”，后端实际是多个资源的写入和状态转换，不能设计成一个 submit-all 接口。

## C. 真实完整路径与数据边界

| 阶段 | 页面或动作 | 产生的数据 | 建议持久化 | 证据 |
| --- | --- | --- | --- | --- |
| 首屏 | 选择年龄段 | age band / card index、flow ID | questionnaire entry snapshot | 实际 + 本地 |
| 问卷创建 | 跳到 onboarding 并出现 order 参数 | questionnaire ID | questionnaire/session | 实际 + 本地 |
| Profile | Pilates 经验、目标、体型、理想体型、体重变化 | question ID、option ID、content key、customization key | raw answer + normalized answer | 实际 + 本地 |
| Activity | 柔韧性、运动频率、目标部位、爬楼、限制、散步、器械 | 单选/多选答案集合 | answer snapshot + answer event | 实际 + 本地 |
| Lifestyle/Nutrition | 工作、日常、能量、饮水、睡眠、三餐、饮食偏好、习惯 | 画像字段和选项集合 | answer snapshot | 实际 + 本地 |
| Almost There | 影响体重的事件 | event option IDs | answer snapshot | 实际 + 本地 |
| 体型输入 | 身高、当前体重、目标体重、年龄 | heightCm、currentWeightKg、targetWeightKg、age | 数值输入、单位/测量制式 | 实际 + 本地 |
| 健康同意 | 勾选 health onboarding consent | consent type/place/time/policy version | 独立 consent 表 | 实际 + 本地 bundle |
| 分析 | Analyzing your answers | 当前处理阶段、结果生成状态 | questionnaire status / job status | 实际 + 本地 |
| 结果 | BMI、计划 BMI 曲线、目标日期、里程碑 | current BMI、planned BMI、curve、algorithm version | computed result snapshot | 本地 + 用户补充 |
| 邮箱 | 输入邮箱 | email、email consent、timezone/device UUID | contact 表 | 用户补充 + 本地 bundle |
| Offer | 1/4/12 周 plan、61% 折扣、倒计时、内容图示 | plan、period、list price、discounted price、currency、expiresAt、source | offer exposure + order snapshot | 用户补充；金额未保存 |
| Checkout | Get my plan 进入付款页 | order/payment intent/payment method | order、payment event | 本地 bundle；未执行支付 |
| 重新入场 | 退出付款页再次返回 | 新 offer exposure、71% 折扣、重新计时 | 新 offer 记录，不覆盖历史 offer | 用户补充 |
| 付款后 | signup、download、premium pack、upsell | payment status、entitlement、signup/user | order status、payment event、entitlement | 本地页面配置；未实际验证 |

## D. 本地爬取材料中的数据结构

### D1. Flow / page definition

首屏 NEXT_DATA 明确包含：

- flow id 2117、topic、planLabel、landingPagePath；
- appNavigation.steps；
- generatedSaleFunnel.pagesInfo；
- quiz.structure、quiz.structureGroups；
- 图片资源 ID、styleVariables、文案变量和页面条件。

quiz.structure["0"] 有 49 个页面，类型分为：

- QUESTION：questionId、questionType、title、answerOptions、contentKey、customizationKey、variables；
- INFO_PAGE：key、schemaName/innerType、variables、data、buttonText、analyticsEvent；
- LOADER：duration、text、reviews、start、finish。

一个选项同时有展示标题、稳定 option ID、contentValue、customizationValue、emailingText 和 isNoneAnswer。这样做的结果是：展示文本、条件逻辑、画像字段和邮件营销文字可以独立变化，不能只用 title 作为业务主键。

### D2. 浏览器恢复结构

bundle 明确保存 quiz_progress，形状包括：

- ageId；
- answers；
- rawAnswers；
- step；
- maxReachedStepIndex；
- gender；
- healthDataConsent；
- flowId、updatedAt、version。

加载时会按 flowId、版本号、更新时间校验。localStorage 适合恢复浏览器页面，不适合作为支付、同意或最终结果的唯一来源。

### D3. 服务端 questionnaire API 线索

本地 bundle 直接出现下列请求形态：

```text
POST /api/v3/questionnaires
PUT  /api/v3/questionnaires/{id}/answers
GET  /api/v3/questionnaires/{id}
POST /api/v3/questionnaires/{id}/health-consents
POST /api/v3/questionnaires/{id}/post-onboarding-answers
PATCH /api/v3/questionnaires/{id}/email
PATCH /api/v3/questionnaires/{id}/country
PATCH /api/v3/questionnaires/{id}/additional-fields
PATCH /api/v3/questionnaires/{id}/checkout-opened
```

商业流程还出现：

```text
POST /questionnaires/{id}/order
POST /questionnaires/{id}/order/bulk
POST /questionnaires/{id}/order/bulk/intent
GET  /orders/{id}/status
POST /orders/{id}/.../checkout
POST /questionnaires/{id}/order/upsell
```

本地材料没有完整 response 样例，因此这些路径用于确认职责边界，不用于臆造字段。

## E. 推荐的接口拆分

### E1. Flow 配置

```text
GET /api/flows/{flowId}
GET /api/flows/{flowId}/pages
GET /api/flows/{flowId}/questions/{questionId}
```

返回固定的 flow version、页面顺序、题目、选项和条件。已开始的 questionnaire 固定使用一个 flow version，避免发布新题目后旧答案无法解释。

### E2. Questionnaire 和答案

```text
POST /api/questionnaires
GET  /api/questionnaires/{id}
PUT  /api/questionnaires/{id}/answers
POST /api/questionnaires/{id}/answer-events
```

答案写入应同时保留：

- raw answer：用户选了哪些 option ID、输入了什么原始值；
- normalized answer：业务字段，如 goal、heightCm、bodyZones；
- question/flow version；
- client idempotency key；
- server updatedAt。

服务端校验题目归属、选项归属、single/multi/input 类型、None 互斥规则，并用 version 或 If-Match 防止旧页面覆盖新答案。

### E3. Health consent、contact、region

```text
POST  /api/questionnaires/{id}/health-consents
GET   /api/questionnaires/{id}/health-consents/current
PATCH /api/questionnaires/{id}/email
PATCH /api/questionnaires/{id}/contact
PATCH /api/questionnaires/{id}/country
PATCH /api/questionnaires/{id}/additional-fields
```

health consent 必须记录 consentType、consentPlace、policyVersion、grantedAt，不要只把 true 放在浏览器里。email consent 与 health consent 也不应共用一列。

### E4. 结果和预览

```text
POST /api/questionnaires/{id}/complete
POST /api/questionnaires/{id}/result/preview
GET  /api/questionnaires/{id}/result
```

服务端在 complete 时重新校验必填答案和 consent，锁定算法版本，计算并保存结果输入快照。若免费预览允许显示曲线，只返回明确允许公开的摘要点，不要返回完整曲线再靠前端遮罩。

### E5. Offer、订单、支付

```text
POST /api/questionnaires/{id}/offer-exposures
GET  /api/questionnaires/{id}/offers
POST /api/questionnaires/{id}/offers/{offerId}/select
POST /api/questionnaires/{id}/orders
GET  /api/orders/{orderId}
POST /api/orders/{orderId}/payment-intents
POST /api/payment-events/{provider}
GET  /api/orders/{orderId}/status
```

offer 快照至少保存 plan、period、currency、listPrice、discountPercent、discountedPrice、source、experimentKey、expiresAt。倒计时只是展示，是否过期和折扣是否有效由服务端判断。

支付必须验签、按 provider event ID 幂等处理，不能相信浏览器传来的 paid=true。订单状态建议为：

```text
draft → pricing_locked → payment_pending → paid
     → fulfillment_pending → active
     → canceled / refunded / payment_failed
```

## F. 推荐数据库结构

### F1. 配置/问卷

- funnel_flows：id、version、topic、locale、status；
- funnel_pages：flow_id、page_key、page_type、order、schema、conditions_json；
- question_definitions：page_id、question_id、question_type、content_key、customization_key；
- question_options：question_id、option_id、title、content_value、customization_value、is_none；
- content_resources：图片、教练、评价、奖项、文案变量。

### F2. 用户/答案/结果

- questionnaires：flow_id、flow_version、status、current_step、max_reached_step、version；
- questionnaire_answers：questionnaire_id、question_id、raw_json、normalized_json、updated_at；
- questionnaire_answer_events：答案审计和漏斗事件，可选；
- health_consents：consent type、policy version、place、grantedAt；
- questionnaire_contacts：email、emailConsent、name、country、timezone；
- computed_results：algorithmVersion、inputs_json、currentBmi、plannedBmi、targetDate、curve_json。

### F3. 商业/支付

- plans：计划周期、币种、基础价格、内容配置；
- offer_exposures：每次展示的折扣、来源、过期时间和实验版本；
- orders：offer snapshot、total amount、currency、status；
- payment_events：provider、provider event ID、event type、payload；
- subscriptions：order、状态、激活/取消/退款时间；
- entitlements：download、plan、premium pack 等权限。

订单创建时要复制 offer snapshot，防止以后修改折扣配置影响历史订单。

## G. 与当前项目的对应关系

当前项目保留了竞品后端中最有价值的骨架：

| 竞品问题 | 当前实现 |
| --- | --- |
| 刷新恢复 | HttpOnly cookie + assessment_sessions + assessment_answers |
| 防止旧页面覆盖 | session version + If-Match/JSON version |
| 分步保存 | assessment_answers 按 session/step upsert |
| 服务端计算 | complete 重新读取、校验和计算 |
| 结果权限 | result 服务端组装 preview/full |
| 支付不信客户端 | api/pay 只由服务端更新 subscription |
| 可复现 | inputs_json、trajectory_json、algorithm_version |

当前项目有意没有复制：

- 配置驱动的 49 页问卷和 CMS；
- raw/normalized answers 双层结构；
- email、country、tax 的完整商业化阶段；
- 真实 payment intent、provider webhook；
- premium pack、配件电商和 upsell。

如果继续推进到真实商业化，应优先增加 questionnaire definition、health consent、offer snapshot、order 和 payment event，而不是把更多判断散落到前端页面。

## H. 与用户补充流程的差异/补充标注

| 项目 | 本地材料能证明的内容 | 实际页面/用户补充 | 结论 |
| --- | --- | --- | --- |
| 问卷页数 | flow 配置有 49 个页面 | 实际只会按条件看到其中一条路径 | 49 是配置规模，不是每人必经页数 |
| BMI 曲线 | 配置有 progress graph、nq-12086、nq-12087 | 用户补充确认当前/计划曲线和前后效果图在邮箱前后出现 | 结果预览早于付款；完整曲线是否锁定要由服务端权限决定 |
| 健康同意 | bundle 有 health-consents API | 实际页面出现健康 onboarding 同意框 | consent 是独立持久化资源 |
| 价格折扣 | bundle 能证明 order/payment/plan 机制，不能证明具体价格 | 用户看到 61%、1/4/12 周和退出后 71% | 这些是动态 offer 状态，不写成固定价 |
| 支付后 | 本地 pageInfo 有 signup/download/upsell 路由 | 本轮未提交支付 | 只能记录静态路径，不能声称验证支付成功 response |

## I. 参考结论

BetterMe 可抽象为：

```text
配置驱动 flow
  → questionnaire 实例
  → raw/normalized answers
  → health consent
  → derived result
  → contact / country / tax
  → offer snapshot
  → order / payment event
  → subscription / entitlement
```

当前项目是有意压缩后的版本：

```text
session
  → step answers
  → server calculation
  → preview/full result projection
  → simulated subscription
```

参考竞品时最值得借鉴的是状态边界和持久化策略，而不是页面数量。只要 questionnaire、consent、result、offer、order 和 payment event 各自有清晰边界，刷新、重复提交、动态折扣、异步支付和退款才有地方落账。

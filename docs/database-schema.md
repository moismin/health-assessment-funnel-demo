# Prisma / PostgreSQL 数据模型

> 状态：字段与关系定义在 `prisma/schema.prisma`，DDL 在 `prisma/migrations/`（4 次 migration：init、funnel checkout foundation、session token lifecycle、user identity/demo/rate limits）。迁移在 PGlite、CI PostgreSQL 16 和托管 Prisma Postgres 上验证。真实支付仍是模拟流程。

## 关系图

```mermaid
erDiagram
  users ||--o{ user_tokens : authenticates
  users ||--o{ assessment_sessions : owns
  users ||--|| subscriptions : gates
  users ||--o{ entitlements : owns
  assessment_sessions ||--|| session_tokens : authenticates
  assessment_sessions ||--o{ assessment_answers : stores
  assessment_sessions ||--o| assessment_results : calculates
  assessment_sessions ||--o{ health_consents : records
  assessment_sessions ||--o| questionnaire_contacts : contacts
  assessment_sessions ||--o{ offer_exposures : sees
  plan_catalog ||--o{ offer_exposures : defines
  assessment_sessions ||--o{ orders : places
  offer_exposures ||--o{ orders : snapshots
  orders ||--o{ payment_events : receives
  orders ||--o{ entitlements : grants
  assessment_sessions ||--o{ entitlements : originates

  users {
    uuid id PK
    timestamptz created_at
  }
  user_tokens {
    char_64 token_hash PK
    uuid user_id FK
    timestamptz created_at
    timestamptz expires_at
    timestamptz revoked_at
  }
  assessment_sessions {
    uuid id PK
    uuid user_id FK
    text status
    integer version
    text questionnaire_version
    boolean is_demo
    timestamptz created_at
    timestamptz updated_at
  }
  session_tokens {
    char_64 token_hash PK
    uuid session_id FK_UQ
    timestamptz created_at
  }
  assessment_answers {
    uuid session_id PK_FK
    text step_key PK
    jsonb data
    integer version
    timestamptz updated_at
  }
  assessment_results {
    uuid id PK
    uuid session_id FK_UQ
    numeric_4_1 bmi
    varchar bmi_category
    numeric_4_1 target_bmi
    varchar target_bmi_category
    integer recommended_calories
    date target_date
    jsonb trajectory
    text algorithm_version
    jsonb inputs
    timestamptz created_at
    timestamptz updated_at
    timestamptz recomputed_at
    varchar last_recompute_reason
  }
  subscriptions {
    uuid id PK
    uuid user_id FK_UQ
    text status
    timestamptz activated_at
    timestamptz updated_at
  }
  health_consents {
    uuid id PK
    uuid session_id FK
    text consent_type
    text policy_version
    text consent_place
    text status
    timestamptz granted_at
  }
  questionnaire_contacts {
    uuid id PK
    uuid session_id FK_UQ
    text email
    boolean email_consent
    timestamptz email_consented_at
    text email_policy_version
    text country_code
    text timezone
    text last_payment_notice_status
    timestamptz last_payment_notice_at
    timestamptz created_at
    timestamptz updated_at
  }
  plan_catalog {
    uuid id PK
    text plan_key UK
    integer period_days
    text display_name
    jsonb content_json
    integer demo_list_price_minor
    decimal demo_discount_percent
    boolean active
    timestamptz created_at
  }
  offer_exposures {
    uuid id PK
    uuid session_id FK
    uuid plan_id FK
    text plan_key_snapshot
    integer period_days_snapshot
    text currency
    integer list_price_minor
    decimal discount_percent
    integer final_price_minor
    text source
    text experiment_key
    timestamptz shown_at
    timestamptz expires_at
    timestamptz selected_at
  }
  orders {
    uuid id PK
    uuid session_id FK
    uuid offer_exposure_id FK
    text status
    text provider
    integer amount_minor
    text currency
    jsonb plan_snapshot
    jsonb pricing_snapshot
    text payment_intent_ref
    timestamptz created_at
    timestamptz updated_at
    timestamptz paid_at
    text notification_status
    timestamptz notification_attempted_at
  }
  payment_events {
    uuid id PK
    uuid order_id FK
    text provider_event_id UK
    text event_type
    text status
    boolean signature_verified
    jsonb payload_json
    timestamptz received_at
    timestamptz applied_at
  }
  entitlements {
    uuid id PK
    uuid order_id FK
    uuid user_id FK
    uuid session_id FK
    text entitlement_key
    text status
    timestamptz granted_at
    timestamptz revoked_at
    jsonb content_json
  }
  api_rate_limits {
    varchar_200 key PK
    timestamptz window_start
    integer count
    timestamptz updated_at
  }
```

## 字段、约束与用途

- `users`: `id UUID PRIMARY KEY`，`created_at TIMESTAMPTZ NOT NULL`。一个匿名 user 可以拥有多个测评 session；用户身份通过长期 `user_tokens` 维护，订阅和权益挂在 user 上，因此清掉 session cookie 或新建 session 不会丢失会员状态。
- `user_tokens`: `token_hash CHAR(64) PRIMARY KEY`，`user_id` 外键；`expires_at` 为签发后 180 天，`revoked_at` 可撤销；数据库只保存 SHA-256 哈希。长期匿名身份 cookie 对应此表；清掉该 cookie 或换设备后无法找回订阅。
- `assessment_sessions`: `id UUID PRIMARY KEY`，`user_id` 外键；`status` 限制为 `draft` / `completed`；`version INTEGER CHECK (version >= 0)` 用于乐观并发控制；`is_demo` 标记只读演示入口可访问的虚构 session；记录问卷版本及创建/更新时间。索引 `(user_id, updated_at)`。
- `session_tokens`: `token_hash CHAR(64) PRIMARY KEY`，`session_id UUID NOT NULL` 外键；`expires_at` 固定为创建/轮换后 1 天，`revoked_at` 用于服务端撤销；数据库只保存 token hash，历史 token 可保留以便审计。
- `assessment_answers`: 复合主键 `(session_id, step_key)`；`step_key` 限定为 `profile` / `body` / `activity`；`data JSONB` 便于按问卷版本演进；`version` 记录最近一次写入版本。相同步骤采用 upsert，而不是插入多条答案。
- `assessment_results`: `session_id UNIQUE` 保证每个 session 只有一个结果；BMI、目标 BMI 用 `NUMERIC(4,1)`，并保存演示分类、热量、可空目标日期、轨迹/输入快照、算法版本和重算审计字段。
- `health_consents`: 健康数据同意记录，保存同意类型、政策版本、发生位置、状态和时间；`complete` 前要求该 session 最新一条 `health_data` 同意为 `granted`。
- `questionnaire_contacts`: 保存邮箱、邮箱同意及模拟通知状态；当前流程会在模拟结账前写入邮箱，但不会真的发邮件。
- `plan_catalog` / `offer_exposures`: 方案目录和一次展示快照。金额是 CNY 的项目演示值；订单会复制展示时的方案和价格快照，历史订单不依赖后续目录变化。
- `orders`: 订单状态、支付宝/微信模拟渠道、金额和快照。它不代表真实支付；支付是否成功由 `payment_events` 驱动。`/api/pay` 只幂等激活用户订阅，不创建订单。
- `payment_events`: 以 `(provider, provider_event_id)` 唯一，保证相同支付事件幂等；真实接入时应验签，目前 mock event 标记为模拟。
- `entitlements`: 付款后授予的概念权益（饮食/运动计划），归属 `user_id`，`session_id` 仅记录来源 session；与订阅分开，方便后续支持下载、premium pack 或撤销。
- `api_rate_limits`: 以 `key`（通常是路由 + 客户端 IP）为主键的固定窗口计数器，保存 `window_start`、`count`、`updated_at`；`/api/sessions` 和 `/api/pay` 共用该表做跨实例限流。

删除匿名 user/session 时外键会级联清理其 token、答案、结果和订阅。`npm run demo:cleanup` 用于预演或执行过期草稿 session、过期 token 与旧限流记录的清理，默认保留已支付和演示数据。

## Prisma 映射说明

字段采用 snake_case 存储，Prisma 模型用 `@map` / `@@map` 映射；UUID 由 `@db.Uuid` 表示，时间字段使用 `DateTime @db.Timestamptz(6)`，JSON 字段使用 `Json @db.JsonB`，答案用 `@@id([sessionId, stepKey])`。状态和步骤使用 PostgreSQL enum；迁移 SQL 为 session version 添加 `CHECK (version >= 0)`，业务层也会校验写入版本。

变更 schema 后需同步 `prisma/schema.prisma`、migration SQL 和 Mermaid 字段图，再通过 `npm run db:generate`、`npm run db:migrate` 与 `npm run typecheck` 验证。对已部署数据库不要直接重写历史 migration；应新增迁移并备份后再执行。

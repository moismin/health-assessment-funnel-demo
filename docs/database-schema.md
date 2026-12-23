# Prisma / PostgreSQL 数据模型

> 状态：字段与关系定义在 `prisma/schema.prisma`，DDL 在 `prisma/migrations/20261221120000_init/migration.sql` 和 `prisma/migrations/20261222010000_funnel_checkout_foundation/migration.sql`。三次 migration 已在 PGlite、CI PostgreSQL 16 和截图所示 Prisma Postgres Development PostgreSQL 17.2 上验证。真实支付仍是模拟流程。

## 关系图

```mermaid
erDiagram
  users ||--o{ assessment_sessions : owns
  assessment_sessions ||--|| session_tokens : authenticates
  assessment_sessions ||--o{ assessment_answers : stores
  assessment_sessions ||--o| assessment_results : calculates
  assessment_sessions ||--|| subscriptions : gates
  assessment_sessions ||--o{ health_consents : records
  assessment_sessions ||--o| questionnaire_contacts : contacts
  assessment_sessions ||--o{ offer_exposures : sees
  plan_catalog ||--o{ offer_exposures : defines
  assessment_sessions ||--o{ orders : places
  offer_exposures ||--o{ orders : snapshots
  orders ||--o{ payment_events : receives
  orders ||--o{ entitlements : grants

  users {
    uuid id PK
    timestamptz created_at
  }
  assessment_sessions {
    uuid id PK
    uuid user_id FK
    text status
    integer version
    text questionnaire_version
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
    uuid session_id FK_UQ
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
    uuid session_id FK
    text entitlement_key
    text status
    timestamptz granted_at
    timestamptz revoked_at
    jsonb content_json
  }
```

## 字段、约束与用途

- `users`: `id UUID PRIMARY KEY`，`created_at TIMESTAMPTZ NOT NULL`。当前原型一 session 对应一个匿名 user；保留一对多关系以便后续支持同一 user 多次测评。
- `assessment_sessions`: `id UUID PRIMARY KEY`，`user_id` 外键；`status` 限制为 `draft` / `completed`；`version INTEGER CHECK (version >= 0)` 用于乐观并发控制；记录问卷版本及创建/更新时间。索引 `(user_id, updated_at)`。
- `session_tokens`: `token_hash CHAR(64) PRIMARY KEY`，`session_id UUID NOT NULL` 外键；`expires_at` 固定为创建/轮换后 1 天，`revoked_at` 用于服务端撤销；数据库只保存 token hash，历史 token 可保留以便审计。
- `assessment_answers`: 复合主键 `(session_id, step_key)`；`step_key` 限定为 `profile` / `body` / `activity`；`data JSONB` 便于按问卷版本演进；`version` 记录最近一次写入版本。相同步骤采用 upsert，而不是插入多条答案。
- `assessment_results`: `session_id UNIQUE` 保证每个 session 只有一个结果；BMI、目标 BMI 用 `NUMERIC(4,1)`，并保存演示分类、热量、可空目标日期、轨迹/输入快照、算法版本和重算审计字段。
- `subscriptions`: `session_id UNIQUE` 保证一个 session 对应一条模拟订阅记录；状态限制为 `inactive` / `active`。正式接入支付商时应另加支付事件表和 provider transaction 唯一键，本模拟支付无需伪造这些字段。
- `health_consents`: 预留健康数据同意记录，保存同意类型、政策版本、发生位置、状态和时间；当前 UI 不强制装配，但 API 可以独立读写。
- `questionnaire_contacts`: 保存邮箱、邮箱同意及模拟通知状态；当前流程会在模拟结账前写入邮箱，但不会真的发邮件。
- `plan_catalog` / `offer_exposures`: 方案目录和一次展示快照。金额是 CNY 的项目演示值；订单会复制展示时的方案和价格快照，历史订单不依赖后续目录变化。
- `orders`: 订单状态、支付宝/微信模拟渠道、金额和快照。它不代表真实支付；支付是否成功由 `payment_events` 驱动。
- `payment_events`: 以 `(provider, provider_event_id)` 唯一，保证相同支付事件幂等；真实接入时应验签，目前 mock event 标记为模拟。
- `entitlements`: 付款后授予的概念权益（饮食/运动计划）；它与订阅分开，方便后续支持下载、premium pack 或撤销。

所有外键建议在删除匿名 user/session 时级联清理其 token、答案、结果和订阅。token 已有数据库过期时间和撤销时间，接口提供轮换与撤销；生产环境仍可增加定期清理过期 token 的任务。

## Prisma 映射说明

字段采用 snake_case 存储，Prisma 模型用 `@map` / `@@map` 映射；UUID 由 `@db.Uuid` 表示，时间字段使用 `DateTime @db.Timestamptz(6)`，JSON 字段使用 `Json @db.JsonB`，答案用 `@@id([sessionId, stepKey])`。状态和步骤使用 PostgreSQL enum；迁移 SQL 为 session version 添加 `CHECK (version >= 0)`，业务层也会校验写入版本。

变更 schema 后需同步 `prisma/schema.prisma`、migration SQL 和 Mermaid 字段图，再通过 `npm run db:generate`、`npm run db:migrate` 与 `npm run typecheck` 验证。对已部署数据库不要直接重写历史 migration；应新增迁移并备份后再执行。

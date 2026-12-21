# Prisma / PostgreSQL 数据模型

> 状态：字段与关系定义在 `prisma/schema.prisma`，DDL 在 `prisma/migrations/20261221120000_init/migration.sql`。迁移 SQL 已在 PGlite 上执行，并由 Prisma Client API 集成测试验证。本地开发使用 PostgreSQL-wire 兼容的 PGlite；真实托管 PostgreSQL 尚未连接或部署。

## 关系图

```mermaid
erDiagram
  users ||--o{ assessment_sessions : owns
  assessment_sessions ||--|| session_tokens : authenticates
  assessment_sessions ||--o{ assessment_answers : stores
  assessment_sessions ||--o| assessment_results : calculates
  assessment_sessions ||--|| subscriptions : gates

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
    integer recommended_calories
    date target_date
    jsonb trajectory
    text algorithm_version
    jsonb inputs
    timestamptz created_at
  }
  subscriptions {
    uuid id PK
    uuid session_id FK_UQ
    text status
    timestamptz activated_at
    timestamptz updated_at
  }
```

## 字段、约束与用途

- `users`: `id UUID PRIMARY KEY`，`created_at TIMESTAMPTZ NOT NULL`。当前原型一 session 对应一个匿名 user；保留一对多关系以便后续支持同一 user 多次测评。
- `assessment_sessions`: `id UUID PRIMARY KEY`，`user_id` 外键；`status` 限制为 `draft` / `completed`；`version INTEGER CHECK (version >= 0)` 用于乐观并发控制；记录问卷版本及创建/更新时间。索引 `(user_id, updated_at)`。
- `session_tokens`: `token_hash CHAR(64) PRIMARY KEY`，`session_id UUID NOT NULL UNIQUE` 外键，避免明文 session token 入库，并保证每个 session 只有一个当前 token。
- `assessment_answers`: 复合主键 `(session_id, step_key)`；`step_key` 限定为 `profile` / `body` / `activity`；`data JSONB` 便于按问卷版本演进；`version` 记录最近一次写入版本。相同步骤采用 upsert，而不是插入多条答案。
- `assessment_results`: `session_id UNIQUE` 保证每个 session 只有一个结果；BMI 用 `NUMERIC(4,1)`，热量为整数，预测日期可空；轨迹与输入快照用 JSONB，另存算法版本和创建时间。
- `subscriptions`: `session_id UNIQUE` 保证一个 session 对应一条模拟订阅记录；状态限制为 `inactive` / `active`。正式接入支付商时应另加支付事件表和 provider transaction 唯一键，本模拟支付无需伪造这些字段。

所有外键建议在删除匿名 user/session 时级联清理其 token、答案、结果和订阅。生产环境可为 token 增加过期时间字段；当前原型虽设置浏览器 cookie 时效，但数据库 token 尚无独立过期校验。

## Prisma 映射说明

字段采用 snake_case 存储，Prisma 模型用 `@map` / `@@map` 映射；UUID 由 `@db.Uuid` 表示，时间字段使用 `DateTime @db.Timestamptz(6)`，JSON 字段使用 `Json @db.JsonB`，答案用 `@@id([sessionId, stepKey])`。状态和步骤使用 PostgreSQL enum；迁移 SQL 为 session version 添加 `CHECK (version >= 0)`，业务层也会校验写入版本。

变更 schema 后需同步 `prisma/schema.prisma`、migration SQL 和 Mermaid 字段图，再通过 `npm run db:generate`、`npm run db:migrate` 与 `npm run typecheck` 验证。对已部署数据库不要直接重写历史 migration；应新增迁移并备份后再执行。

import { createApp } from "./app.ts";
import { startDevelopmentPostgres } from "./database.ts";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be an integer between 1 and 65535");

const database = await startDevelopmentPostgres();
const app = createApp({ databaseUrl: database?.databaseUrl ?? process.env.DATABASE_URL });
app.server.listen(port, host, () => {
  console.log(`健康测评 demo 已启动：http://${host}:${port}`);
  console.log(database ? "数据库：项目内持久化 PGlite（PostgreSQL 协议），使用 Prisma Client" : "数据库：DATABASE_URL 配置的 PostgreSQL，使用 Prisma Client");
});

let stopping = false;
async function stop(): Promise<void> {
  if (stopping) return;
  stopping = true;
  app.server.close(() => {
    void (async () => {
      await app.close();
      await database?.close();
      process.exit(0);
    })();
  });
}

process.on("SIGINT", stop);
process.on("SIGTERM", stop);

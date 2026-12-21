import { readFileSync, mkdirSync, readdirSync } from "node:fs";
import { createServer } from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const migrationsDirectory = join(root, "prisma", "migrations");

export type DevelopmentPostgres = {
  databaseUrl: string;
  close: () => Promise<void>;
};

export async function startDevelopmentPostgres(): Promise<DevelopmentPostgres | undefined> {
  if (process.env.DATABASE_URL) return undefined;
  const dataDir = join(root, "data", "pglite");
  mkdirSync(dataDir, { recursive: true });
  const database = new PGlite(dataDir);
  await database.waitReady;
  await database.exec(`CREATE TABLE IF NOT EXISTS "_local_migrations" (
    name TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`);
  const appliedRows = await database.query<{ name: string }>("SELECT name FROM _local_migrations");
  const applied = new Set(appliedRows.rows.map((row) => row.name));
  const existing = await database.query<{ users: string | null }>("SELECT to_regclass('public.users')::text AS users");
  // Adopt the original one-off local initialization from the first prototype.
  if (existing.rows[0]?.users && applied.size === 0) {
    await database.query("INSERT INTO _local_migrations (name) VALUES ($1)", ["20261221120000_init"]);
    applied.add("20261221120000_init");
  }
  const migrationNames = readdirSync(migrationsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort();
  for (const name of migrationNames) {
    if (applied.has(name)) continue;
    const sqlPath = join(migrationsDirectory, name, "migration.sql");
    await database.exec("BEGIN");
    try {
      await database.exec(readFileSync(sqlPath, "utf8"));
      await database.query("INSERT INTO _local_migrations (name) VALUES ($1)", [name]);
      await database.exec("COMMIT");
    } catch (error) {
      await database.exec("ROLLBACK");
      throw error;
    }
  }

  const port = Number(process.env.PGPORT ?? 55432);
  const host = process.env.PGHOST ?? "127.0.0.1";
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("PGPORT must be an integer between 1 and 65535");
  const socketServer = new PGLiteSocketServer({ db: database, port, host, maxConnections: 10 });
  await socketServer.start();
  return {
    databaseUrl: `postgresql://postgres:postgres@${host}:${port}/postgres?schema=public`,
    close: async () => {
      await socketServer.stop();
      await database.close();
    },
  };
}

export async function getFreeTcpPort(host = "127.0.0.1"): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, host, resolvePromise);
  });
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("Could not obtain a free TCP port");
  const port = address.port;
  await new Promise<void>((resolvePromise, reject) => server.close((error) => error ? reject(error) : resolvePromise()));
  return port;
}

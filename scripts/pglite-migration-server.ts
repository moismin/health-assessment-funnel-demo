import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";

const port = Number(process.env.PGPORT ?? 55433);
const database = new PGlite();
await database.waitReady;
const server = new PGLiteSocketServer({ db: database, port, host: "127.0.0.1", maxConnections: 10 });
await server.start();
console.log(`Temporary empty PGlite PostgreSQL server listening on 127.0.0.1:${port}`);

let closing = false;
async function close(): Promise<void> {
  if (closing) return;
  closing = true;
  await server.stop();
  await database.close();
  process.exit(0);
}
process.on("SIGINT", () => { void close(); });
process.on("SIGTERM", () => { void close(); });

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { startDevelopmentPostgres } from "../src/database.ts";

const database = await startDevelopmentPostgres();
if (database) {
  process.env.DATABASE_URL = database.databaseUrl;
  process.env.DIRECT_URL = database.databaseUrl;
}

const nextBin = fileURLToPath(new URL("../node_modules/next/dist/bin/next", import.meta.url));
const next = spawn(process.execPath, [nextBin, "dev"], {
  cwd: process.cwd(),
  env: process.env,
  stdio: "inherit",
});

let stopping = false;
async function shutdown(code = 0): Promise<void> {
  if (stopping) return;
  stopping = true;
  if (next.exitCode === null) next.kill();
  await database?.close();
  process.exit(code);
}

next.on("error", (error) => {
  console.error("Could not start Next.js development server:", error);
  void shutdown(1);
});
next.on("exit", (code) => { void shutdown(code ?? 1); });
process.on("SIGINT", () => { void shutdown(0); });
process.on("SIGTERM", () => { void shutdown(0); });

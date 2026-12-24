import { PrismaClient } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Store } from "../src/store.ts";
import { startDevelopmentPostgres } from "../src/database.ts";

/**
 * Opens the application Store for maintenance scripts.
 *
 * - When DATABASE_URL / DIRECT_URL are set (managed PostgreSQL), use the pg
 *   driver adapter so these scripts also work on machines whose proxy cannot
 *   route Prisma's native engine.
 * - Otherwise start the same persistent local PGlite database used by
 *   `npm run dev`, applying any pending migrations first.
 */
export async function openStore(): Promise<{ store: Store; close: () => Promise<void> }> {
  const connectionString = process.env.DIRECT_URL ?? process.env.DATABASE_URL;
  if (connectionString) {
    const client = new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
    const store = new Store(undefined, client);
    return { store, close: async () => { await store.close(); } };
  }
  const database = await startDevelopmentPostgres();
  if (!database) throw new Error("No database configuration found");
  const store = new Store(database.databaseUrl);
  return {
    store,
    close: async () => {
      await store.close();
      await database.close();
    },
  };
}

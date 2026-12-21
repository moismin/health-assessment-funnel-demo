import { Store } from "./store.ts";

const globalForStore = globalThis as typeof globalThis & { assessmentStore?: Store };

export function getStore(): Store {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is required by the Next.js server. Use `npm run dev` for the local PGlite-backed development server, or configure PostgreSQL for deployment.");
  }
  if (!globalForStore.assessmentStore) globalForStore.assessmentStore = new Store(process.env.DATABASE_URL);
  return globalForStore.assessmentStore;
}

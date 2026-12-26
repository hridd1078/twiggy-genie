import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// Next.js reloads files while you develop. Keeping the pool on globalThis
// stops every reload from opening a fresh set of database connections.
const store = globalThis as unknown as { pool?: Pool };
store.pool ??= new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });

export const db = drizzle(store.pool, { schema });
export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];


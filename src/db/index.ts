import { neon } from "@neondatabase/serverless";
import { drizzle, type NeonHttpDatabase } from "drizzle-orm/neon-http";
import * as schema from "./schema";

export { closeRlsPool, withRlsContext, type RlsContext, type RlsDb } from "./rls";

let cachedDb: NeonHttpDatabase<typeof schema> | undefined;

export function getDb(): NeonHttpDatabase<typeof schema> {
  if (cachedDb) return cachedDb;
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL is not configured");
  }
  const client = neon(databaseUrl);
  cachedDb = drizzle(client, { schema });
  return cachedDb;
}

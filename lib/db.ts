import { Pool, type PoolClient, type QueryResultRow } from "pg";

const database = globalThis as typeof globalThis & { whisperPool?: Pool };

function pool() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing");
  database.whisperPool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: process.env.VERCEL ? 3 : 10,
    connectionTimeoutMillis: 6000,
    idleTimeoutMillis: 10000,
    statement_timeout: 8000,
  });
  return database.whisperPool;
}

export function query<T extends QueryResultRow>(sql: string, params: unknown[] = []) {
  return pool().query<T>(sql, params);
}

export async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

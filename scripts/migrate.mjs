import { readdir, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import pg from "pg";

if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL in .env first.");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 1 });
const client = await pool.connect();
try {
  await client.query("BEGIN");
  await client.query("SELECT pg_advisory_xact_lock(56743621)");
  await client.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name text PRIMARY KEY, sha256 text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now()
  )`);
  const dir = new URL("../db/migrations/", import.meta.url);
  const files = (await readdir(dir)).filter(file => /^\d+_.+\.sql$/.test(file)).sort();
  for (const file of files) {
    const sql = await readFile(new URL(file, dir), "utf8");
    const sha = createHash("sha256").update(sql).digest("hex");
    const previous = await client.query("SELECT sha256 FROM schema_migrations WHERE name = $1", [file]);
    if (previous.rowCount) {
      if (previous.rows[0].sha256 !== sha) throw new Error(`Applied migration was changed: ${file}`);
      continue;
    }
    await client.query(sql);
    await client.query("INSERT INTO schema_migrations (name, sha256) VALUES ($1, $2)", [file, sha]);
    console.log("Applied", file);
  }
  await client.query("COMMIT");
  console.log("Database is ready.");
} catch (error) {
  await client.query("ROLLBACK");
  throw error;
} finally {
  client.release();
  await pool.end();
}

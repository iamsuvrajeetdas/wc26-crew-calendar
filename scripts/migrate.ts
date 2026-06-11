// Run SQL migrations against the Supabase Postgres directly.
// Uses the session pooler (IPv4-friendly). Reads .env.local via bun --env-file
// or plain env vars.
//
// Run: bun --env-file=.env.local scripts/migrate.ts

import { readFileSync, readdirSync } from "node:fs";
import { Client } from "pg";

const PROJECT_REF = "xytdqrdiekwpdngdsfxt";
const password = process.env.SUPABASE_DB_PASSWORD;

async function connect(): Promise<Client> {
  if (!password) throw new Error("SUPABASE_DB_PASSWORD not set");
  // Try session pooler first (works on IPv4-only networks), then direct.
  const candidates = [
    `postgresql://postgres.${PROJECT_REF}:${encodeURIComponent(password)}@aws-1-ap-south-1.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres.${PROJECT_REF}:${encodeURIComponent(password)}@aws-0-ap-south-1.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres.${PROJECT_REF}:${encodeURIComponent(password)}@aws-1-us-east-1.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres.${PROJECT_REF}:${encodeURIComponent(password)}@aws-0-us-east-1.pooler.supabase.com:5432/postgres`,
    `postgresql://postgres:${encodeURIComponent(password)}@db.${PROJECT_REF}.supabase.co:5432/postgres`,
  ];
  let lastErr: unknown;
  for (const cs of candidates) {
    const client = new Client({ connectionString: cs, ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 8000 });
    try {
      await client.connect();
      console.log(`connected via ${cs.split("@")[1].split(":")[0]}`);
      return client;
    } catch (e) {
      lastErr = e;
      await client.end().catch(() => {});
    }
  }
  throw lastErr;
}

async function main() {
  const client = await connect();
  const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
  for (const f of files) {
    console.log(`applying ${f}...`);
    await client.query(readFileSync(`supabase/migrations/${f}`, "utf8"));
  }
  const r = await client.query(
    "select table_name from information_schema.tables where table_schema='public' order by 1",
  );
  console.log("tables:", r.rows.map((x: { table_name: string }) => x.table_name).join(", "));
  await client.end();
}

main().catch((e) => {
  console.error("MIGRATE FAILED:", e?.message ?? e);
  process.exit(1);
});

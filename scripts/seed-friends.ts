// Seed the crew list: bun --env-file=.env.local scripts/seed-friends.ts Name1 Name2 ...
import { Client } from "pg";
import { randomBytes } from "node:crypto";
const names = process.argv.slice(2);
if (!names.length) { console.error("usage: bun scripts/seed-friends.ts Name1 Name2 ..."); process.exit(1); }
const c = new Client({ connectionString: `postgresql://postgres:${encodeURIComponent(process.env.SUPABASE_DB_PASSWORD!)}@db.xytdqrdiekwpdngdsfxt.supabase.co:5432/postgres`, ssl: { rejectUnauthorized: false } });
await c.connect();
for (const n of names) {
  await c.query(`insert into friends (display_name, invite_token) values ($1,$2) on conflict (display_name) do nothing`, [n, randomBytes(16).toString("hex")]);
}
const r = await c.query("select display_name, claimed_at is not null as claimed from friends order by display_name");
console.log(r.rows.map((x: {display_name: string; claimed: boolean}) => `${x.display_name}${x.claimed ? " (claimed)" : ""}`).join(", "));
await c.end();

# Operations Runbook

Everything you need to run WC26 Crew Calendar in production. These are the
non-obvious tasks — the ones that bite if you forget them. For the surface see
[reference.md](reference.md); for how it works see [architecture.md](architecture.md).

Live URLs: **https://wakacal.vercel.app** and **https://wc26crew.vercel.app**
(same Vercel deployment, two aliases). Admin: `/admin?t=<ADMIN_TOKEN>`.

---

## How to deploy

The single most important rule: **the git commit author must be
`iamsuvrajeetdas@gmail.com`.** A different author makes Vercel silently reject the
deploy ("Git author … must have access to team GTLINK") — no error, the deploy
just doesn't take effect.

```bash
git config user.email iamsuvrajeetdas@gmail.com   # one-time per clone; verify it stuck
git add <files> && git commit -m "…"
git push origin main
export VERCEL_TOKEN=$(grep -E '^VERCEL_TOKEN=' .env.local | cut -d= -f2- | tr -d '"')
bunx vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN"
```

**Verify:** the CLI prints `Aliased https://wakacal.vercel.app` and
`readyState: READY`. Then `curl -s -o /dev/null -w "%{http_code}\n"
https://wakacal.vercel.app/` should be `200`.

**Troubleshooting:** deploy "didn't take effect"? Check the commit author
(`git log -1 --format='%ae'`) — if it's not `iamsuvrajeetdas@gmail.com`, amend
(`git commit --amend --reset-author`) and redeploy.

---

## How to re-mint the Google OAuth token

The whole calendar sync depends on `GOOGLE_REFRESH_TOKEN`. It only stays valid
while the OAuth app is **"In production"** (Google Cloud → Auth Platform →
Audience). In "Testing" status, refresh tokens expire after 7 days.

To rotate the token (after a leak, or if a testing-era token is about to expire):

```bash
bun run scripts/remint-google-token.mjs    # reads client id/secret from .env.local
```

1. It opens a Google consent page on `localhost:8765`. Pick the **same Google
   account** that owns the crew calendars. Click through "unverified app" if shown
   (it's your own app). Click **Allow**.
2. It writes the fresh token into `.env.local`.
3. Push the new token to Vercel and redeploy:

```bash
source .env.local
bunx vercel@latest env rm GOOGLE_REFRESH_TOKEN production --yes --token "$VERCEL_TOKEN"
printf '%s' "$GOOGLE_REFRESH_TOKEN" | bunx vercel@latest env add GOOGLE_REFRESH_TOKEN production --token "$VERCEL_TOKEN"
bunx vercel@latest deploy --prod --yes --token "$VERCEL_TOKEN"
```

**Verify:** a fresh access token can be minted (proves the token works):

```bash
source .env.local
curl -s -X POST https://oauth2.googleapis.com/token \
  --data-urlencode "client_id=$GOOGLE_CLIENT_ID" \
  --data-urlencode "client_secret=$GOOGLE_CLIENT_SECRET" \
  --data-urlencode "refresh_token=$GOOGLE_REFRESH_TOKEN" \
  --data-urlencode "grant_type=refresh_token" | grep -q access_token && echo ALIVE
```

**Never** click "Back to testing" in the Google Auth Platform console — it
re-arms the 7-day expiry.

---

## How to run a database migration

Migrations are additive SQL files in `supabase/migrations/`. Convention:
`alter table … add column if not exists …` (idempotent). `psql` is not installed
locally and there's no connection string in env, so apply one of two ways:

**Option A — Supabase SQL editor (safest):** paste the SQL at
`https://supabase.com/dashboard/project/xytdqrdiekwpdngdsfxt/sql/new` and run.

**Option B — direct connection (programmatic):** a throwaway `postgres.js` client
against `db.xytdqrdiekwpdngdsfxt.supabase.co:5432` (user `postgres`, the DB
password, `ssl: "require"`). The `evangelist_at` migration was applied this way.

**Always make new columns migration-safe in code:** read them inside a `try` /
error-tolerant query so a deploy that lands *before* the column exists degrades
gracefully instead of 500-ing. (See `/api/friends` reading `evangelist_at`.)

---

## How to manage the crew (admin panel)

Open `/admin?t=<ADMIN_TOKEN>` (token in `.env.local`). It shows the verdict,
per-source freshness, the daily write quota, and the crew. Per member:

- **Induct / 🏆 in** — add to the Hall of Fame (after verifying their tagged
  story). Ranked by induction order; `#1` is permanent.
- **evict** — deletes the friend, their picks/follows/mappings, AND their Google
  calendar (no orphans). Use it to remove stray/test names.
- **Broadcast** (top of the panel) — types a message that lands as a synthetic
  event in every crew calendar in ~2 minutes (notifications fire at event time).

All admin POST actions also work via curl with `x-admin-token`.

---

## How to check health

```bash
curl -s https://wakacal.vercel.app/api/health | jq
# {status:"OK", lastTickAgeS:42, writesToday:…, budget:…, matches:104}
```

- `status: OK` = a tick landed in the last 15 min. `DEGRADED`/`COLD` = the pinger
  is behind or dead.
- The admin panel renders the same verdict plus per-source recency.

---

## The cron pinger

The 1-minute pinger at **cron-job.org (job `7795756`)** drives every tick. A
GitHub Actions backup (`.github/workflows/pinger.yml`, ~5 min) covers gaps.

**Pinger dead (no ticks for 15 min):** cron-job.org free tier auto-disables a job
after repeated failures. Re-enable it in the cron-job.org dashboard. The GitHub
Actions backup keeps the lights on (slower) meanwhile.

---

## Degradation runbook (it fails soft by design)

| Symptom | What's happening | Fix |
|---------|------------------|-----|
| Live scores stale, events still there | ESPN adapter degraded → last-known-good | Fix the adapter against a fresh tape; flip `adapter_health.espn` back on. |
| Calendar sync stopped (401s) | Refresh token dead | Re-mint (above), push to Vercel, redeploy. |
| No ticks for 15 min | Pinger auto-disabled | Re-enable cron-job.org job `7795756`. |
| 403 "usage limits" on writes | Daily Google write budget hit | Cadence auto-degrades 2→5 min at 50% budget; if prolonged, wait 24h. |
| Done page white-screens | Was a bad-token crash | Fixed — bad tokens now show "this link isn't valid". |
| Account flagged/suspended | Google blast radius | Stand-up the backup account, re-create calendars; `.ics` links keep working meanwhile. |

---

## Local development

```bash
bun install
bun run dev          # uses .env.local (connects to the SAME prod Supabase)
bunx tsc --noEmit    # typecheck
bunx vitest run      # 83 tests
```

Heads-up: local dev hits the **production** Supabase, so a local claim creates a
real crew row. Use a clearly-test name and evict it via admin afterward, or set
`DRY_RUN` to avoid calendar writes.

## Related
- [reference.md](reference.md) · [architecture.md](architecture.md)

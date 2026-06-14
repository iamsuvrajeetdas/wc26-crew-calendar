# Reference

Complete, factual surface of WC26 Crew Calendar: environment variables, API
routes, config constants, database tables, and schedules. For *why* it's built
this way see [architecture.md](architecture.md); for *how to operate it* see
[operations.md](operations.md).

## Environment variables

All live in Vercel project env (Production) and `.env.local` for local runs.
Never committed (`.env.local` is gitignored).

| Variable | Used by | Purpose |
|----------|---------|---------|
| `SUPABASE_URL` | everything (`lib/db.ts`) | Supabase project URL (`https://xytdqrdiekwpdngdsfxt.supabase.co`). |
| `SUPABASE_SERVICE_ROLE_KEY` | server only | Full-access Postgres key. Server-side only — never shipped to the client. |
| `GOOGLE_CLIENT_ID` | `lib/gcal.ts`, calendar | OAuth client id of the "Fifa" Desktop client. |
| `GOOGLE_CLIENT_SECRET` | `lib/gcal.ts` | OAuth client secret (ends `LRpU`). |
| `GOOGLE_REFRESH_TOKEN` | `lib/gcal.ts` | Long-lived token for the single app Google account. Non-expiring while the OAuth app is "In production". |
| `FD_API_KEY` | `lib/sources` (football-data.org) | Free-tier key. Terminal authority for fixtures/scores/bracket. |
| `ANTHROPIC_API_KEY` | `lib/buzz-ai.ts`, `lib/insight.ts` | Claude Haiku for the daily digest's curated talking points + insight. |
| `CRON_SECRET` | `/api/cron/sync` | Shared secret the pinger sends (`?secret=` or `x-cron-secret`). Rejects unauthorized ticks. |
| `ADMIN_TOKEN` | `/api/admin` | Auth for the admin panel (`?t=` or `x-admin-token`). |
| `CREW_TZ` | `lib/crewtz.ts` | Fallback timezone when a friend's tz is unknown. Default `Asia/Kolkata`. |
| `DRY_RUN` | engine | If set, the engine uses `DryRunWriter` (no real calendar writes). |
| `VERCEL_TOKEN` | deploy only (`.env.local`) | CLI deploy token. Local only; not needed at runtime. |

## API routes

All under `app/api/`. Next.js 15 App Router route handlers.

| Route | Method | Auth | Purpose |
|-------|--------|------|---------|
| `/api/claim` | POST | none | Type-your-name join. Body `{name, tz}`. `422` if name < 2 chars, `409` if name taken (unless the device cookie proves it's you), else creates the friend + provisions their calendar, returns `{token}`. Enforces the real cap `MAX_FRIENDS`. |
| `/api/picker?token=&tz=` | GET | token | Returns the fixture set + the friend's current picks/follows for the pick page. `403` on a bad token. |
| `/api/picks` | POST | token (in body) | Saves picks + follows (desired-state). Provisions the Google calendar and writes every event before responding, so the done page can say "I see it." `maxDuration = 300` (the heaviest user-facing path). |
| `/api/done?token=` | GET | token | Done-page data: name, `calendarReady`, `calendarId`, `nextPick`, counts. `403` on a bad token (the page renders a friendly "invalid link" state). |
| `/api/friends` | GET | none | Public guestbook: `{cap: DISPLAY_CAP, friends:[{name,claimed,charm}], hallOfFame:[{name}]}`. Migration-safe (Hall of Fame degrades to empty if the column is absent). |
| `/api/ics/[token]` | GET | token | Per-friend calendar feed. Default = subscribable (`webcal://` for Apple Calendar) with `VALARM` reminders (-1h + kickoff). `?dl=1` forces a download. `force-dynamic`. `404` on bad token. |
| `/api/scoreboard` | GET | none | Homepage live strip + next match. `force-dynamic` (always fresh). |
| `/api/admin?t=` | GET / POST | admin token | GET: verdict (OK/DEGRADED/DOWN/COLD), per-source recency, quota, crew (with charm + evangelist + event counts). POST actions: `broadcast` (synthetic event to all calendars), `remove` (evict friend + delete their calendar), `induct`/`uninduct` (Hall of Fame). |
| `/api/cron/sync?secret=` | GET | cron secret | The minute tick. Validates secret + claims the global lease in-path (<1s), responds 200, does ALL work in `after()`. `maxDuration = 300`. |
| `/api/health` | GET | none | `{status, lastTickAgeS, writesToday, budget, matches, ts}`. `OK` < 900s since last tick, else `DEGRADED`/`COLD`. |

## Config constants (`lib/config.ts`)

| Constant | Value | Meaning |
|----------|-------|---------|
| `MAX_FRIENDS` | `50` | Real backend cap. The only number `/api/claim` enforces. |
| `DISPLAY_CAP` | `35` | Shown on the invite page ("N/35 · X slots left"). Scarcity display; bump to scale the visible cap. |
| `FOUNDER_IG` | `iwokeupandchoseviolenc3` | Hall of Fame host handle (the tag target). |
| `FOUNDER_IG_URL` | instagram.com/iwokeupandchoseviolenc3 | Link used in the creator-loop CTA. |

Other rendered constants: `DIGEST_HOUR_UTC = 4`, `DIGEST_MIN_UTC = 30` (`lib/digest.ts`, = 10:00 IST). Charm palette: 25 distinct emoji (`lib/charms.ts`) — the founding 25 by `claimed_at` rank get a gold chip; rank 26+ are plain.

## Database tables (`supabase/migrations/`)

`001_schema.sql` is the base; later files are additive (`alter table ... add column if not exists`).

| Table | Key columns | Notes |
|-------|-------------|-------|
| `matches` | `id` (fd.org), `espn_event_id`, `state`, `kickoff_utc`, `stage`, `home/away_code`, `*_placeholder`, `score`, `clock`, `lineups`, `scorers`, `venue`, `city`, `fetched_at_utc` | The fixture set + live state. Placeholder codes ("2A", "W49") for unresolved knockouts. |
| `friends` | `id`, `display_name` (unique), `invite_token` (unique), `claimed_at`, `calendar_id`, `timezone`, `evangelist_at` | One row per crew member. `timezone` (002), `evangelist_at` = Hall of Fame induction time (002_evangelist). |
| `picks` | `(friend_id, match_id)` | Matches a friend explicitly picked. |
| `follows` | `(friend_id, team_code)` | Teams a friend follows (auto-adds their group + knockout matches). |
| `event_mappings` | `(match_id, friend_id, event_kind)`, `google_event_id`, `last_synced_hash` | Idempotency keystone. Render hash → skip unchanged. |
| `sync_log` | `source`, `ok`, `detail`, `created_at` | Observability + the once-a-day digest guard + dead-man detection. |
| `shard_leases` | `shard_id`, `holder`, `lease_expires_at` | One-tick-at-a-time lease via `try_claim_shard()` RPC. |
| `quota_days` | `day_utc`, `writes`, `budget` | Daily Google write budget; drives the 2→5-min cadence auto-degrade. |
| `adapter_health` | `source`, `enabled`, `last_ok_at` | Per-source kill switch (espn/fdorg). |

## Schedules

| Job | Cadence | Trigger |
|-----|---------|---------|
| Sync tick | every 1 min | cron-job.org job `7795756` → `GET /api/cron/sync` (+ GitHub Actions `pinger.yml` backup ~5 min) |
| Fixture refresh (fd.org) | every ~3h, or fast-path after fresh finals | inside the tick (`fixtureRefreshDue`) |
| Daily digest | 04:30 UTC (10:00 IST) once/day | inside the tick (`digestDue`) |
| Live-title cadence | every 2 min during play | engine; auto-degrades to 5 min at 50% of the daily write budget |

## Related
- [architecture.md](architecture.md) — how the pieces fit and why
- [operations.md](operations.md) — deploy, OAuth re-mint, migrations, admin

# WC26 Crew Calendar

World Cup 2026 matches in your friends' Google Calendars — lineups in the description before kickoff, live score in the event title, results after. $0 stack, zero installs, zero friend OAuth. Retires July 19, 2026.

Live: **https://wakacal.vercel.app** (= wc26crew.vercel.app).

## How it works

```mermaid
flowchart LR
  E[ESPN: scores + lineups] --> T[Sync engine tick every minute]
  F[football-data.org: fixtures] --> T
  X[Cron pinger] --> T
  T --> DB[(Supabase: state)]
  T --> R[Render titles + descriptions]
  R --> G[Google Calendar API: patch events]
  G --> Fr[Friends' calendars]
```

## Documentation

| Doc | For |
|-----|-----|
| [docs/architecture.md](docs/architecture.md) | How it works and why — the engine tick, server-owned calendars, idempotency, data sources |
| [docs/operations.md](docs/operations.md) | Running it — deploy, OAuth re-mint, DB migrations, admin (induct/evict/broadcast), the cron pinger, degradation runbook |
| [docs/reference.md](docs/reference.md) | The surface — env vars, API routes, config constants, DB tables, schedules |

The rest of this file is the original build contract and spike log (historical).

**Build contract:** `~/.gstack/projects/NEWPro/suvrajeet-wc26-design-20260612-003950.md` (APPROVED via /autoplan, 44 logged decisions). Rendered-string templates in `lib/render.ts` are **frozen hash inputs** — changing one re-patches every event on every calendar. Test plan: `~/.gstack/projects/NEWPro/suvrajeet-wc26-test-plan-20260612.md`.

## Ship policy (decision #10/#38 — do not reorder)

**A ships and friends are onboarded before any live-layer work beyond the spikes.** Live titles slipping costs nothing; milestone A slipping costs group-stage matches.

Anchors: **June 13** A live with invites · **June 16** admin/venue/ICS · **June 17** live layer (spike-gated) · **June 26** knockout logic (knockouts start June 28).

## Build order

1. ~~Scaffold + core modules + tests~~ ✅ (54 tests green)
2. **Spikes (parallel, human-in-loop — see below)** ⟵ YOU ARE HERE
3. Reconciler + sync route wiring (engine: window → lease drain → adapters → state machine → render → patch fan-out)
4. Supabase project + migrations + calendar pre-creation
5. ~~Frontend: name-claim, picker, done/onboarding~~ ✅ (verified live in browser, real funnel walk)
6. Live layer behind flags; alerts behind `ALERTS_ENABLED` (calendar-only synthetic events, decision #42)

## Spikes (run before engine wiring)

### Hour-1: propagation (EXISTENTIAL — needs a phone)
`bun scripts/spike-propagation.ts` — full protocol in the file header. Locked phone, backgrounded app, per-platform p50/p95. **Kill criteria (locked-phone numbers):** <5 min → build everything · 15–60 min → cut live titles + goal alerts, keep lineups/post-match · worse → ship picker over ICS.
Also tests: (b) do late-created events fire subscriber notifications at all (P1 gate for alerts, decision #42); (c) deletion residue.

### Hour-1.5: data — ✅ COMPLETE (2026-06-12, run against the live tournament)
- **ESPN** slug `fifa.world` → 200, zod OK. Live clock vocabulary captured: `45'+4'` (stoppage), `STATUS_HALFTIME`, `STATUS_SECOND_HALF`, `STATUS_SCHEDULED` (parser handles all; unparseable → "LIVE" fallback).
- **Lineups CONFIRMED on ESPN summary:** `rosters[]` 26 players/team, `starter: true` ×11, position abbreviations, `formationPlace`. `keyEvents[]` = scorer source. Header echoes event id (id-mismatch guard works).
- **fd.org free tier serves WC2026:** 104/104 matches, zod OK, `tla` FIFA codes included. Stages: GROUP_STAGE 72 / LAST_32 16 / LAST_16 8 / QUARTER_FINALS 4 / SEMI_FINALS 2 / THIRD_PLACE 1 / FINAL 1. **No venue on free tier** → venue/city come from ESPN (plan E2 source swap). **Knockout placeholders are null names** → slot labels come from ESPN abbreviations ("2A", "1B"…), already in our pinned title format.
- **Crosswalk 104/104, zero manual fixes** (`bun scripts/build-crosswalk.ts` → `fixtures/crosswalk.json`): 72 by team pair, 32 knockouts by unique kickoff time. Bonus discovered: ESPN carries US broadcasters (FOX/Peacock) per match — deferred TODO E6 (TV info) is revivable for free.
- Tapes: `fixtures/fdorg-2026-06-11.json`, `fixtures/espn-scoreboard-2026-06-11.json`, `fixtures/espn-summary-760415.json` (MEX–RSA live), `fixtures/crosswalk.json`.

### Write soak
During the first live window after wiring: count writes/hour, set `quota_days.budget` empirically (placeholder 8000).

## Human setup checklist (can't be automated)

1. Create a **dedicated** Google account for the app (blast-radius isolation).
2. Google Cloud: project → enable Calendar API → OAuth client (Desktop) → consent screen **"In production"** (unverified OK — Testing mode kills refresh tokens after 7 days).
3. `bun scripts/oauth-bootstrap.ts` → `GOOGLE_REFRESH_TOKEN` into `.env.local` + Vercel.
4. football-data.org free API key → `FD_API_KEY`.
5. Supabase free project → run `supabase/migrations/001_schema.sql` → keys into env.
6. cron-job.org account: 1-min job → `GET /api/cron/sync?secret=$CRON_SECRET` (note: free tier auto-disables failing jobs — runbook below).
7. GitHub repo + Vercel import (Hobby) — env vars from `.env.example`.
8. Seed `friends.display_name` with your ≤25 names; run `scripts/precreate-calendars.ts` (build step 4) BEFORE posting the invite link.
9. Group-chat demand post (decision #13) before invites.

## Runbooks

- **ESPN breaks** (zod flips `adapter_health.espn`): events keep last-known-good + staleness footer tells the truth. Fix adapter against new tape; flag back on.
- **Token dead (401):** re-run `scripts/oauth-bootstrap.ts`, update Vercel env.
- **Pinger dead (no ticks 15 min):** cron-job.org dashboard → re-enable job (free tier auto-disables after repeated failures).
- **Daily write lockout (403 "usage limits"):** flags off (`LIVE_TITLES_ENABLED=0`, `ALERTS_ENABLED=0`), wait 24h; if prolonged, standby account: re-create calendars, re-share links (ICS links keep working meanwhile).
- **Account flagged/suspended:** standby account + ICS fallback (already on invite page).

## Env (`.env.example`)

See `.env.example`. All secrets in Vercel env, never committed.

## The two user taste decisions (do not re-litigate — decisions #42/#43)

- Alerts = **calendar-only synthetic events** (no chat bot). If the spike says late-created events don't notify → goal alerts are cut, not rerouted.
- Live title cadence = **2 minutes**. The 50%-budget auto-degrade (2→5 min) in `lib/quota.ts` is the load-bearing guard.

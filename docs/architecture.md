# Architecture

How WC26 Crew Calendar works, and why it's built this way. For the factual
surface (routes, env, tables) see [reference.md](reference.md).

## The one-sentence model

Friends type their name on a web page and get a personal Google Calendar that
fills itself — fixtures, lineups, live scores, results, knockouts — with **zero
app, zero login, zero friend OAuth**. A single server account owns every
calendar; friends just *subscribe* to a public link.

## Why server-owned calendars (the core bet)

The problem: making each friend OAuth into Google to write to their own calendar
is a brutal funnel. Most people bounce at the consent screen.

The approach: the app holds **one** Google account (with one refresh token). It
creates **one calendar per friend**, sets that calendar public-readable, and
hands the friend a subscribe link:

- **Google users** → `calendar.google.com/...?cid=<calendarId>` (one tap, "Add this calendar").
- **Apple Calendar users** → `webcal://.../api/ics/<token>` (one tap, native subscription with reminders baked in).

The friend never authenticates. The server writes; their client syncs.

**Trade-off:** the friend's calendar client refreshes a *subscribed* calendar on
its own schedule (Google: minutes; Apple: slower). So the live score in an event
title lags the server. That latency was the project's existential spike — it came
back acceptable, so live titles stayed in. The validated wow turned out to be the
quiet part anyway: "it's in my calendar, I picked once, I forget about it."

## Two data sources, two trust levels

```
  football-data.org (free tier)        ESPN (unofficial JSON)
  ── TERMINAL AUTHORITY ──             ── TRANSIENT LAYER ──
  fixtures, kickoff times,             live clock + score,
  final scores, bracket,              lineups, scorers,
  FIFA team codes                      venue/city, news
        │                                     │
        └──────────  crosswalk.json  ─────────┘
              (fd.org match id ↔ ESPN event id)
```

- **football-data.org** is the source of truth: the 104-match schedule, the
  bracket, official scores. Free tier has no venue → ESPN fills that.
- **ESPN** is the fast, rich, *unofficial* layer for anything live. It can change
  vocabulary or break without notice, so every parse is defensive: a zod failure
  or a surprise degrades to last-known-good and never throws. `adapter_health`
  is the per-source kill switch.

The crosswalk (built once, 104/104, zero manual fixes) lets the two line up.

## The tick: how everything stays current

A 1-minute pinger drives the whole system. There is no always-on server — every
tick is a stateless HTTP request.

```
  cron-job.org (1/min) ──┐
                         ├─► GET /api/cron/sync?secret=…
  GitHub Actions (~5min)─┘        │
                                  ▼
                    validate secret + claim global lease  (in-path, <1s)
                                  │  try_claim_shard() — one tick at a time
                                  ▼
                          respond 200 immediately
                                  │
                                  ▼  next/server after()  (survives past the response)
            ┌─────────────────────────────────────────────────┐
            │ digestDue?       → send the 10am digest          │
            │ fixtureRefreshDue? → pull fd.org (~3h / fast)    │
            │ backfillFinals   → retro-enrich finished matches │
            │ bracket resolved? → reconcile knockout names     │
            │ runTick          → the live loop (below)         │
            └─────────────────────────────────────────────────┘
```

**Why `after()`:** Vercel keeps the function alive after the response. The pinger
sees a fast 200 and never times out, no matter how heavy the tick. (Before this,
heavy 3-hourly ticks tripped cron-job.org's 30s timeout and auto-disabled the
job.)

**Why the lease:** overlapping pingers (cron-job.org + GitHub Actions) must not
double-run. `try_claim_shard('global-tick', …)` is a single atomic conditional
`UPDATE … RETURNING` — exactly one holder wins per window.

### runTick (the live loop)

```
  window open? ─► ESPN snapshot (1 scoreboard call covers all live) ─►
  state machine (whitelisted transitions only) ─►
  per-friend render ─► GcalWriter fan-out
```

- **State machine:** scheduled → lineups → live → extra_time → penalties → final,
  plus postponed/abandoned. Only whitelisted transitions apply, so a flaky ESPN
  blip can't move a finished match backwards.
- **Render is split:** the title + color are shared across friends (one render);
  the description is per-friend because kickoff time is shown in *their* timezone.
- **GcalWriter fan-out:** writes each friend's event.

## Idempotency: the keystone

The tick runs every minute forever, so writes must be safe to repeat.

`event_mappings (match_id, friend_id, event_kind)` stores the Google event id and
a **render hash** (title + description + colorId). On each tick: compute the hash,
compare to `last_synced_hash`. Unchanged → skip the API call entirely. Changed →
patch. A stale-write guard (`fetched_at`) stops an old snapshot from overwriting a
newer one.

This is what keeps the daily Google write budget survivable: most ticks write
nothing because nothing changed.

## Per-friend timezone

At claim, the browser's `Intl.DateTimeFormat().resolvedOptions().timeZone` is
captured into `friends.timezone`. Every kickoff renders in that zone (fallback
`CREW_TZ`). A friend in London and one in Mumbai see the same match at their own
local time, from the same shared match row.

## The daily digest

Once a day at 04:30 UTC (10:00 IST), fired from inside the tick (not a Vercel
cron, which is daily-only on Hobby and unreliable). It assembles: today's
fixtures (per-tz), the last 3 results, an AI "insight of the day", 2 ESPN
headlines, and "on the ground" talking points — Claude Haiku curates Google News
into original one-liners (no copied article text). `digestDue` guards it to
once/day via `sync_log`.

## Knockouts for everyone

All 32 knockout matches are auto-added to every calendar from day one, with
human-readable placeholder slots ("Group A winner vs best 3rd"). As the bracket
resolves on fd.org, the reconciler rewrites the names in place — no re-subscribe,
the events just update.

## The growth layer (creator loop)

After someone sets up their calendar, the done page offers a simple share +
the **Hall of Fame**: post a story, tag the founder, get inducted (ranked by who
posted first, `#1` permanent). Induction is honor-system via the admin panel
(`evangelist_at`). The reward (early access to the next tracker) is revealed only
in the add-to-calendar phase, not to cold visitors. See the design doc in
`~/.gstack/projects/` for the full rationale.

## Stack & constraints

Next.js 15 (App Router) · Vercel Hobby · Supabase Postgres · bun · vitest. Total
cost: $0. Everything degrades rather than breaks: bad ESPN → last-known-good;
write lockout → cadence degrade then flags off; dead pinger → 15-min dead-man
detection. Retires July 19, 2026 (the survival question — generalize the engine
to the next series — is in the CEO review, deferred).

## Related
- [reference.md](reference.md) — every route, env var, table
- [operations.md](operations.md) — running it: deploy, OAuth, migrations, admin

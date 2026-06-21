// Minute tick — hit by cron-job.org (1-min) with GitHub Actions backup.
// Contract: validate secret + claim the lease in-path (<1s), respond 200
// IMMEDIATELY, then do ALL real work in after() — Vercel keeps the function
// alive post-response. This makes the tick immune to the pinger's 30s
// timeout regardless of matchday load (the 30s timeouts were tripping
// cron-job.org failure emails on every heavy 3-hourly tick).
// Engine errors are logged to sync_log (ok:false) — the daily digest and the
// 15-min dead-man cover detection; non-200 still fires for auth/transport.

import { NextRequest, NextResponse } from "next/server";
import { after } from "next/server";
import { runTick, DryRunWriter } from "@/lib/engine";
import { SupabaseStorage, supabase } from "@/lib/db";
import { EspnSource } from "@/lib/sources/espn-source";
import { GcalWriter, hasGoogleCreds } from "@/lib/gcal";
import { LEASE_TTL_MS } from "@/lib/lease";
import { fixtureRefreshDue, refreshFixturesFromFd } from "@/lib/fixtures";
import { digestDue } from "@/lib/digest";
import { FLAGS } from "@/lib/flags";

export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret") ?? req.nextUrl.searchParams.get("secret");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const sb = supabase();

  // Tick-level lease: overlapping pingers — one tick at a time.
  const holder = `tick-${Math.random().toString(36).slice(2, 10)}`;
  let claimed: unknown = null;
  try {
    const res = await sb.rpc("try_claim_shard", {
      p_shard: "global-tick",
      p_holder: holder,
      p_ttl: `${Math.floor(LEASE_TTL_MS / 1000)} seconds`,
    });
    claimed = res.data;
  } catch (e) {
    return NextResponse.json({ ok: false, error: String(e).slice(0, 200) }, { status: 500 });
  }
  if (!claimed) {
    return NextResponse.json({ ok: true, skipped: "lease held" });
  }

  // All real work happens post-response; the pinger sees a fast 200.
  after(async () => {
    try {
      // Daily morning digest (once/day at ~08:00 IST), independent of refresh.
      if (await digestDue(sb, Date.now())) {
        const { sendDigest } = await import("@/lib/digest");
        await sendDigest(sb, Date.now()).catch(() => {});
      }
      // Fixture refresh (fd.org, terminal authority): every ~3h, or fast-path
      // after fresh finals / stuck matches.
      let refresh: { placeholdersResolved?: number } | { skipped: string } | null = null;
      if (await fixtureRefreshDue(sb, Date.now())) {
        refresh = await refreshFixturesFromFd(sb, Date.now());

        if (FLAGS.scenarios()) {
          const { syncScenarios } = await import("@/lib/scenarios");
          await syncScenarios(sb).catch(() => {});
        }
        const { backfillFinals } = await import("@/lib/enrich");
        const enriched = await backfillFinals(sb, Date.now()).catch(() => 0);
        if (enriched > 0 || (refresh && "placeholdersResolved" in refresh && (refresh.placeholdersResolved ?? 0) > 0)) {
          const { fullReconcileFriend } = await import("@/lib/reconcile");
          const { data: crew } = await sb.from("friends").select("id").not("calendar_id", "is", null);
          for (const f of crew ?? []) {
            await fullReconcileFriend(f.id).catch(() => {});
          }
        }
      }

      const writer = hasGoogleCreds() ? new GcalWriter() : new DryRunWriter();
      await runTick({
        storage: new SupabaseStorage(sb),
        source: new EspnSource(),
        writer,
        now: () => Date.now(),
      });

      // F1 lane — fully isolated: its own try/catch so an F1 failure can never
      // disturb the WC26 tick above. OFF until FLAGS.f1; auto-fan-out to all
      // friends gated separately behind FLAGS.f1FanoutAll (the post-pilot switch).
      if (FLAGS.f1()) {
        try {
          const { ingestF1, f1RefreshDue } = await import("@/lib/f1-ingest");
          if (await f1RefreshDue(sb, Date.now())) {
            await ingestF1(2026); // schedule refresh — every ~6h
          }
          // Fan-out runs every tick (decoupled from the 6h ingest): resumes the
          // initial burst across ticks (idempotent hash-skip), then steady-state
          // is cheap DB-only and auto-picks up new friends + schedule changes.
          if (FLAGS.f1FanoutAll()) {
            const { reconcileF1AllFriends } = await import("@/lib/reconcile-f1");
            await reconcileF1AllFriends();
          }
        } catch (e) {
          await sb.from("sync_log").insert({ source: "f1", ok: false, detail: { error: String(e).slice(0, 300) } }).then(() => {}, () => {});
        }
      }
    } catch (e) {
      await sb
        .from("sync_log")
        .insert({ source: "tick", ok: false, detail: { error: String(e).slice(0, 300) } })
        .then(() => {}, () => {});
    }
  });

  return NextResponse.json({ ok: true, scheduled: true });
}

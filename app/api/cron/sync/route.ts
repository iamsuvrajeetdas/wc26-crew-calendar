// Minute tick — hit by cron-job.org (1-min) with GitHub Actions backup.
// Contract: validate secret fast; idle ticks exit <100ms; non-200 on ANY
// internal failure so cron-job.org's native failure emails are a second alert
// channel; lease-serialized; writer auto-selects real vs dry-run.

import { NextRequest, NextResponse } from "next/server";
import { runTick, DryRunWriter } from "@/lib/engine";
import { SupabaseStorage, supabase } from "@/lib/db";
import { EspnSource } from "@/lib/sources/espn-source";
import { GcalWriter, hasGoogleCreds } from "@/lib/gcal";
import { LEASE_TTL_MS } from "@/lib/lease";
import { fixtureRefreshDue, refreshFixturesFromFd } from "@/lib/fixtures";
import { FLAGS } from "@/lib/flags";

export const maxDuration = 60;

export async function GET(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret") ?? req.nextUrl.searchParams.get("secret");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    const sb = supabase();

    // Tick-level lease: overlapping pingers (cron-job.org + GH Actions) — one
    // tick runs at a time; duplicates are harmless but pointless.
    const holder = `tick-${Math.random().toString(36).slice(2, 10)}`;
    const { data: claimed } = await sb.rpc("try_claim_shard", {
      p_shard: "global-tick",
      p_holder: holder,
      p_ttl: `${Math.floor(LEASE_TTL_MS / 1000)} seconds`,
    });
    if (!claimed) {
      return NextResponse.json({ ok: true, skipped: "lease held" });
    }

    // Fixture refresh (fd.org, terminal authority): every ~6h, or immediately
    // when a match is stuck non-terminal past its window (missed ticks heal).
    let refresh: { placeholdersResolved?: number } | { skipped: string } | null = null;
    if (await fixtureRefreshDue(sb, Date.now())) {
      refresh = await refreshFixturesFromFd(sb, Date.now());
      // Bracket resolved a slot -> friends' calendars rename/materialize NOW,
      // not when the match window opens (follow-team knockout auto-add).
      // Scenario events ride the refresh cadence (cheap; no-ops until a
      // followed team has played exactly 2 group games).
      if (FLAGS.scenarios()) {
        const { syncScenarios } = await import("@/lib/scenarios");
        await syncScenarios(sb).catch(() => {});
      }
      // Backfill lineups/scorers for finals that finished without live ticks.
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
    const result = await runTick({
      storage: new SupabaseStorage(sb),
      source: new EspnSource(),
      writer,
      now: () => Date.now(),
    });

    const dry = writer instanceof DryRunWriter ? { dryRun: true, intended: writer.calls.length } : {};
    return NextResponse.json({ ok: true, ...result, ...dry, ...(refresh ? { refresh } : {}) });
  } catch (e) {
    // Non-200 is load-bearing: cron-job.org alerts on failures.
    return NextResponse.json({ ok: false, error: String(e).slice(0, 300) }, { status: 500 });
  }
}

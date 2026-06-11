// Minute tick — hit by cron-job.org (1-min) with GitHub Actions backup.
// Contract (plan): validate secret fast; idle ticks exit <100ms (Eng E2);
// non-200 on ANY internal failure so cron-job.org's native failure emails act
// as a second alert channel (Eng 2am-b); drains shards within a 20s budget.

import { NextRequest, NextResponse } from "next/server";

export const maxDuration = 60; // verify against Vercel Hobby limits (CEO 2.4)

export async function GET(req: NextRequest) {
  const secret = req.headers.get("x-cron-secret") ?? req.nextUrl.searchParams.get("secret");
  if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  try {
    // TODO(build step 4-6): load matches in window (lib/window.isIdle fast-exit),
    // drain shards via lib/lease against supabase try_claim_shard RPC,
    // fetch adapters -> state machine -> render -> reconcile fan-out.
    return NextResponse.json({ ok: true, note: "engine wiring lands in build step 4-6" });
  } catch (e) {
    // Non-200 is load-bearing: cron-job.org alerts on failures.
    return NextResponse.json({ ok: false, error: String(e).slice(0, 200) }, { status: 500 });
  }
}

// Health endpoint: DB ping + last-tick age + quota. The pinger can watch this
// too; /admin renders its verdict from the same data.

import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { dayOf } from "@/lib/quota";

export async function GET() {
  try {
    const sb = supabase();
    const [tick, quota, matches] = await Promise.all([
      sb.from("sync_log").select("created_at").order("created_at", { ascending: false }).limit(1).maybeSingle(),
      sb.from("quota_days").select("writes, budget").eq("day_utc", dayOf(Date.now())).maybeSingle(),
      sb.from("matches").select("id", { count: "exact", head: true }),
    ]);
    const lastTickAgeS = tick.data ? Math.round((Date.now() - Date.parse(tick.data.created_at)) / 1000) : null;
    const status = lastTickAgeS === null ? "COLD" : lastTickAgeS > 900 ? "DEGRADED" : "OK";
    return NextResponse.json({
      status,
      lastTickAgeS,
      writesToday: quota.data?.writes ?? 0,
      budget: quota.data?.budget ?? null,
      matches: matches.count,
      ts: new Date().toISOString(),
    });
  } catch (e) {
    return NextResponse.json({ status: "DOWN", error: String(e).slice(0, 200) }, { status: 500 });
  }
}

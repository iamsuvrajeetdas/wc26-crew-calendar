// Health endpoint (CEO Section 8): DB ping + last-tick age + adapter flags.
// The pinger can watch this too; /admin renders its verdict from the same data.

import { NextResponse } from "next/server";

export async function GET() {
  // TODO(build step 4): supabase ping, last sync_log tick age, adapter_health rows.
  return NextResponse.json({
    status: "OK",
    note: "wired to sync_log + adapter_health in build step 4",
    ts: new Date().toISOString(),
  });
}

// Name grid data for the invite page: names + claimed flags only (no tokens).

import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { DISPLAY_CAP } from "@/lib/config";
import { charm } from "@/lib/charms";

export async function GET() {
  try {
    const { data, error } = await supabase()
      .from("friends")
      .select("display_name, claimed_at")
      .order("claimed_at", { ascending: true, nullsFirst: false });
    if (error) throw new Error(error.message);

    // Hall of Fame (migration-safe): inducted crew ranked by induction time
    // (earliest = #1, permanent). If evangelist_at isn't migrated yet, degrade
    // to empty so the page shows the "be the first" launch state — never errors.
    let hallOfFame: { name: string }[] = [];
    const hof = await supabase()
      .from("friends")
      .select("display_name, evangelist_at")
      .not("evangelist_at", "is", null)
      .order("evangelist_at", { ascending: true });
    if (!hof.error) hallOfFame = (hof.data ?? []).map((f) => ({ name: f.display_name }));

    return NextResponse.json({
      cap: DISPLAY_CAP, // shown to friends; real cap (MAX_FRIENDS) lives only in the claim route
      hallOfFame,
      friends: (data ?? []).map((f, i) => ({ name: f.display_name, claimed: Boolean(f.claimed_at), charm: charm(i) })),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}

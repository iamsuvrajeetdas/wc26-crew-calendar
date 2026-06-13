// Name grid data for the invite page: names + claimed flags only (no tokens).

import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { MAX_FRIENDS } from "@/lib/config";
import { charm } from "@/lib/charms";

export async function GET() {
  try {
    const { data, error } = await supabase()
      .from("friends")
      .select("display_name, claimed_at")
      .order("claimed_at", { ascending: true, nullsFirst: false });
    if (error) throw new Error(error.message);
    return NextResponse.json({
      cap: MAX_FRIENDS,
      friends: (data ?? []).map((f, i) => ({ name: f.display_name, claimed: Boolean(f.claimed_at), charm: charm(i) })),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}

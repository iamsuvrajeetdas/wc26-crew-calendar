// Name grid data for the invite page: names + claimed flags only (no tokens).

import { NextResponse } from "next/server";
import { supabase } from "@/lib/db";

export async function GET() {
  try {
    const { data, error } = await supabase()
      .from("friends")
      .select("display_name, claimed_at")
      .order("display_name");
    if (error) throw new Error(error.message);
    return NextResponse.json({
      friends: (data ?? []).map((f) => ({ name: f.display_name, claimed: Boolean(f.claimed_at) })),
    });
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}

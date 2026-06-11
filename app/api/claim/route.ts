// Name claim: POST {name} → personal token (cookie + JSON). Claimed-name state
// returns 409 ("Taken — that you? Open your personal link, or tell the builder").
// Re-claim with the cookie of the same friend is idempotent.

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { newToken } from "@/lib/friends";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const name = typeof body.name === "string" ? body.name.trim().slice(0, 40) : "";
    if (!name) return NextResponse.json({ error: "name required" }, { status: 422 });

    const sb = supabase();
    const { data: friend } = await sb
      .from("friends")
      .select("id, display_name, invite_token, claimed_at")
      .eq("display_name", name)
      .maybeSingle();
    if (!friend) return NextResponse.json({ error: "unknown name" }, { status: 422 });

    const cookieToken = req.cookies.get("wc26_token")?.value;
    if (friend.claimed_at && cookieToken !== friend.invite_token) {
      return NextResponse.json({ error: "claimed", name: friend.display_name }, { status: 409 });
    }

    let token = friend.invite_token;
    if (!friend.claimed_at) {
      token = newToken();
      const { error } = await sb
        .from("friends")
        .update({ invite_token: token, claimed_at: new Date().toISOString() })
        .eq("id", friend.id)
        .is("claimed_at", null); // race guard: first tap wins
      if (error) throw new Error(error.message);
      const { data: check } = await sb.from("friends").select("invite_token").eq("id", friend.id).single();
      if (check?.invite_token !== token) {
        return NextResponse.json({ error: "claimed", name: friend.display_name }, { status: 409 });
      }
    }

    const res = NextResponse.json({ ok: true, token, name: friend.display_name });
    res.cookies.set("wc26_token", token, {
      httpOnly: false, // the picker reads it client-side; tokens are capability URLs anyway
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 60,
      path: "/",
    });
    return res;
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}

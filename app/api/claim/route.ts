// Name claim — TYPE-YOUR-NAME flow (user change 2026-06-12): friends type any
// name; the row is created on first claim (guestbook effect — the builder sees
// who's actually using it). Cap 25 (quota math). Same-name conflict → 409
// unless the device cookie proves it's the same person. Calendar provisioning
// fires here when Google creds exist (on-demand; no pre-creation pool).

import { NextRequest, NextResponse } from "next/server";
import { supabase } from "@/lib/db";
import { newToken } from "@/lib/friends";
import { ensureFriendCalendar } from "@/lib/calendar";
import { isValidTz } from "@/lib/crewtz";
import { MAX_FRIENDS } from "@/lib/config";


export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const raw = typeof body.name === "string" ? body.name : "";
    const tz = isValidTz(body.tz) ? body.tz : null;
    const name = raw.replace(/[<>]/g, "").trim().replace(/\s+/g, " ").slice(0, 24);
    if (name.length < 2) return NextResponse.json({ error: "Type at least 2 characters." }, { status: 422 });

    const sb = supabase();
    const cookieToken = req.cookies.get("wc26_token")?.value;

    // Existing name? (case-insensitive)
    const { data: existing } = await sb
      .from("friends")
      .select("id, display_name, invite_token, claimed_at")
      .ilike("display_name", name)
      .maybeSingle();

    if (existing) {
      if (cookieToken === existing.invite_token) {
        if (tz) await sb.from("friends").update({ timezone: tz }).eq("id", existing.id);
        return withCookie(NextResponse.json({ ok: true, token: existing.invite_token, name: existing.display_name }), existing.invite_token);
      }
      return NextResponse.json({ error: "claimed", name: existing.display_name }, { status: 409 });
    }

    const { count } = await sb.from("friends").select("id", { count: "exact", head: true });
    if ((count ?? 0) >= MAX_FRIENDS) {
      return NextResponse.json({ error: `The crew is full (${MAX_FRIENDS}) — talk to the group admin.` }, { status: 403 });
    }

    const token = newToken();
    const { data: created, error } = await sb
      .from("friends")
      .insert({ display_name: name, invite_token: token, claimed_at: new Date().toISOString(), timezone: tz })
      .select("id")
      .single();
    if (error) {
      // Unique-violation race: someone typed the same name simultaneously.
      if (error.code === "23505") return NextResponse.json({ error: "claimed", name }, { status: 409 });
      throw new Error(error.message);
    }

    // Provision the calendar now if creds exist (fire-and-forget — done page
    // polls readiness; "being prepared" state covers the gap).
    ensureFriendCalendar(created.id, name).catch(() => {});

    await sb.from("sync_log").insert({ source: "claim", ok: true, detail: { name } });
    return withCookie(NextResponse.json({ ok: true, token, name }), token);
  } catch (e) {
    return NextResponse.json({ error: String(e).slice(0, 200) }, { status: 500 });
  }
}

function withCookie(res: NextResponse, token: string): NextResponse {
  res.cookies.set("wc26_token", token, {
    httpOnly: false,
    sameSite: "lax",
    maxAge: 60 * 60 * 24 * 60,
    path: "/",
  });
  return res;
}

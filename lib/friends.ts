// Friend identity helpers — name-claim flow (Design F14).
// One group URL → tap your name → personal token + cookie. No emails.

import { randomBytes, timingSafeEqual } from "node:crypto";
import { supabase } from "./db";

export function newToken(): string {
  return randomBytes(16).toString("hex"); // 128-bit
}

export function tokensEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

export interface Friend {
  id: string;
  display_name: string;
  invite_token: string;
  claimed_at: string | null;
  calendar_id: string | null;
}

export async function friendByToken(token: string): Promise<Friend | null> {
  if (!/^[a-f0-9]{32}$/.test(token)) return null;
  const { data } = await supabase()
    .from("friends")
    .select("id, display_name, invite_token, claimed_at, calendar_id")
    .eq("invite_token", token)
    .maybeSingle();
  // timing-safe confirm (DB lookup already filtered; this guards log-based oracle nitpicks)
  if (data && tokensEqual(data.invite_token, token)) return data as Friend;
  return null;
}

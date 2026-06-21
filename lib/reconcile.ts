// Full per-friend reconcile: desired state (picks ∪ follows) → calendar.
// Runs at picks-save and calendar-creation so events appear IMMEDIATELY,
// not when the match window opens. Also deletes events for deselected picks.
// The minute-tick engine keeps in-window events fresh afterwards.

import { eventColorId, renderDescription, renderHash, renderTitle } from "./render";
import { describeStatus } from "./engine";
import { GcalWriter, hasGoogleCreds } from "./gcal";
import { rowToMatch, supabase } from "./db";
import { kickoffLocal } from "./crewtz";
import { WC26_SERIES, onlySeries } from "./series";

export async function fullReconcileFriend(
  friendId: string,
): Promise<{ created: number; patched: number; deleted: number } | { skipped: string }> {
  if (!hasGoogleCreds()) return { skipped: "no google creds" };
  const sb = supabase();
  const { data: friend } = await sb
    .from("friends")
    .select("id, display_name, calendar_id, timezone")
    .eq("id", friendId)
    .single();
  if (!friend?.calendar_id) return { skipped: "no calendar yet" };
  const calendarId = friend.calendar_id;

  const [{ data: picks }, { data: follows }] = await Promise.all([
    sb.from("picks").select("match_id").eq("friend_id", friendId),
    sb.from("follows").select("team_code").eq("friend_id", friendId),
  ]);
  const pickIds = (picks ?? []).map((p) => p.match_id);
  const codes = (follows ?? []).map((f) => f.team_code);

  // Knockout matches are auto-added for EVERYONE (user decision 2026-06-12);
  // picks/follows extend that with group-stage choices.
  const ors = [
    "stage.neq.GROUP",
    pickIds.length ? `id.in.(${pickIds.join(",")})` : null,
    codes.length ? `home_code.in.(${codes.join(",")})` : null,
    codes.length ? `away_code.in.(${codes.join(",")})` : null,
  ].filter(Boolean);

  // C1 guard: this WC26 reconcile only ever touches WC26 rows. The .eq filters
  // at the DB; onlySeries is the in-memory belt-and-suspenders. F1 has its own lane.
  const rawDesired = (await sb.from("matches").select("*").eq("series", WC26_SERIES).or(ors.join(","))).data ?? [];
  const desired = onlySeries(rawDesired, WC26_SERIES);
  const desiredIds = new Set(desired.map((r) => r.id as string));

  const { data: mappings } = await sb
    .from("event_mappings")
    .select("match_id, google_event_id, last_synced_hash")
    .eq("friend_id", friendId)
    .eq("event_kind", "match");
  const byMatch = new Map((mappings ?? []).map((m) => [m.match_id, m]));

  const writer = new GcalWriter();
  let created = 0;
  let patched = 0;
  let deleted = 0;

  for (const row of desired) {
    const m = rowToMatch(row);
    const title = renderTitle(m);
    const description = renderDescription({ match: m, statusLine: describeStatus(m), kickoffLocal: kickoffLocal(m.kickoffUtc, friend.timezone) });
    const colorId = eventColorId(m);
    const hash = renderHash(title, description, colorId);
    const existing = byMatch.get(m.id);
    if (existing?.google_event_id && existing.last_synced_hash === hash) continue;

    const eventId = await writer.ensure(calendarId, existing?.google_event_id ?? null, {
      title,
      description,
      startUtc: m.kickoffUtc,
      endUtc: new Date(Date.parse(m.kickoffUtc) + 105 * 60_000).toISOString(),
      matchId: m.id,
      colorId,
    });
    await sb.from("event_mappings").upsert({
      match_id: m.id,
      friend_id: friendId,
      calendar_id: calendarId,
      google_event_id: eventId,
      last_synced_hash: hash,
      last_applied_fetched_at: m.fetchedAtUtc,
      event_kind: "match",
      updated_at: new Date().toISOString(),
    });
    if (existing?.google_event_id) patched++;
    else created++;
  }

  // Deselected picks: remove their events (and mappings).
  for (const [matchId, mapping] of byMatch) {
    if (desiredIds.has(matchId)) continue;
    if (mapping.google_event_id) {
      await writer.remove(calendarId, mapping.google_event_id).catch(() => {});
    }
    await sb
      .from("event_mappings")
      .delete()
      .eq("friend_id", friendId)
      .eq("match_id", matchId)
      .eq("event_kind", "match");
    deleted++;
  }

  await sb.from("sync_log").insert({
    source: "reconcile",
    ok: true,
    detail: { friend: friendId, created, patched, deleted },
  });
  return { created, patched, deleted };
}

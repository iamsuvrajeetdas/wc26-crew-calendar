// Per-friend F1 reconcile — the F1 lane's mirror of fullReconcileFriend.
// Writes F1 session events into the friend's EXISTING calendar (one-calendar
// model) under event_kind='f1', so it is fully isolated from the WC26 reconcile
// (which only ever touches event_kind='match'). One path covers three cases:
//   • subscribed   → desired = upcoming F1 sessions  (create/patch)
//   • opted out    → desired = []                    (delete all F1 events)
//   • cancellation → session gone from matches        (delete that event)

import { renderHash } from "./render";
import { renderF1Title, renderF1Description, f1Reminders, f1ColorId } from "./render-f1";
import { GcalWriter, hasGoogleCreds } from "./gcal";
import { rowToMatch, supabase } from "./db";
import { F1_SERIES, onlySeries } from "./series";

const EVENT_KIND = "f1";
// Show sessions from 3h ago (so a race stays visible while running) into the future.
const PAST_GRACE_MS = 3 * 60 * 60 * 1000;
// Only the next N race weekends (distinct rounds) live in a calendar at once — it
// rolls forward as weekends pass, keeping calendars light instead of dumping the
// whole season. Bump this to widen the horizon.
const WEEKENDS_AHEAD = 4;
const DURATION_MIN: Record<string, number> = { RACE: 120, SPRINT: 90, SPRINT_QUALIFYING: 60, QUALIFYING: 60, FP1: 90, FP2: 90, FP3: 90 };

export async function isFriendHidingSeries(friendId: string, series: string): Promise<boolean> {
  const sb = supabase();
  const { data } = await sb
    .from("friend_series_hidden")
    .select("series")
    .eq("friend_id", friendId)
    .eq("series", series)
    .maybeSingle();
  return Boolean(data);
}

export async function reconcileF1Friend(
  friendId: string,
): Promise<{ created: number; patched: number; deleted: number } | { skipped: string }> {
  if (!hasGoogleCreds()) return { skipped: "no google creds" };
  const sb = supabase();
  const { data: friend } = await sb
    .from("friends")
    .select("id, calendar_id, timezone")
    .eq("id", friendId)
    .single();
  if (!friend?.calendar_id) return { skipped: "no calendar yet" };
  const calendarId = friend.calendar_id;

  // Opted out ⇒ empty desired set ⇒ the deletion sweep below removes every F1 event.
  const hidden = await isFriendHidingSeries(friendId, F1_SERIES);
  let desired: ReturnType<typeof rowToMatch>[] = [];
  if (!hidden) {
    const cutoff = new Date(Date.now() - PAST_GRACE_MS).toISOString();
    const raw = onlySeries(
      (await sb.from("matches").select("*").eq("series", F1_SERIES).gte("kickoff_utc", cutoff).order("kickoff_utc")).data ?? [],
      F1_SERIES,
    );
    // Keep only the next WEEKENDS_AHEAD distinct rounds (group_name = "Round N").
    const rounds: string[] = [];
    for (const r of raw) {
      const g = r.group_name ?? "";
      if (!rounds.includes(g)) rounds.push(g);
    }
    const keep = new Set(rounds.slice(0, WEEKENDS_AHEAD));
    desired = raw.filter((r) => keep.has(r.group_name ?? "")).map(rowToMatch);
  }
  const desiredIds = new Set(desired.map((m) => m.id));

  const { data: mappings } = await sb
    .from("event_mappings")
    .select("match_id, google_event_id, last_synced_hash")
    .eq("friend_id", friendId)
    .eq("event_kind", EVENT_KIND);
  const byMatch = new Map((mappings ?? []).map((m) => [m.match_id, m]));

  const writer = new GcalWriter();
  let created = 0;
  let patched = 0;
  let deleted = 0;

  for (const m of desired) {
    const title = renderF1Title(m);
    const description = renderF1Description(m);
    const colorId = f1ColorId();
    const hash = renderHash(title, description, colorId);
    const existing = byMatch.get(m.id);
    if (existing?.google_event_id && existing.last_synced_hash === hash) continue;

    const durationMin = DURATION_MIN[m.stage] ?? 90;
    const eventId = await writer.ensure(calendarId, existing?.google_event_id ?? null, {
      title,
      description,
      startUtc: m.kickoffUtc,
      endUtc: new Date(Date.parse(m.kickoffUtc) + durationMin * 60_000).toISOString(),
      matchId: m.id,
      colorId,
      reminders: f1Reminders(m.stage),
    });
    await sb.from("event_mappings").upsert({
      match_id: m.id,
      friend_id: friendId,
      calendar_id: calendarId,
      google_event_id: eventId,
      last_synced_hash: hash,
      last_applied_fetched_at: m.fetchedAtUtc,
      event_kind: EVENT_KIND,
      updated_at: new Date().toISOString(),
    });
    if (existing?.google_event_id) patched++;
    else created++;
  }

  // Remove events for F1 sessions no longer desired (past / cancelled / opted out).
  for (const [matchId, mapping] of byMatch) {
    if (desiredIds.has(matchId)) continue;
    if (mapping.google_event_id) await writer.remove(calendarId, mapping.google_event_id).catch(() => {});
    await sb.from("event_mappings").delete().eq("friend_id", friendId).eq("match_id", matchId).eq("event_kind", EVENT_KIND);
    deleted++;
  }

  // Log only on real change — this runs for every friend every tick, so a no-op
  // (all hash-skips) must stay silent or it floods sync_log on the free tier.
  if (created || patched || deleted) {
    await sb.from("sync_log").insert({ source: "reconcile-f1", ok: true, detail: { friend: friendId, created, patched, deleted } });
  }
  return { created, patched, deleted };
}

/** Fan out F1 to every friend with a calendar (subscribed-by-default; hidden friends get a cleanup). */
export async function reconcileF1AllFriends(): Promise<{ friends: number; created: number; patched: number; deleted: number }> {
  const sb = supabase();
  const { data: friends } = await sb.from("friends").select("id").not("calendar_id", "is", null);
  let created = 0, patched = 0, deleted = 0;
  for (const f of friends ?? []) {
    const r = await reconcileF1Friend(f.id).catch(() => null);
    if (r && "created" in r) { created += r.created; patched += r.patched; deleted += r.deleted; }
  }
  // One summary row per tick, and only when something actually changed.
  if (created || patched || deleted) {
    await sb.from("sync_log").insert({ source: "reconcile-f1-all", ok: true, detail: { friends: (friends ?? []).length, created, patched, deleted } });
  }
  return { friends: (friends ?? []).length, created, patched, deleted };
}

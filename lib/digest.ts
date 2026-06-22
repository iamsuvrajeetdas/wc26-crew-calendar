// Daily morning digest: one calendar event per friend summarizing THEIR local
// day's fixtures (in their timezone) + the last 3 results. Each friend gets it
// at ~10am THEIR local time (not a single global UTC fire), guarded once per
// friend per local day via friends.last_digest_day. Driven by the minute pinger.

import type { SupabaseClient } from "@supabase/supabase-js";
import { rowToMatch } from "./db";
import { GcalWriter, hasGoogleCreds } from "./gcal";
import { digestKickoff, localDateInTz, localHourInTz } from "./crewtz";
import { flagFor } from "./flags-emoji";
import { fetchNews } from "./sources/espn-source";
import { computeInsights } from "./insight";
import { fetchCommunityBuzz } from "./community";
import { curateBuzz } from "./buzz-ai";
import { FLAGS } from "./flags";
import { SITE_URL } from "./config";

const DIGEST_LOCAL_HOUR = 10; // deliver during each friend's local 10:00–10:59
// One-time F1-launch heads-up in the digest; auto-expires (no cleanup needed).
const F1_LAUNCH_NOTE_UNTIL = Date.parse("2026-06-28T00:00:00Z");

interface DigestFriend {
  id: string;
  calendar_id: string | null;
  timezone: string | null;
  last_digest_day: string | null;
  invite_token: string | null;
}

// A friend is due when it's their local 10am hour and they haven't been sent
// today's (their-local-day) digest yet. Pure given nowMs — unit-tested.
export function isFriendDue(f: { timezone: string | null; last_digest_day: string | null }, nowMs: number): boolean {
  return localHourInTz(nowMs, f.timezone) === DIGEST_LOCAL_HOUR && f.last_digest_day !== localDateInTz(nowMs, f.timezone);
}

// Migration-safe load: if last_digest_day isn't migrated yet (or the DB errors),
// return null so the digest skips this tick rather than throwing in the tick.
async function loadFriends(sb: SupabaseClient): Promise<DigestFriend[] | null> {
  const { data, error } = await sb
    .from("friends")
    .select("id, calendar_id, timezone, last_digest_day, invite_token")
    .not("calendar_id", "is", null);
  if (error) return null;
  return (data ?? []) as DigestFriend[];
}

export async function digestDue(sb: SupabaseClient, nowMs: number): Promise<boolean> {
  const friends = await loadFriends(sb);
  if (!friends) return false;
  return friends.some((f) => isFriendDue(f, nowMs));
}

export async function sendDigest(
  sb: SupabaseClient,
  nowMs: number,
): Promise<{ sent: number; today: number } | { skipped: string }> {
  if (!hasGoogleCreds()) return { skipped: "no google creds" };

  const friends = await loadFriends(sb);
  if (!friends) return { skipped: "friends load failed (migration?)" };
  const due = friends.filter((f) => isFriendDue(f, nowMs));
  if (!due.length) return { skipped: "none due" };

  // Shared (global) content — fetched once per wave of due friends.
  // Candidate matches: a 48h window covers every due friend's local "today".
  const winLo = new Date(nowMs - 24 * 3600_000).toISOString();
  const winHi = new Date(nowMs + 24 * 3600_000).toISOString();
  const [candRes, finalsRes, news, ground] = await Promise.all([
    sb.from("matches").select("*").gte("kickoff_utc", winLo).lte("kickoff_utc", winHi).order("kickoff_utc"),
    sb.from("matches").select("*").eq("state", "final").order("kickoff_utc", { ascending: false }),
    fetchNews(2),
    fetchCommunityBuzz(25),
  ]);
  const candidates = (candRes.data ?? []).map(rowToMatch);
  const allFinals = (finalsRes.data ?? []).map(rowToMatch);

  // One-time F1-launch heads-up: only while live, inside the window, and never
  // to friends who already opted out (they don't need "here's how to hide it").
  const showF1Launch = FLAGS.f1() && nowMs < F1_LAUNCH_NOTE_UNTIL;
  const hiddenF1 = new Set<string>();
  if (showF1Launch) {
    const { data: h } = await sb.from("friend_series_hidden").select("friend_id").eq("series", "f1");
    for (const r of h ?? []) hiddenF1.add(r.friend_id);
  }
  const finals = allFinals.slice(0, 3);
  const insights = computeInsights(allFinals);
  const curated = await curateBuzz(ground.map((g) => g.headline), 5);

  // Full name + country flag (flag on the outer edge each side). Names come from
  // fd.org; knockout placeholders ("Group A winner") get the 🏆 fallback flag.
  const teamL = (t: { code: string; name: string }) => `${flagFor(t.code)} ${t.name}`;
  const teamR = (t: { code: string; name: string }) => `${t.name} ${flagFor(t.code)}`;

  // Results block is timezone-independent (just scores).
  const resultLines = finals.map((m) => {
    const s = m.score!;
    const suffix = s.aet ? (s.pens ? ` (AET, pens ${s.pens.home}-${s.pens.away})` : " (AET)") : "";
    return `${teamL(m.home)} ${s.home}-${s.away} ${teamR(m.away)}${suffix}`;
  });

  const buzzLines = news.map((n, i) => `${i + 1}. ${n.headline}${n.url ? "\n   " + n.url : ""}`);
  const groundBlock = curated.length
    ? "🗣️ ON THE GROUND — the buzz\n" + curated.map((c, i) => `${i + 1}. ${c}`).join("\n")
    : ground.length
      ? "🗣️ ON THE GROUND — the wider buzz\n" +
        ground.slice(0, 8).map((n, i) => `${i + 1}. ${n.headline}${n.source ? " — " + n.source : ""}`).join("\n") +
        "\n📲 more → https://news.google.com/search?q=FIFA%20World%20Cup%202026"
      : "";

  const startMs = nowMs + 2 * 60_000;
  const writer = new GcalWriter();
  let sent = 0;

  for (const f of due) {
    const localToday = localDateInTz(nowMs, f.timezone);
    // This friend's local-day fixtures, ordered by kickoff (query already sorted).
    const todays = candidates.filter((m) => localDateInTz(m.kickoffUtc, f.timezone) === localToday);
    const todayLines = todays.map((m) => {
      const teams = `${teamL(m.home)} vs ${teamR(m.away)}`;
      if (m.state === "final" && m.score) return `🏁 ${teamL(m.home)} ${m.score.home}-${m.score.away} ${teamR(m.away)}`;
      if (m.state === "live" || m.state === "extra_time" || m.state === "penalties") return `🔴 LIVE: ${teams}`;
      return `⚽ ${teams} — ${digestKickoff(m.kickoffUtc, f.timezone)}`;
    });

    const parts: string[] = [];
    if (showF1Launch && !hiddenF1.has(f.id)) {
      const hide = f.invite_token ? ` Not into F1? Tap “Hide F1” on your page: ${SITE_URL}/done/${f.invite_token}` : "";
      parts.push(
        "🏎️ NEW — F1 just landed in your calendar! Every practice, qualifying & race, in your timezone, auto-updated." +
          hide,
      );
    }
    if (todayLines.length) parts.push("⚽ TODAY\n" + todayLines.join("\n"));
    else parts.push("No matches today — rest day.");
    if (resultLines.length) parts.push("🏁 LATEST RESULTS\n" + resultLines.join("\n"));
    if (insights.length) parts.push("💡 INSIGHT OF THE DAY\n" + insights.join("\n"));
    if (buzzLines.length) parts.push("📰 HEADLINES\n" + buzzLines.join("\n"));
    if (groundBlock) parts.push(groundBlock);
    parts.push("Times in your timezone · open the calendar for lineups & live scores.");

    const title = todays.length
      ? `📅 Today's World Cup — ${todays.length} match${todays.length > 1 ? "es" : ""}`
      : "📅 World Cup — latest results";

    try {
      await writer.ensure(f.calendar_id!, null, {
        title,
        description: parts.join("\n\n"),
        startUtc: new Date(startMs).toISOString(),
        endUtc: new Date(startMs + 20 * 60_000).toISOString(),
        matchId: `digest:${localToday}`,
        colorId: "4",
      });
      // Guard: one digest per friend per local day. Set only after a clean write.
      await sb.from("friends").update({ last_digest_day: localToday }).eq("id", f.id);
      sent++;
    } catch {
      /* skip this friend, continue */
    }
  }

  await sb.from("sync_log").insert({ source: "digest", ok: true, detail: { sent, due: due.length } });
  return { sent, today: candidates.length };
}

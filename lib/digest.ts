// Daily morning digest: one calendar event per friend summarizing TODAY's
// fixtures (in their timezone) + the last 3 results. Fires once/day at
// DIGEST_HOUR_UTC via the minute pinger (reliable; no Vercel-cron dependency).

import type { SupabaseClient } from "@supabase/supabase-js";
import { rowToMatch } from "./db";
import { GcalWriter, hasGoogleCreds } from "./gcal";
import { kickoffLocal } from "./crewtz";
import { flagFor } from "./flags-emoji";
import { renderTitle } from "./render";
import { fetchNews } from "./sources/espn-source";
import { computeInsights } from "./insight";
import { fetchCommunityBuzz } from "./community";
import { curateBuzz } from "./buzz-ai";

const DIGEST_HOUR_UTC = 4; // 04:30 UTC = 10:00 IST
const DIGEST_MIN_UTC = 30;

export async function digestDue(sb: SupabaseClient, nowMs: number): Promise<boolean> {
  const now = new Date(nowMs);
  const past = now.getUTCHours() > DIGEST_HOUR_UTC || (now.getUTCHours() === DIGEST_HOUR_UTC && now.getUTCMinutes() >= DIGEST_MIN_UTC);
  if (!past) return false;
  const startOfDay = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const { data } = await sb
    .from("sync_log")
    .select("id")
    .eq("source", "digest")
    .gte("created_at", startOfDay)
    .limit(1);
  return (data?.length ?? 0) === 0;
}

export async function sendDigest(
  sb: SupabaseClient,
  nowMs: number,
): Promise<{ sent: number; today: number } | { skipped: string }> {
  if (!hasGoogleCreds()) return { skipped: "no google creds" };

  const now = new Date(nowMs);
  const dayStr = now.toISOString().slice(0, 10);
  const [todayRes, finalsRes, friendsRes, news, ground] = await Promise.all([
    sb.from("matches").select("*").gte("kickoff_utc", dayStr + "T00:00:00Z").lt("kickoff_utc", dayStr + "T23:59:59Z").order("kickoff_utc"),
    sb.from("matches").select("*").eq("state", "final").order("kickoff_utc", { ascending: false }),
    sb.from("friends").select("id, calendar_id, timezone").not("calendar_id", "is", null),
    fetchNews(2),
    fetchCommunityBuzz(25),
  ]);
  const todays = (todayRes.data ?? []).map(rowToMatch);
  const allFinals = (finalsRes.data ?? []).map(rowToMatch);
  const finals = allFinals.slice(0, 3);
  const insights = computeInsights(allFinals);
  const curated = await curateBuzz(ground.map((g) => g.headline), 5);
  const friends = friendsRes.data ?? [];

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
  void renderTitle;

  const startMs = nowMs + 2 * 60_000;
  const title = todays.length
    ? `📅 Today's World Cup — ${todays.length} match${todays.length > 1 ? "es" : ""}`
    : "📅 World Cup — latest results";
  const writer = new GcalWriter();
  let sent = 0;

  for (const f of friends) {
    const todayLines = todays.map((m) => {
      const teams = `${teamL(m.home)} vs ${teamR(m.away)}`;
      if (m.state === "final" && m.score) return `🏁 ${teamL(m.home)} ${m.score.home}-${m.score.away} ${teamR(m.away)}`;
      if (m.state === "live" || m.state === "extra_time" || m.state === "penalties") return `🔴 LIVE: ${teams}`;
      return `⚽ ${teams} — ${kickoffLocal(m.kickoffUtc, f.timezone)}`;
    });
    const parts: string[] = [];
    if (todayLines.length) parts.push("⚽ TODAY\n" + todayLines.join("\n"));
    else parts.push("No matches today — rest day.");
    if (resultLines.length) parts.push("🏁 LATEST RESULTS\n" + resultLines.join("\n"));
    if (insights.length) parts.push("💡 INSIGHT OF THE DAY\n" + insights.join("\n"));
    if (buzzLines.length) parts.push("📰 HEADLINES\n" + buzzLines.join("\n"));
    if (groundBlock) parts.push(groundBlock);
    parts.push("Times in your timezone · open the calendar for lineups & live scores.");

    try {
      await writer.ensure(f.calendar_id!, null, {
        title,
        description: parts.join("\n\n"),
        startUtc: new Date(startMs).toISOString(),
        endUtc: new Date(startMs + 20 * 60_000).toISOString(),
        matchId: `digest:${dayStr}`,
        colorId: "4",
      });
      sent++;
    } catch {
      /* skip this friend, continue */
    }
  }

  await sb.from("sync_log").insert({ source: "digest", ok: true, detail: { day: dayStr, sent, today: todays.length } });
  return { sent, today: todays.length };
}

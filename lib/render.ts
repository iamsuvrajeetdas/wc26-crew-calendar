// FROZEN TEMPLATE CONTRACT — every string produced here is a reconciler hash
// input. Changing any template after launch re-patches every event on every
// friend's calendar (a write storm against the daily budget). Template changes
// require: update snapshot tests + conscious decision logged in README.
// Spec source: plan "Design Specifications" §Rendered-string templates.

import type { AlertMoment, ClockState, Lineup, Match, Score } from "./types";

/** Strip HTML/angle brackets from adapter-sourced strings (Eng S2). */
export function sanitize(s: string): string {
  return s.replace(/<[^>]*>/g, "").replace(/[<>]/g, "").trim();
}

function scoreStr(s: Score): string {
  return `${s.home}-${s.away}`;
}

function clockStr(clock: ClockState): string {
  switch (clock.kind) {
    case "minute":
      return clock.stoppage ? `${clock.minute}'+${clock.stoppage}` : `${clock.minute}'`;
    case "ht":
      return "HT";
    case "et_minute":
      return clock.stoppage ? `ET ${clock.minute}'+${clock.stoppage}` : `ET ${clock.minute}'`;
    case "pens":
      return "PENS";
    case "unparseable":
      return "LIVE"; // defensive fallback (Eng H1)
  }
}

function stageLabel(m: Match): string {
  if (m.group) return m.group; // "Group C"
  const map: Record<string, string> = {
    R32: "R32",
    R16: "R16",
    QF: "QF",
    SF: "SF",
    "3RD": "3rd place",
    FINAL: "FINAL",
  };
  return map[m.stage] ?? m.stage;
}


// ── Knockout slot decoding (codes come from ESPN abbreviations) ───────────
// Fans don't speak bracket: "1A" means nothing. Decode to human labels for
// titles (compact) and descriptions (long). Vocabulary observed in the real
// 2026 feed: 1A/2B, 3RD, RD32, "RD16 W1", QFW1/"QW4", "SF L1", SFW1.

export function slotLabel(code: string, long = false): string {
  const c = code.trim().toUpperCase();
  let m = c.match(/^([12])([A-L])$/);
  if (m) {
    const grp = m[2];
    if (m[1] === "1") return long ? `the winner of Group ${grp}` : `Group ${grp} winner`;
    return long ? `the runner-up of Group ${grp}` : `Group ${grp} 2nd`;
  }
  if (c === "3RD") return long ? "one of the best third-placed teams" : "best 3rd";
  if (c === "RD32") return long ? "a Round-of-32 winner" : "R32 winner";
  if (/^RD16\s*W?\d*$/.test(c)) return long ? "a Round-of-16 winner" : "R16 winner";
  if (/^Q[F]?W\d+$/.test(c)) return long ? "a quarter-final winner" : "QF winner";
  if (/^SF\s*L\d+$/.test(c)) return long ? "a losing semi-finalist" : "SF loser";
  if (/^SFW\d+$/.test(c)) return long ? "a semi-final winner" : "SF winner";
  return code; // real team code (BRA) or unknown — pass through
}

/** Event title — one renderer per MatchState. ⚽ prefix on EVERY state (month-view scannability). */
export function renderTitle(m: Match): string {
  const h = sanitize(m.home.code);
  const a = sanitize(m.away.code);
  switch (m.state) {
    case "scheduled":
      if (m.home.placeholder || m.away.placeholder) {
        const hh = m.home.placeholder ? slotLabel(h) : h;
        const aa = m.away.placeholder ? slotLabel(a) : a;
        if (m.stage === "FINAL") return `🏆 World Cup FINAL · ${hh} vs ${aa}`;
        return `⚽ ${hh} vs ${aa} · ${stageLabel(m)}`;
      }
      return `⚽ ${h} vs ${a} · ${stageLabel(m)}`;
    case "lineups":
      return `⚽ ${h} vs ${a} · lineups out`;
    case "live":
    case "extra_time":
    case "penalties": {
      const s = m.score ? scoreStr(m.score) : "0-0";
      const c = m.clock ? clockStr(m.clock) : "LIVE";
      return `⚽ ${h} ${s} ${a} · ${c}`;
    }
    case "final": {
      const s = m.score!;
      const suffix = s.aet
        ? s.pens
          ? ` (AET, p${s.pens.home}-${s.pens.away})`
          : " (AET)"
        : "";
      return `⚽ ${h} ${scoreStr(s)} ${a} · FT${suffix}`;
    }
    case "postponed":
      return `⚽ ${h} vs ${a} · postponed`;
    case "abandoned":
      return `⚽ ${h} vs ${a} · abandoned`;
  }
}

/** Synthetic alert-event titles — these ARE the lockscreen push copy (~40 chars). */
export function renderAlertTitle(a: AlertMoment): string {
  const score = a.scoreAfter
    ? ` · ${a.homeCode} ${scoreStr(a.scoreAfter)} ${a.awayCode}`
    : "";
  switch (a.kind) {
    case "goal":
      return a.player
        ? `⚽ ${a.teamCode} GOAL — ${sanitize(a.player)}${score}`
        : `⚽ ${a.teamCode} GOAL${score}`;
    case "own_goal":
      return `⚽ OG — ${sanitize(a.player ?? "")}${score}`;
    case "red_card":
      return `🟥 ${a.teamCode} — ${sanitize(a.player ?? "")}${a.minute ? ` ${a.minute}'` : ""}`;
    case "lineups":
      return `📋 ${a.teamCode} lineups: ${sanitize(a.player ?? "out")}`;
    case "pens_start":
      return `⚽ ${a.homeCode}–${a.awayCode}: penalties`;
  }
}

/** Vertical, proportional-font-safe lineup block (Design F13 — never 2D pitch art). */
export function renderLineup(l: Lineup): string {
  const rows = l.rows
    .map((r) => `${r.pos} ${r.players.map(sanitize).join(" · ")}`)
    .join("\n");
  return `${l.teamCode} · ${l.formation}\n${rows}`;
}

export interface DescriptionInput {
  match: Match;
  /** Crew-local kickoff, e.g. "Sat 12:30 am IST" — shown for upcoming matches. */
  kickoffLocal?: string;
  /** "Kicks off 21:00 your time" is impossible in static text — status line uses match-relative copy. */
  statusLine: string;
  scenarioDisclaimer?: string;
  /** Venue-local wall time of last data update, pre-labeled, e.g. "19:42 ET" (Design F18). */
  updatedAtVenueLocal?: string;
}

/** Full description — section order is FROZEN (status, venue, lineups, result, scenario, footer). */
export function renderDescription(d: DescriptionInput): string {
  const m = d.match;
  const parts: string[] = [d.statusLine];

  if (d.kickoffLocal && (m.state === "scheduled" || m.state === "lineups")) {
    parts.push("🕗 Kickoff: " + d.kickoffLocal);
  }

  if (m.home.placeholder || m.away.placeholder) {
    parts.push(
      "🔮 Who plays here: " +
        slotLabel(m.home.code, true) +
        " vs " +
        slotLabel(m.away.code, true) +
        ". Team names appear automatically once the bracket decides — nothing to do.",
    );
  }

  if (m.venue) parts.push("📍 " + sanitize(m.venue) + (m.city ? " · " + sanitize(m.city) : ""));

  if (m.lineups && m.lineups.length > 0) {
    parts.push("📋 LINEUPS\n\n" + m.lineups.map(renderLineup).join("\n\n"));
  }

  if (m.state === "final" && m.score) {
    const lines = ["🏁 FULL TIME: " + m.home.code + " " + scoreStr(m.score) + " " + m.away.code];
    if (m.scorers && m.scorers.length > 0) {
      lines.push("🥅 Goals: " + m.scorers.map(sanitize).join(", "));
    }
    lines.push(
      "▶️ Highlights: https://www.youtube.com/results?search_query=" +
        encodeURIComponent(m.home.name + " " + m.away.name + " World Cup 2026 highlights"),
    );
    parts.push(lines.join("\n"));
  }

  if (d.scenarioDisclaimer) parts.push(d.scenarioDisclaimer);

  if (d.updatedAtVenueLocal) {
    const label =
      m.state === "live" || m.state === "extra_time"
        ? m.clock
          ? `as of ${clockStr(m.clock)}`
          : `as of ${d.updatedAtVenueLocal}`
        : `as of ${d.updatedAtVenueLocal}`;
    parts.push("🕐 Updated " + label);
  }

  return parts.join("\n\n");
}

/** The reconciler's hash input: title + description + color (template v2). */
export function renderHash(title: string, description: string, colorId = ""): string {
  // djb2 — stable, dependency-free; collisions irrelevant at this scale.
  let h = 5381;
  const s = title + " " + description + " " + colorId;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/**
 * Google Calendar event palette (template v2, 2026-06-12):
 * the calendar doubles as a status dashboard at a glance.
 *   Tomato 11 = live/ET/pens · Banana 5 = lineups out · Basil 10 = upcoming group
 *   Blueberry 9 = upcoming knockout · Flamingo 4 = THE FINAL · Graphite 8 = done
 *   Tangerine 6 = postponed/abandoned
 */
export function eventColorId(m: Match): string {
  switch (m.state) {
    case "live":
    case "extra_time":
    case "penalties":
      return "11";
    case "lineups":
      return "5";
    case "final":
      return "8";
    case "postponed":
    case "abandoned":
      return "6";
    case "scheduled":
      if (m.stage === "FINAL") return "4";
      return m.stage === "GROUP" ? "10" : "9";
  }
}

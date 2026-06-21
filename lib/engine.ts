// The sync engine — one tick, end to end:
//   window check (idle fast-exit) → lease drain → adapters → state machine
//   → render → reconcile fan-out (hash-skip + stale-write guard) → writer.
//
// Everything I/O is a port (Storage, MatchSource, CalendarWriter, Clock) so
// the engine is fully testable against recorded fixtures, and the writer can
// be DryRun (logs intended patches) until GOOGLE_REFRESH_TOKEN exists.

import { applyTransition } from "./state-machine";
import { isFresher } from "./lease";
import { eventColorId, renderDescription, renderHash, renderTitle } from "./render";
import { isIdle, isInLineupPollWindow, isInWindow } from "./window";
import { kickoffLocal } from "./crewtz";
import { renderAlertTitle } from "./render";
import type { Match, MatchState } from "./types";

// ── Ports ────────────────────────────────────────────────────────────────

export interface FriendTarget {
  friendId: string;
  calendarId: string;
  timezone?: string | null;
}

export interface MappingRow {
  googleEventId: string | null; // null -> event must be created
  lastSyncedHash: string | null;
  lastAppliedFetchedAt: string | null;
}

export interface Storage {
  /** All matches whose window contains `now`, plus any with pending placeholder renames. */
  matchesInWindow(nowMs: number): Promise<Match[]>;
  /** All kickoffs (for the idle fast-exit). */
  allKickoffs(): Promise<string[]>;
  saveMatch(m: Match): Promise<void>;
  /** Friends that picked this match or follow either team; knockout matches target ALL friends. */
  targetsFor(matchId: string, homeCode: string, awayCode: string, stage: string): Promise<FriendTarget[]>;
  mapping(matchId: string, friendId: string): Promise<MappingRow>;
  saveMapping(matchId: string, friendId: string, row: MappingRow): Promise<void>;
  addWrites(n: number, nowMs: number): Promise<void>;
  log(entry: Record<string, unknown>): Promise<void>;
}

export interface MatchSource {
  /** Transient layer (ESPN): live score/clock/state + lineups + scorers for matches in window. */
  liveSnapshot(matches: Match[], nowMs: number): Promise<Match[]>;
}

export interface DesiredEvent {
  title: string;
  description: string;
  startUtc: string;
  endUtc: string;
  matchId: string;
  colorId?: string;
  /** Per-event reminder overrides (minutes before start). Omitted ⇒ calendar default (WC26). */
  reminders?: number[];
}

export interface CalendarWriter {
  /** Create or patch; returns the google event id. Idempotent per mapping. */
  ensure(calendarId: string, googleEventId: string | null, e: DesiredEvent): Promise<string>;
}

// ── Engine ───────────────────────────────────────────────────────────────

export interface TickResult {
  idle: boolean;
  matchesProcessed: number;
  patches: number;
  skipsByHash: number;
  staleSkips: number;
  rejectedTransitions: number;
}

export function describeStatus(m: Match): string {
  switch (m.state) {
    case "scheduled":
    case "lineups":
      return m.home.placeholder || m.away.placeholder
        ? "🔮 Teams decided when the bracket resolves"
        : "🗓️ Upcoming";
    case "live":
    case "extra_time":
    case "penalties":
      return "🔴 LIVE";
    case "final":
      return "🏁 Full time";
    case "postponed":
      return "⏸️ Postponed — new time will sync automatically";
    case "abandoned":
      return "⚠️ Abandoned";
  }
}

export async function runTick(
  deps: {
    storage: Storage;
    source: MatchSource;
    writer: CalendarWriter;
    now: () => number;
  },
): Promise<TickResult> {
  const { storage, source, writer, now } = deps;
  const result: TickResult = {
    idle: false,
    matchesProcessed: 0,
    patches: 0,
    skipsByHash: 0,
    staleSkips: 0,
    rejectedTransitions: 0,
  };

  // Idle fast-exit (Eng E2): cheap when nothing is in window. Still logs a
  // heartbeat — otherwise the dead-man can't tell idle-healthy from dead.
  const kickoffs = await storage.allKickoffs();
  if (isIdle(now(), kickoffs)) {
    result.idle = true;
    await storage.log({ kind: "tick", idle: true });
    return result;
  }

  const inWindow = await storage.matchesInWindow(now());
  const snapshots = await source.liveSnapshot(inWindow, now());
  const byId = new Map(snapshots.map((s) => [s.id, s]));

  for (const current of inWindow) {
    const snap = byId.get(current.id);
    if (!snap) continue;
    result.matchesProcessed++;

    // Stale-write guard (Eng E4): never apply an older snapshot.
    if (!isFresher(snap.fetchedAtUtc, current.fetchedAtUtc)) {
      result.staleSkips++;
      continue;
    }

    // Transition whitelist (Eng A2). fd.org terminal states are applied by the
    // fixture-refresh path; this path carries ESPN transient states.
    const t = applyTransition(current.state, snap.state);
    if (t.rejected) result.rejectedTransitions++;
    const next: Match = { ...snap, state: t.next as MatchState };
    await storage.saveMatch(next);

    // Title/color are identical for everyone; the kickoff line in the
    // description is rendered per friend in their own timezone (below).
    const title = renderTitle(next);
    const statusLine = describeStatus(next);
    const venueLocal = venueLocalLabel(next);
    const colorId = eventColorId(next);
    const kickoff = Date.parse(next.kickoffUtc);
    const endUtc = new Date(kickoff + 105 * 60_000).toISOString();

    // GOAL ALERT (decision #42, calendar-only synthetic events): a score jump
    // during live play mints a short-lived event starting in ~2 min so
    // "at time of event" notifications fire on subscribers' lockscreens.
    let goalAlert: DesiredEvent | null = null;
    const liveStates = ["live", "extra_time", "penalties"];
    if (
      liveStates.includes(next.state) &&
      current.score && next.score &&
      (next.score.home > current.score.home || next.score.away > current.score.away)
    ) {
      const scoringTeam = next.score.home > current.score.home ? next.home.code : next.away.code;
      const title = renderAlertTitle({
        kind: "goal",
        teamCode: scoringTeam,
        scoreAfter: next.score,
        homeCode: next.home.code,
        awayCode: next.away.code,
      });
      const startMs = now() + 2 * 60_000;
      goalAlert = {
        title,
        description: "⚽ Live from your WC26 crew calendar",
        startUtc: new Date(startMs).toISOString(),
        endUtc: new Date(startMs + 25 * 60_000).toISOString(),
        matchId: `alert:${next.id}:${next.score.home}-${next.score.away}`,
        colorId: "11",
      };
    }

    const targets = await storage.targetsFor(next.id, next.home.code, next.away.code, next.stage);
    for (const target of targets) {
      const description = renderDescription({
        match: next,
        statusLine,
        kickoffLocal: kickoffLocal(next.kickoffUtc, target.timezone),
        updatedAtVenueLocal: venueLocal,
      });
      const hash = renderHash(title, description, colorId);
      const mapping = await storage.mapping(next.id, target.friendId);
      if (mapping.lastSyncedHash === hash && mapping.googleEventId) {
        result.skipsByHash++;
        continue;
      }
      const eventId = await writer.ensure(target.calendarId, mapping.googleEventId, {
        title,
        description,
        startUtc: next.kickoffUtc,
        endUtc,
        matchId: next.id,
        colorId,
      });
      await storage.saveMapping(next.id, target.friendId, {
        googleEventId: eventId,
        lastSyncedHash: hash,
        lastAppliedFetchedAt: next.fetchedAtUtc,
      });
      result.patches++;
    }

    if (goalAlert) {
      for (const target of targets) {
        await writer.ensure(target.calendarId, null, goalAlert).catch(() => {});
        result.patches++;
      }
    }
  }

  await storage.addWrites(result.patches, now());
  await storage.log({ kind: "tick", ...result });
  return result;
}

function venueLocalLabel(m: Match): string | undefined {
  if (!m.fetchedAtUtc) return undefined;
  const hhmm = m.fetchedAtUtc.slice(11, 16);
  return m.venueTzLabel ? `${hhmm} ${m.venueTzLabel}` : `${hhmm} UTC`;
}

/** Dry-run writer: logs intended calendar mutations; used until OAuth exists. */
export class DryRunWriter implements CalendarWriter {
  public calls: Array<{ calendarId: string; googleEventId: string | null; title: string }> = [];
  async ensure(calendarId: string, googleEventId: string | null, e: DesiredEvent): Promise<string> {
    this.calls.push({ calendarId, googleEventId, title: e.title });
    return googleEventId ?? `dry-${e.matchId}-${calendarId}`;
  }
}

export { isInWindow, isInLineupPollWindow };

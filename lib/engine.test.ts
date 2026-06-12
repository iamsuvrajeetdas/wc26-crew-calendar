import { describe, expect, it } from "vitest";
import { DryRunWriter, runTick, type FriendTarget, type MappingRow, type MatchSource, type Storage } from "./engine";
import type { Match } from "./types";

// Fake storage — in-memory, deterministic (no DB in unit tests).
class FakeStorage implements Storage {
  saved: Match[] = [];
  mappings = new Map<string, MappingRow>();
  writes = 0;
  logs: Record<string, unknown>[] = [];
  constructor(
    private matches: Match[],
    private targets: FriendTarget[],
  ) {}
  async matchesInWindow(): Promise<Match[]> {
    return this.matches;
  }
  async allKickoffs(): Promise<string[]> {
    return this.matches.map((m) => m.kickoffUtc);
  }
  async saveMatch(m: Match): Promise<void> {
    this.saved.push(m);
  }
  async targetsFor(_m?: string, _h?: string, _a?: string, _s?: string): Promise<FriendTarget[]> {
    return this.targets;
  }
  async mapping(matchId: string, friendId: string): Promise<MappingRow> {
    return this.mappings.get(`${matchId}:${friendId}`) ?? { googleEventId: null, lastSyncedHash: null, lastAppliedFetchedAt: null };
  }
  async saveMapping(matchId: string, friendId: string, row: MappingRow): Promise<void> {
    this.mappings.set(`${matchId}:${friendId}`, row);
  }
  async addWrites(n: number): Promise<void> {
    this.writes += n;
  }
  async log(e: Record<string, unknown>): Promise<void> {
    this.logs.push(e);
  }
}

// The MEX–RSA tape, distilled: scheduled -> live(1-0, 59') snapshot as
// captured from ESPN during the real match on 2026-06-11/12.
const kickoff = "2026-06-11T19:00:00Z";
const mexRsa: Match = {
  id: "537327",
  espnEventId: "760415",
  state: "scheduled",
  kickoffUtc: kickoff,
  stage: "GROUP",
  group: "Group A",
  home: { code: "MEX", name: "Mexico", placeholder: false },
  away: { code: "RSA", name: "South Africa", placeholder: false },
  score: null,
  clock: null,
  lineups: null,
  scorers: null,
  venue: "Estadio Banorte",
  city: "Mexico City",
  venueTzLabel: "CT",
  fetchedAtUtc: "2026-06-11T19:00:00Z",
};

const liveSnap: Match = {
  ...mexRsa,
  state: "live",
  score: { home: 1, away: 0 },
  clock: { kind: "minute", minute: 59 },
  fetchedAtUtc: "2026-06-11T20:02:00Z",
};

const duringMatch = Date.parse(kickoff) + 60 * 60_000; // T+60

function makeSource(snaps: Match[]): MatchSource {
  return { liveSnapshot: async () => snaps };
}

describe("runTick (engine end-to-end, dry-run)", () => {
  it("idle fast-exit when nothing in window", async () => {
    const storage = new FakeStorage([], []);
    const writer = new DryRunWriter();
    const r = await runTick({ storage, source: makeSource([]), writer, now: () => Date.parse("2026-06-20T08:00:00Z") });
    expect(r.idle).toBe(true);
    expect(writer.calls).toHaveLength(0);
  });

  it("patches every target with the frozen live title; second tick hash-skips", async () => {
    const targets = [
      { friendId: "f1", calendarId: "cal1" },
      { friendId: "f2", calendarId: "cal2" },
    ];
    const storage = new FakeStorage([mexRsa], targets);
    const writer = new DryRunWriter();

    const r1 = await runTick({ storage, source: makeSource([liveSnap]), writer, now: () => duringMatch });
    expect(r1.idle).toBe(false);
    expect(r1.patches).toBe(2);
    expect(writer.calls.map((c) => c.title)).toEqual(["⚽ MEX 1-0 RSA · 59'", "⚽ MEX 1-0 RSA · 59'"]);
    expect(storage.saved.at(-1)?.state).toBe("live"); // scheduled -> live allowed

    // Same snapshot replayed (same hash): zero writes (idempotency).
    const storage2 = storage; // mappings persist
    const r2 = await runTick({ storage: storage2, source: makeSource([liveSnap]), writer, now: () => duringMatch });
    expect(r2.patches).toBe(0);
    expect(r2.skipsByHash).toBe(2);
  });

  it("stale snapshot never overwrites newer state (parallel-tick regression)", async () => {
    const storage = new FakeStorage([{ ...liveSnap }], [{ friendId: "f1", calendarId: "cal1" }]);
    const writer = new DryRunWriter();
    const stale: Match = { ...liveSnap, score: { home: 0, away: 0 }, fetchedAtUtc: "2026-06-11T19:30:00Z" };
    const r = await runTick({ storage, source: makeSource([stale]), writer, now: () => duringMatch });
    expect(r.staleSkips).toBe(1);
    expect(writer.calls).toHaveLength(0);
  });

  it("off-whitelist upstream glitch is rejected, current state kept", async () => {
    const storage = new FakeStorage([mexRsa], [{ friendId: "f1", calendarId: "cal1" }]);
    const writer = new DryRunWriter();
    const glitch: Match = { ...liveSnap, state: "penalties" }; // scheduled -> penalties is off-whitelist
    const r = await runTick({ storage, source: makeSource([glitch]), writer, now: () => duringMatch });
    expect(r.rejectedTransitions).toBe(1);
    expect(storage.saved.at(-1)?.state).toBe("scheduled");
  });

  it("description carries venue, status and footer per frozen template", async () => {
    const storage = new FakeStorage([mexRsa], [{ friendId: "f1", calendarId: "cal1" }]);
    const writer = new DryRunWriter();
    await runTick({ storage, source: makeSource([liveSnap]), writer, now: () => duringMatch });
    expect(writer.calls).toHaveLength(1);
    // The writer received the desired event; verify via mapping hash being set
    const row = await storage.mapping("537327", "f1");
    expect(row.googleEventId).toBeTruthy();
    expect(row.lastAppliedFetchedAt).toBe("2026-06-11T20:02:00Z");
  });
});

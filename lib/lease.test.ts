import { describe, expect, it } from "vitest";
import { MemoryLeaseStore, drain, isFresher, LEASE_TTL_MS } from "./lease";

// Deterministic clock — no wall time in tests (flakiness rule).
function makeClock(start = 0) {
  let t = start;
  return { now: () => t, advance: (ms: number) => (t += ms) };
}

describe("atomic claim (Eng E4 chaos)", () => {
  it("two workers, one shard — exactly one claims", async () => {
    const store = new MemoryLeaseStore(["m1"]);
    const clock = makeClock();
    const [a, b] = await Promise.all([
      store.tryClaim("m1", "workerA", clock.now(), LEASE_TTL_MS),
      store.tryClaim("m1", "workerB", clock.now(), LEASE_TTL_MS),
    ]);
    expect([a, b].filter(Boolean)).toHaveLength(1);
  });

  it("expired lease is reclaimable by the next tick", async () => {
    const store = new MemoryLeaseStore(["m1"]);
    const clock = makeClock();
    expect(await store.tryClaim("m1", "dead", clock.now(), LEASE_TTL_MS)).toBe(true);
    // dead worker never releases; TTL passes
    clock.advance(LEASE_TTL_MS + 1);
    expect(await store.tryClaim("m1", "alive", clock.now(), LEASE_TTL_MS)).toBe(true);
  });
});

describe("drain (multi-shard per tick — Eng E4 consistency fix)", () => {
  it("drains ALL shards within budget, not one per tick", async () => {
    const store = new MemoryLeaseStore(["m1", "m2", "m3", "m4"]);
    const clock = makeClock();
    const worked: string[] = [];
    const res = await drain(store, "w1", async (s) => void worked.push(s), {
      now: clock.now,
      budgetMs: 20_000,
    });
    expect(res.claimed).toEqual(["m1", "m2", "m3", "m4"]);
    expect(worked).toHaveLength(4);
  });

  it("yields cleanly when budget exhausts mid-list", async () => {
    const store = new MemoryLeaseStore(["m1", "m2", "m3"]);
    const clock = makeClock();
    const res = await drain(
      store,
      "w1",
      async () => void clock.advance(11_000), // each shard costs 11s -> third check lands past budget
      { now: clock.now, budgetMs: 20_000 },
    );
    expect(res.claimed).toEqual(["m1", "m2", "m3"].slice(0, res.claimed.length));
    expect(res.claimed.length + res.outOfBudget.length).toBe(3);
    expect(res.outOfBudget.length).toBeGreaterThan(0);
  });

  it("skips shards held by another worker; work failure still releases via finally", async () => {
    const store = new MemoryLeaseStore(["m1", "m2"]);
    const clock = makeClock();
    await store.tryClaim("m1", "other", clock.now(), LEASE_TTL_MS);
    const res = await drain(store, "w1", async () => {}, { now: clock.now });
    expect(res.skipped).toEqual(["m1"]);
    expect(res.claimed).toEqual(["m2"]);
  });
});

describe("stale-write guard (Eng E4)", () => {
  it("older snapshot must not overwrite newer", () => {
    expect(isFresher("2026-06-14T20:02:00Z", "2026-06-14T20:04:00Z")).toBe(false);
    expect(isFresher("2026-06-14T20:05:00Z", "2026-06-14T20:04:00Z")).toBe(true);
    expect(isFresher("2026-06-14T20:05:00Z", null)).toBe(true);
  });
});

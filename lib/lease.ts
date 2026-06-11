// Lease/drain loop — the hardest module, built FIRST against fake shards
// (Eng H2, step 3.5). The store interface makes the claim atomic BY DESIGN:
// there is no read-then-write API to misuse. Production impl is a single
// conditional UPDATE ... RETURNING in Postgres (see supabase/migrations).
//
// Re-entrancy contract: cron-job.org (1-min) and GitHub Actions (~5-min
// backup) overlap by design. Duplicate work is harmless (idempotent hash
// patching) but stale writes are not — callers must check fetchedAtUtc
// monotonicity before patching (stale-write guard, Eng E4).

export interface LeaseStore {
  /**
   * Atomically claim a shard iff its lease is expired or unheld.
   * Returns true exactly once per (shard, lease window) across all workers.
   */
  tryClaim(shardId: string, holder: string, nowMs: number, ttlMs: number): Promise<boolean>;
  /** Release early (best-effort; TTL expiry is the safety net). */
  release(shardId: string, holder: string): Promise<void>;
  listShards(): Promise<string[]>;
}

export const LEASE_TTL_MS = 45_000; // > route budget (20s), < two 1-min ticks
export const DRAIN_BUDGET_MS = 20_000;

export interface DrainResult {
  claimed: string[];
  skipped: string[]; // held by another worker
  outOfBudget: string[]; // not attempted — budget exhausted
}

/**
 * Drain as many shards as fit in the time budget — NOT one per tick (Eng E4
 * consistency fix). Oldest-first ordering is the store's responsibility.
 */
export async function drain(
  store: LeaseStore,
  holder: string,
  work: (shardId: string) => Promise<void>,
  opts: { now: () => number; budgetMs?: number; ttlMs?: number },
): Promise<DrainResult> {
  const budget = opts.budgetMs ?? DRAIN_BUDGET_MS;
  const ttl = opts.ttlMs ?? LEASE_TTL_MS;
  const start = opts.now();
  const result: DrainResult = { claimed: [], skipped: [], outOfBudget: [] };

  const shards = await store.listShards();
  for (const shard of shards) {
    if (opts.now() - start >= budget) {
      result.outOfBudget.push(shard);
      continue;
    }
    const got = await store.tryClaim(shard, holder, opts.now(), ttl);
    if (!got) {
      result.skipped.push(shard);
      continue;
    }
    try {
      await work(shard);
      result.claimed.push(shard);
    } finally {
      await store.release(shard, holder);
    }
  }
  return result;
}

/** In-memory store for tests and local dev. Single-process atomicity. */
export class MemoryLeaseStore implements LeaseStore {
  private leases = new Map<string, { holder: string; expiresAt: number }>();
  constructor(private shards: string[]) {}

  async tryClaim(shardId: string, holder: string, nowMs: number, ttlMs: number): Promise<boolean> {
    const cur = this.leases.get(shardId);
    if (cur && cur.expiresAt > nowMs && cur.holder !== holder) return false;
    if (cur && cur.expiresAt > nowMs && cur.holder === holder) return false; // no re-claim
    this.leases.set(shardId, { holder, expiresAt: nowMs + ttlMs });
    return true;
  }

  async release(shardId: string, holder: string): Promise<void> {
    const cur = this.leases.get(shardId);
    if (cur && cur.holder === holder) this.leases.delete(shardId);
  }

  async listShards(): Promise<string[]> {
    return [...this.shards];
  }
}

/** Stale-write guard (Eng E4): only patch if this snapshot is newer than the last applied one. */
export function isFresher(candidateFetchedAtUtc: string, lastAppliedFetchedAtUtc: string | null): boolean {
  if (!lastAppliedFetchedAtUtc) return true;
  return Date.parse(candidateFetchedAtUtc) > Date.parse(lastAppliedFetchedAtUtc);
}

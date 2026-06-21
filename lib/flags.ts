// Env-flag kill switches (CEO A2) — every spike-gated layer flips off with a
// config change, not a deploy. Defaults are OFF until the spike verdict.

function flag(name: string, dflt = false): boolean {
  const v = process.env[name];
  if (v === undefined) return dflt;
  return v === "1" || v.toLowerCase() === "true";
}

export const FLAGS = {
  liveTitles: () => flag("LIVE_TITLES_ENABLED"),
  alerts: () => flag("ALERTS_ENABLED"), // calendar-only synthetic events (decision #42)
  scenarios: () => flag("SCENARIOS_ENABLED"),
  espnAdapter: () => flag("ESPN_ADAPTER_ENABLED", true), // flips OFF on zod failure
  f1: () => flag("F1_ENABLED"), // F1 lane: ingest + opt-out toggle + on-demand per-friend reconcile (pilot)
  f1FanoutAll: () => flag("F1_FANOUT_ALL"), // tick auto-fans F1 to EVERY friend — the post-pilot launch switch
} as const;

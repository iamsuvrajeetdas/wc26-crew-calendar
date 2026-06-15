// Crew-local kickoff formatting. Each friend's own timezone is detected from
// their browser and stored; we render their kickoff line in it. Falls back to
// CREW_TZ (default Asia/Kolkata) when a friend's tz is unknown or invalid.

export function isValidTz(tz: string | null | undefined): tz is string {
  if (!tz || typeof tz !== "string") return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

// Per-user kickoff line, shown in BOTH the daily digest AND the (frozen) event
// description. Friendly zone label ("ET" not "GMT-4") via tzLabel. NOTE: this
// output feeds render.ts's event-description hash — a format change here
// re-patches every event on every calendar. Changed consciously on 2026-06-14
// to unify the event label with the digest (a one-time repaint).
export function kickoffLocal(iso: string, tz?: string | null): string {
  const zone = isValidTz(tz) ? tz : process.env.CREW_TZ || "Asia/Kolkata";
  const d = new Date(iso);
  const t = new Intl.DateTimeFormat("en-IN", { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit" })
    .format(d)
    .replace(",", "");
  return `${t} ${tzLabel(zone, d)}`;
}

// Friendly short labels for the zones the crew actually uses. Intl's "short"
// timeZoneName only gives nice letters (EDT/BST) in matching locales and falls
// back to "GMT-4" elsewhere; this map keeps the common ones clean (and DST-proof
// by using the generic regional label, e.g. "ET" not EDT/EST).
const TZ_LABEL: Record<string, string> = {
  "Asia/Kolkata": "IST", "Asia/Calcutta": "IST", "Asia/Colombo": "IST",
  "America/New_York": "ET", "America/Toronto": "ET", "America/Detroit": "ET",
  "America/Chicago": "CT", "America/Mexico_City": "CT",
  "America/Denver": "MT", "America/Phoenix": "MST",
  "America/Los_Angeles": "PT", "America/Vancouver": "PT",
  "America/Sao_Paulo": "BRT", "America/Argentina/Buenos_Aires": "ART",
  "Europe/London": "UK", "Europe/Dublin": "UK", "Europe/Lisbon": "WET",
  "Europe/Paris": "CET", "Europe/Berlin": "CET", "Europe/Madrid": "CET",
  "Europe/Rome": "CET", "Europe/Amsterdam": "CET", "Europe/Zurich": "CET",
  "Asia/Dubai": "GST", "Asia/Karachi": "PKT", "Asia/Dhaka": "BST",
  "Asia/Singapore": "SGT", "Asia/Tokyo": "JST", "Asia/Hong_Kong": "HKT",
  "Australia/Sydney": "AET", "Australia/Melbourne": "AET", "Pacific/Auckland": "NZT",
};

export function tzLabel(zone: string, d: Date): string {
  if (TZ_LABEL[zone]) return TZ_LABEL[zone];
  // Canonicalize legacy aliases (e.g. browser-reported "Asia/Calcutta" ->
  // "Asia/Kolkata") where the runtime supports it, so they hit the map. The
  // explicit aliases above are the deterministic guarantee regardless.
  let canon = zone;
  try {
    canon = new Intl.DateTimeFormat("en", { timeZone: zone }).resolvedOptions().timeZone || zone;
  } catch {
    /* keep raw */
  }
  if (TZ_LABEL[canon]) return TZ_LABEL[canon];
  // Fallback: en-US gives EST/EDT/PDT for US zones, GMT±X for the rest —
  // correct, just less friendly. Better than nothing for an unmapped zone.
  const part = new Intl.DateTimeFormat("en-US", { timeZone: canon, timeZoneName: "short" })
    .formatToParts(d)
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? "";
}

// The digest's name for the kickoff formatter. Now identical to kickoffLocal —
// the event-description label was unified with the digest on 2026-06-14, so the
// two no longer diverge. Kept as a named export for the digest call site.
export function digestKickoff(iso: string, tz?: string | null): string {
  return kickoffLocal(iso, tz);
}

// The calendar day (YYYY-MM-DD) of an instant in a given zone. Used to send each
// friend their digest on THEIR local day, with THEIR local-day fixtures.
export function localDateInTz(input: string | number | Date, tz?: string | null): string {
  const zone = isValidTz(tz) ? tz : process.env.CREW_TZ || "Asia/Kolkata";
  return new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(input));
}

// The local hour (0-23) of an instant in a given zone. Drives the ~10am delivery.
export function localHourInTz(input: string | number | Date, tz?: string | null): number {
  const zone = isValidTz(tz) ? tz : process.env.CREW_TZ || "Asia/Kolkata";
  const h = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "2-digit", hour12: false }).format(new Date(input));
  return Number(h) % 24;
}

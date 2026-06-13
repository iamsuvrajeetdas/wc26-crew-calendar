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

export function kickoffLocal(iso: string, tz?: string | null): string {
  const zone = isValidTz(tz) ? tz : process.env.CREW_TZ || "Asia/Kolkata";
  const fmt = new Intl.DateTimeFormat("en-IN", {
    timeZone: zone,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return fmt.format(new Date(iso)).replace(",", "");
}

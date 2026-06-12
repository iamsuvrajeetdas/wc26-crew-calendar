// Crew-local kickoff formatting (timing beautify): the crew shares one
// timezone (CREW_TZ, default Asia/Kolkata) — static event text CAN carry it.

export function kickoffLocal(iso: string): string {
  const tz = process.env.CREW_TZ || "Asia/Kolkata";
  const fmt = new Intl.DateTimeFormat("en-IN", {
    timeZone: tz,
    weekday: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  return fmt.format(new Date(iso)).replace(",", "");
}

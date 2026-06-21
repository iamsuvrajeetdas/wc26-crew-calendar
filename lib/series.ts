// Series spine. Every `matches` row carries a `series` tag; soccer is "wc26",
// Formula 1 is "f1". The WC26 engine + fan-out paths filter to WC26_SERIES so an
// F1 row can never leak into a World Cup calendar (the C1 guard). A missing tag
// is treated as WC26 for back-compat with rows/objects built before the column.

export const WC26_SERIES = "wc26";
export const F1_SERIES = "f1";

/** All series a friend can be subscribed to. WC26 is implicit for everyone. */
export const OPTIONAL_SERIES = [F1_SERIES] as const;

/** True for the World Cup soccer series (absent/null tag ⇒ WC26). */
export function isWc26(series: string | null | undefined): boolean {
  return (series ?? WC26_SERIES) === WC26_SERIES;
}

/**
 * Defense-in-depth: filter a fetched row list to one series in memory.
 * The DB queries already guard this; this catches any path that forgets the
 * `.eq("series", …)` filter, so a leak can't reach a calendar even via a bug.
 */
export function onlySeries<T extends { series?: string | null }>(rows: T[], series: string): T[] {
  return rows.filter((r) => (r.series ?? WC26_SERIES) === series);
}

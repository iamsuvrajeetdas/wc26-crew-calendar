// F1 render lane — FORKED from the frozen soccer renderer (lib/render.ts) so the
// World Cup templates stay byte-identical. F1 events are deliberately SHORT
// (founder decision): a one-line title + one-line description, no live score.
// These strings are still reconciler hash inputs (via renderHash), so treat them
// as frozen once F1 ships to anyone.
//
// Data model: an F1 session is a `matches` row with series='f1' and:
//   label      = short GP name, e.g. "Austrian GP"
//   stage      = session code: RACE | QUALIFYING | SPRINT | SPRINT_QUALIFYING | FP1 | FP2 | FP3
//   group      = round label,  e.g. "Round 8"
//   venue      = circuit,       e.g. "Red Bull Ring"
//   city       = country,       e.g. "Austria"

import type { Match } from "./types";
import { sanitize } from "./render";

export const F1_SESSION_CODES = [
  "FP1",
  "FP2",
  "FP3",
  "SPRINT_QUALIFYING",
  "SPRINT",
  "QUALIFYING",
  "RACE",
] as const;
export type F1SessionCode = (typeof F1_SESSION_CODES)[number];

const SESSION_LABEL: Record<string, string> = {
  FP1: "FP1",
  FP2: "FP2",
  FP3: "FP3",
  SPRINT_QUALIFYING: "Sprint Qualifying",
  SPRINT: "Sprint",
  QUALIFYING: "Qualifying",
  RACE: "Race",
};

/** Competitive sessions get a 1h heads-up + a start ping; practice gets start only. */
const HEADS_UP_SESSIONS = new Set(["RACE", "QUALIFYING", "SPRINT", "SPRINT_QUALIFYING"]);

export function f1SessionLabel(stage: string): string {
  return SESSION_LABEL[stage] ?? stage;
}

/** "🏎️ Austrian GP — Race" */
export function renderF1Title(m: Match): string {
  return `🏎️ ${sanitize(m.label ?? "F1")} — ${f1SessionLabel(m.stage)}`;
}

/** "Round 8 · Red Bull Ring, Austria · Formula 1 2026" — one line, no score. */
export function renderF1Description(m: Match): string {
  const where = [sanitize(m.venue ?? ""), sanitize(m.city ?? "")].filter(Boolean).join(", ");
  return [m.group, where, "Formula 1 2026"].filter(Boolean).join(" · ");
}

/** Google reminder overrides (minutes before start). Race/Quali/Sprint: 1h + start; practice: start. */
export function f1Reminders(stage: string): number[] {
  return HEADS_UP_SESSIONS.has(stage) ? [60, 0] : [0];
}

/** All F1 events share one color so the calendar reads "this is the F1 block". Tomato (11) = F1 red. */
export function f1ColorId(): string {
  return "11";
}

// Real backend cap — the only number the claim route enforces (a join is
// rejected only here). Kept roomy so nobody who shows up gets turned away.
// Mind Google's ~25 calendars/day creation throttle when scaling fast.
export const MAX_FRIENDS = 50;

// What the invite page shows ("N/DISPLAY_CAP in · X slots left"). Deliberately
// lower than MAX_FRIENDS: tighter number reads as scarcity and keeps the crew
// feeling exclusive. Front says less, back holds more. Bump this to scale the
// visible cap over time (started at 25 founders, +10 for friends-of-friends).
export const DISPLAY_CAP = 35;

// Real backend cap — the only number the claim route enforces (a join is
// rejected only here). Kept roomy so nobody who shows up gets turned away.
// Mind Google's ~25 calendars/day creation throttle when scaling fast.
export const MAX_FRIENDS = 80;

// What the invite page shows ("N/DISPLAY_CAP in · X slots left"). Deliberately
// lower than MAX_FRIENDS: tighter number reads as scarcity and keeps the crew
// feeling exclusive. Front says less, back holds more. Bump this to scale the
// visible cap over time (started at 25 founders, +10 for friends-of-friends).
export const DISPLAY_CAP = 55;

// Hall of Fame creator loop: the handle crew members tag in their story to get
// inducted. The founder is the HOST (not ranked) — #1 stays open for the crew.
export const FOUNDER_IG = "iwokeupandchoseviolenc3";
export const FOUNDER_IG_URL = "https://www.instagram.com/iwokeupandchoseviolenc3";

// Canonical public origin (used in server-side messages like the digest, where
// there's no browser `location`). wc26crew + wakacal both alias this deployment.
export const SITE_URL = "https://wc26crew.vercel.app";

// FIFA code -> flag emoji. Regional-indicator conversion from ISO-3166 alpha-2,
// with the FIFA->ISO exceptions WC2026 needs. Unknown codes get the trophy.

const FIFA_TO_ISO2: Record<string, string> = {
  GER: "DE", NED: "NL", SUI: "CH", POR: "PT", CRO: "HR", DEN: "DK",
  KSA: "SA", KOR: "KR", PRK: "KP", JPN: "JP", IRN: "IR", URU: "UY",
  URY: "UY", BIH: "BA", CPV: "CV",
  PAR: "PY", CHI: "CL", CRC: "CR", HAI: "HT", RSA: "ZA", ALG: "DZ",
  TUN: "TN", MAR: "MA", EGY: "EG", NGA: "NG", CIV: "CI", SEN: "SN",
  GHA: "GH", CMR: "CM", ZAM: "ZM", UZB: "UZ", JOR: "JO", QAT: "QA",
  UAE: "AE", AUS: "AU", NZL: "NZ", ENG: "GB", SCO: "GB", WAL: "GB",
  USA: "US", MEX: "MX", CAN: "CA", ARG: "AR", BRA: "BR", COL: "CO",
  ECU: "EC", VEN: "VE", PER: "PE", BOL: "BO", PAN: "PA", HON: "HN",
  GUA: "GT", CUW: "CW", FRA: "FR", ESP: "ES", ITA: "IT", BEL: "BE",
  AUT: "AT", POL: "PL", SRB: "RS", UKR: "UA", NOR: "NO", SWE: "SE",
  FIN: "FI", IRL: "IE", GRE: "GR", TUR: "TR", CZE: "CZ", SVK: "SK",
  SVN: "SI", ROU: "RO", HUN: "HU", ALB: "AL", GEO: "GE",
};

// UK home nations get their real flags (emoji tag sequences).
const TAG_FLAGS: Record<string, string> = {
  ENG: "🏴󠁧󠁢󠁥󠁮󠁧󠁿",
  SCO: "🏴󠁧󠁢󠁳󠁣󠁴󠁿",
  WAL: "🏴󠁧󠁢󠁷󠁬󠁳󠁿",
};

export function flagFor(code: string): string {
  if (TAG_FLAGS[code]) return TAG_FLAGS[code];
  const iso = FIFA_TO_ISO2[code] ?? (code.length === 3 ? code.slice(0, 2) : code);
  if (!/^[A-Z]{2}$/.test(iso)) return "🏆";
  const points = [...iso].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65);
  return String.fromCodePoint(...points);
}

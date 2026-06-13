// Claude curates the day's raw headlines into original, plain-language talking
// points (the genuine "on the ground" buzz). Output is ORIGINAL synthesis of
// facts in the headlines — not copied wording. Returns [] on any failure so
// the digest falls back to the attributed headline list.

const MODEL = "claude-haiku-4-5-20251001";

const SYSTEM =
  "You curate a World Cup morning briefing for a group of friends. From the raw " +
  "news headlines provided, pick the most genuinely interesting TALKING POINTS — " +
  "real storylines, standout performances, controversies, injuries, transfers, " +
  "records, off-pitch moments. SKIP: how-to-watch, streaming/apps, schedules, " +
  "plain match-result recaps, listicles, food/travel pieces, generic previews. " +
  "Write each as ONE short plain sentence IN YOUR OWN WORDS (do not copy headline " +
  "phrasing). No outlet names, no links, no numbering, no preamble. Only use facts " +
  "present in the headlines — never invent scores, events, or names. One talking " +
  "point per line. Return at most {N}; fewer is fine if fewer are interesting.";

export async function curateBuzz(headlines: string[], limit = 5): Promise<string[]> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key || headlines.length === 0) return [];
  try {
    const res = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 400,
        temperature: 0.3,
        system: SYSTEM.replace("{N}", String(limit)),
        messages: [{ role: "user", content: "Headlines:\n" + headlines.map((h) => "- " + h).join("\n") }],
      }),
    });
    if (!res.ok) return [];
    const j = await res.json();
    const text: string = j?.content?.[0]?.text ?? "";
    return text
      .split("\n")
      .map((l) => l.replace(/^\s*[-*•\d.]+\s*/, "").trim())
      .filter((l) => l.length > 0)
      .slice(0, limit);
  } catch {
    return [];
  }
}

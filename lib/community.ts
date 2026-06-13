// "On the ground" — wide community buzz via Google News RSS (auth-free, many
// outlets + fan blogs). Aggregation pattern: HEADLINE + source + link only,
// never article bodies (publisher copyright). "raw" = minimal filtering.

const ENTITIES: Record<string, string> = {
  "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'", "&#x27;": "'", "&apos;": "'",
};
function decode(s: string): string {
  return s
    .replace(/<!\[CDATA\[(.*?)\]\]>/gs, "$1")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&[a-z#0-9]+;/gi, (m) => ENTITIES[m.toLowerCase()] ?? m)
    .trim();
}

export interface NewsItem {
  headline: string;
  source: string;
  url: string;
}

/** Pure parser (testable): RSS xml -> items. Strips Google's trailing " - Source". */
export function parseGoogleNews(xml: string, limit = 6): NewsItem[] {
  const items = xml.match(/<item>([\s\S]*?)<\/item>/g) ?? [];
  const out: NewsItem[] = [];
  const seen = new Set<string>();
  for (const it of items) {
    const t = it.match(/<title>([\s\S]*?)<\/title>/);
    const l = it.match(/<link>([\s\S]*?)<\/link>/);
    const s = it.match(/<source[^>]*>([\s\S]*?)<\/source>/);
    if (!t) continue;
    const source = s ? decode(s[1]) : "";
    let headline = decode(t[1]);
    if (source && headline.endsWith(" - " + source)) headline = headline.slice(0, -(source.length + 3)).trim();
    const key = headline.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 38);
    if (!headline || seen.has(key)) continue;
    seen.add(key);
    out.push({ headline: headline.slice(0, 95), source, url: l ? decode(l[1]) : "" });
    if (out.length >= limit) break;
  }
  return out;
}

export async function fetchCommunityBuzz(limit = 6): Promise<NewsItem[]> {
  try {
    // No "when:" operator — it's flaky and sometimes returns an empty feed.
    // Google News RSS already orders by recency; a browser UA avoids empties.
    const url = "https://news.google.com/rss/search?q=" + encodeURIComponent("FIFA World Cup 2026") + "&hl=en-IN&gl=IN&ceid=IN:en";
    const res = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36" },
    });
    if (!res.ok) return [];
    return parseGoogleNews(await res.text(), limit);
  } catch {
    return [];
  }
}

import { describe, expect, it } from "vitest";
import { parseGoogleNews } from "./community";

const xml = `<rss><channel>
<item><title>Brazil thrash Morocco 3-0 - BBC Sport</title><link>https://x/1</link><source url="http://bbc.co.uk">BBC Sport</source></item>
<item><title>Messi&#39;s magic &amp; more - Goal.com</title><link>https://x/2</link><source url="http://goal.com">Goal.com</source></item>
<item><title>Brazil thrash Morocco 3-0 - ESPN</title><link>https://x/3</link><source url="http://espn.com">ESPN</source></item>
</channel></rss>`;

describe("parseGoogleNews", () => {
  it("strips trailing source, decodes entities, dedupes, caps", () => {
    const out = parseGoogleNews(xml, 6);
    expect(out[0]).toEqual({ headline: "Brazil thrash Morocco 3-0", source: "BBC Sport", url: "https://x/1" });
    expect(out[1].headline).toBe("Messi's magic & more");
    // 3rd item is a dup headline (different outlet) -> deduped
    expect(out.length).toBe(2);
  });
  it("respects the limit", () => {
    expect(parseGoogleNews(xml, 1).length).toBe(1);
  });
});

describe("parseGoogleNews near-duplicate collapse", () => {
  it("collapses same-match highlights from different outlets", () => {
    const xml = `<rss><channel>
    <item><title>USA vs Paraguay highlights, FIFA World Cup 2026 - The Hindu</title><link>https://a</link><source>The Hindu</source></item>
    <item><title>USA vs Paraguay Highlights, FIFA World Cup 2026: Balogun brace - TOI</title><link>https://b</link><source>TOI</source></item>
    </channel></rss>`;
    expect(parseGoogleNews(xml, 6).length).toBe(1);
  });
});

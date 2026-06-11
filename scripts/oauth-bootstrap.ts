// One-time OAuth bootstrap for the dedicated app Google account.
// Prereq: OAuth client (Desktop) created, consent screen set to "In production"
// (unverified is fine — only the app account consents; Testing mode kills
// refresh tokens after 7 days, fatal for a 5-week tournament).
//
// Run: GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... bun scripts/oauth-bootstrap.ts
// Then put the printed refresh token into Vercel env as GOOGLE_REFRESH_TOKEN.

import { auth as gauth } from "@googleapis/calendar";
import { createServer } from "node:http";

const CLIENT_ID = process.env.GOOGLE_CLIENT_ID!;
const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET!;
const PORT = 53682;
const REDIRECT = `http://127.0.0.1:${PORT}/callback`;

async function main() {
  if (!CLIENT_ID || !CLIENT_SECRET) {
    console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET.");
    process.exit(1);
  }
  const oauth2 = new gauth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT);
  const url = oauth2.generateAuthUrl({
    access_type: "offline",
    prompt: "consent",
    scope: ["https://www.googleapis.com/auth/calendar"],
  });
  console.log("\nOpen this URL in a browser where the APP account is signed in:\n\n" + url + "\n");

  const code = await new Promise<string>((resolve) => {
    const server = createServer((req, res) => {
      const u = new URL(req.url ?? "/", REDIRECT);
      const c = u.searchParams.get("code");
      res.end(c ? "Done — return to the terminal." : "No code.");
      if (c) {
        server.close();
        resolve(c);
      }
    }).listen(PORT);
  });

  const { tokens } = await oauth2.getToken(code);
  console.log("\nGOOGLE_REFRESH_TOKEN=" + tokens.refresh_token);
  console.log("\nStore it in .env.local and Vercel env. Token liveness is part of the daily digest check.");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

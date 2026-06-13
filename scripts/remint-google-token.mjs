// One-time Google OAuth refresh-token re-mint (Desktop client, loopback flow).
// Reads GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET from .env.local — no secrets in
// this file. Opens the consent screen, captures a fresh refresh token, writes it
// back into .env.local in place, and drops it at /tmp/wc26_new_rt (mode 600) so
// the caller can push it to Vercel. Prints no token to stdout.
//
// Usage:  bun run scripts/remint-google-token.mjs
// Why:    a refresh token minted while the app was in "Testing" expires in 7
//         days. Re-mint while the app is "In production" to get a non-expiring one.

import http from "node:http";
import { exec } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const ENV_PATH = path.resolve(process.cwd(), ".env.local");
const BRIDGE = path.join(os.tmpdir(), "wc26_new_rt");
const PORT = 8765;
const REDIRECT = `http://localhost:${PORT}`;
const SCOPE = "https://www.googleapis.com/auth/calendar";

function readEnv() {
  const out = {};
  for (const line of fs.readFileSync(ENV_PATH, "utf8").split("\n")) {
    const t = line.trim();
    if (!t || t.startsWith("#") || !t.includes("=")) continue;
    const i = line.indexOf("=");
    let v = line.slice(i + 1).trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    out[line.slice(0, i).trim()] = v;
  }
  return out;
}

const env = readEnv();
const CLIENT_ID = env.GOOGLE_CLIENT_ID;
const CLIENT_SECRET = env.GOOGLE_CLIENT_SECRET;
if (!CLIENT_ID || !CLIENT_SECRET) {
  console.error("FATAL: GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET missing in .env.local");
  process.exit(1);
}

const authUrl =
  "https://accounts.google.com/o/oauth2/v2/auth?" +
  new URLSearchParams({
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    response_type: "code",
    scope: SCOPE,
    access_type: "offline",
    prompt: "consent", // force a brand-new refresh token
  }).toString();

function writeBackEnv(token) {
  const lines = fs.readFileSync(ENV_PATH, "utf8").split("\n");
  let found = false;
  const next = lines.map((l) => {
    if (l.trim().startsWith("GOOGLE_REFRESH_TOKEN=")) {
      found = true;
      return `GOOGLE_REFRESH_TOKEN=${token}`;
    }
    return l;
  });
  if (!found) next.push(`GOOGLE_REFRESH_TOKEN=${token}`);
  fs.copyFileSync(ENV_PATH, ENV_PATH + ".bak");
  fs.writeFileSync(ENV_PATH, next.join("\n"));
  fs.writeFileSync(BRIDGE, token, { mode: 0o600 });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, REDIRECT);
  const err = url.searchParams.get("error");
  const code = url.searchParams.get("code");
  if (err) {
    res.end("Auth error: " + err + ". Close this tab.");
    console.error("OAUTH_ERROR:" + err);
    server.close(); process.exit(1);
  }
  if (!code) { res.statusCode = 200; res.end("waiting…"); return; }
  try {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET,
        redirect_uri: REDIRECT, grant_type: "authorization_code",
      }),
    });
    const t = await r.json();
    if (!t.refresh_token) {
      res.end("No refresh_token returned — check the terminal.");
      console.error("NO_REFRESH_TOKEN error=" + (t.error || "") + " " + (t.error_description || ""));
      server.close(); process.exit(1);
    }
    writeBackEnv(t.refresh_token);
    res.end("✅ New token captured and saved. Close this tab and return to Claude.");
    console.log("REMINT_OK scope=" + (t.scope || "") + " token_type=" + (t.token_type || ""));
    server.close(); process.exit(0);
  } catch (e) {
    res.end("Token exchange failed: " + e);
    console.error("EXCHANGE_FAIL:" + e);
    server.close(); process.exit(1);
  }
});

server.listen(PORT, () => {
  console.log("Listening on " + REDIRECT + " — opening Google consent in your browser…");
  console.log("If it does not open, paste this into Chrome:\n" + authUrl);
  exec(`open "${authUrl}"`);
});

// Safety timeout so we never hang forever.
setTimeout(() => { console.error("TIMEOUT: no consent within 4 minutes."); process.exit(2); }, 240000);

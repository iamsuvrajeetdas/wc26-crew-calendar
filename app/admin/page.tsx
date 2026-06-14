"use client";

// Admin dashboard — verdict first (Design F4), then sources, quota, crew.
// Access: /admin?t=<ADMIN_TOKEN>. Phone-glance friendly.

import { useCallback, useEffect, useState } from "react";

interface AdminData {
  verdict: "OK" | "DEGRADED" | "DOWN" | "COLD";
  cap?: number;
  failing: string | null;
  tickAgeS: number | null;
  sources: { source: string; at: string | null; ok: boolean | null }[];
  quota: { writes: number; budget: number | null };
  crew: { id: string; name: string; charm?: string; claimed: boolean; calendarReady: boolean; events: number; evangelist?: boolean }[];
}

const VERDICT_BG: Record<string, string> = {
  OK: "var(--pitch-bright)",
  DEGRADED: "#e6a700",
  DOWN: "var(--card-red)",
  COLD: "#666",
};

function ago(at: string | null): string {
  if (!at) return "never";
  const s = Math.round((Date.now() - Date.parse(at)) / 1000);
  if (s < 90) return `${s}s ago`;
  if (s < 5400) return `${Math.round(s / 60)}m ago`;
  return `${Math.round(s / 3600)}h ago`;
}

export default function AdminPage() {
  const [data, setData] = useState<AdminData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [token, setToken] = useState("");

  const load = useCallback((t: string) => {
    fetch(`/api/admin?t=${encodeURIComponent(t)}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(r.status === 401 ? "Wrong admin token." : "Load failed.");
        return r.json();
      })
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    const t = new URLSearchParams(window.location.search).get("t") ?? "";
    setToken(t);
    if (t) {
      load(t);
      const i = setInterval(() => load(t), 30_000);
      return () => clearInterval(i);
    }
  }, [load]);

  const [msg, setMsg] = useState("");
  const [sending, setSending] = useState<string | null>(null);

  const broadcast = async () => {
    if (msg.trim().length < 2) return;
    setSending("sending…");
    const r = await fetch(`/api/admin?t=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "broadcast", message: msg }),
    }).then((x) => x.json()).catch(() => null);
    setSending(r?.ok ? `sent to ${r.sent} calendars — notifications fire ~2 min` : "failed");
    if (r?.ok) setMsg("");
  };

  const remove = async (friendId: string, name: string) => {
    if (!confirm(`Evict "${name}"? Their calendar and events are deleted.`)) return;
    await fetch(`/api/admin?t=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "remove", friendId }),
    });
    load(token);
  };

  const induct = async (friendId: string, on: boolean) => {
    const r = await fetch(`/api/admin?t=${encodeURIComponent(token)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: on ? "induct" : "uninduct", friendId }),
    }).then((x) => x.json()).catch(() => null);
    if (r?.error) alert(r.error);
    load(token);
  };

  if (error)
    return (
      <div className="shell">
        <div className="panel"><h2>Admin</h2><p>{error}</p></div>
      </div>
    );
  if (!data)
    return (
      <div className="shell">
        <div className="panel"><h2>Admin</h2><p className="sub">Loading… (needs ?t=ADMIN_TOKEN)</p></div>
      </div>
    );

  return (
    <div className="shell">
      <div
        className="panel"
        style={{ background: VERDICT_BG[data.verdict], color: "#fff", textAlign: "center" }}
      >
        <h2 style={{ fontSize: 34, margin: 0 }}>{data.verdict}</h2>
        <p style={{ margin: "4px 0 0", fontWeight: 700 }}>
          {data.failing ? `failing: ${data.failing}` : `last tick ${data.tickAgeS}s ago`} · writes today{" "}
          {data.quota.writes}/{data.quota.budget ?? "—"}
        </p>
      </div>

      <section className="panel">
        <h2>Sources</h2>
        {data.sources.map((s) => (
          <p key={s.source} style={{ display: "flex", justifyContent: "space-between", margin: "6px 0" }}>
            <b>{s.source}</b>
            <span>
              {s.ok === false ? "⚠️ " : ""}
              {ago(s.at)}
            </span>
          </p>
        ))}
      </section>

      <section className="panel">
        <h2>📣 Broadcast to all calendars</h2>
        <p className="sub">Pops a notification on every crew member&apos;s phone in ~2 minutes.</p>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={msg}
            onChange={(e) => setMsg(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && broadcast()}
            placeholder="Waka waka, kickoff in 30 — get to the screen!"
            maxLength={80}
            style={{ flex: 1, minWidth: 0, minHeight: 44, border: "2px solid var(--ink)", borderRadius: 10, padding: "0 10px", font: "inherit", fontWeight: 700 }}
          />
          <button className="chip on" style={{ minHeight: 44 }} onClick={broadcast}>Send</button>
        </div>
        {sending && <p className="sub" style={{ marginTop: 8 }}>{sending}</p>}
      </section>

      <section className="panel">
        <h2>Crew ({data.crew.length}/{data.cap ?? 35})</h2>
        {data.crew.map((f) => (
          <p key={f.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", margin: "6px 0" }}>
            <span>
              <b>{f.charm ? f.charm + " " : ""}{f.name}</b>{" "}
              <span style={{ opacity: 0.6, fontSize: 13 }}>
                {f.calendarReady ? "📅" : "⏳"} {f.events} events
              </span>
            </span>
            <span style={{ display: "flex", gap: 6 }}>
              <button
                className={`chip${f.evangelist ? " on" : ""}`}
                style={{ minHeight: 34, fontSize: 12 }}
                onClick={() => induct(f.id, !f.evangelist)}
                title="Hall of Fame: verify their tagged story, then induct"
              >
                {f.evangelist ? "🏆 in" : "induct"}
              </button>
              <button className="chip" style={{ minHeight: 34, fontSize: 12 }} onClick={() => remove(f.id, f.name)}>
                evict
              </button>
            </span>
          </p>
        ))}
      </section>
    </div>
  );
}

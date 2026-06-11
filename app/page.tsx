// Invite page — one job: claim your name (Design spec §Identity model).
// Build step 5 replaces the placeholder with the pre-seeded name grid.

export default function InvitePage() {
  return (
    <main style={{ maxWidth: 480, margin: "0 auto", padding: 24 }}>
      <h1>Your World Cup, in your calendar</h1>
      <p>
        Pick the matches you care about. They land in a calendar made for you — lineups an hour
        before kickoff, live score in the title, result after.
      </p>
      <p>
        <em>Name-claim grid lands here (build step 5).</em>
      </p>
      <p style={{ fontSize: 14, opacity: 0.7 }}>
        Not using Google Calendar? An .ics link (no live updates) will be here too.
      </p>
    </main>
  );
}

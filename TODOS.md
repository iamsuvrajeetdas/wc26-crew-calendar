# TODOS — WC26 Crew Calendar
Deferred by /autoplan CEO review, 2026-06-12. Format: what/why/effort/priority.

- [ ] **Skip-overnight-kickoffs picker filter** — convenience filter hiding matches that kick off 00:00-07:00 viewer-local. Why: late-night US/MEX/CAN kickoffs for non-American friends. Effort: S (CC: S). P3. Context: Google Calendar already renders local times; this is picker sugar only. Start in picker query params.
- [ ] **Group-standings snapshot in post-match descriptions** — after each group game, append the updated group table. Why: saves a Google. Effort: S-M (CC: S). P3. Revisit ~June 20 if sync engine stable. Context: standings already ingested for scenarios; tie-display edge cases are the work. Blocked by: stable reconciler.
- [ ] **TV/streaming info per country** — broadcaster per match in description. Why: "where do I watch" is the #2 question. Effort: M (CC: S-M). P3. Context: no free reliable API found; would need manual table per country. Don't build unless a free source appears.
- [ ] **Tournament recap page ("your WC diary")** — per-friend recap of picked matches, results, alerts received. Why: end-of-tournament delight + shareable. Effort: M (CC: S). P3. Context: all data already in DB; build after July 19 if motivation survives.

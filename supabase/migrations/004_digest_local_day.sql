-- Per-friend digest delivery: the local calendar day (YYYY-MM-DD in the friend's
-- own timezone) of the last digest we sent them. Guards one digest per friend
-- per local day, so each friend gets their morning digest at ~10am THEIR time
-- (not a single global UTC fire). null = never sent. Read migration-safe in code.
alter table friends add column if not exists last_digest_day text;

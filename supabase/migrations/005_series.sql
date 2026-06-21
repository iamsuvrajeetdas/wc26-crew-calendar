-- F1 / series spine — the schema half of the C1 leak guard.
-- ADDITIVE + deploy-ordering: the guarded fan-out code reads series='wc26', so
-- this migration MUST land BEFORE that code deploys (apply manually, then push).
-- Existing rows backfill to 'wc26' via the NOT NULL DEFAULT, so every current
-- WC26 row stays in every WC26 calendar untouched.

alter table matches add column if not exists series text not null default 'wc26';
-- F1 sessions carry a pre-rendered label (e.g. "Austrian GP — Race"); soccer rows leave it null.
alter table matches add column if not exists label text;

-- Per-friend opt-out of an optional series (presence of a row = hidden for that friend).
-- The first three series are added silently; this is how a friend unchecks F1.
create table if not exists friend_series_hidden (
  friend_id  uuid        not null references friends(id) on delete cascade,
  series     text        not null,
  created_at timestamptz not null default now(),
  unique (friend_id, series)
);

create index if not exists matches_series_idx on matches (series);

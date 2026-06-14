-- F1 (and future series) demand probe — the done-page upvote.
-- One row = a friend wants that series tracked next. Toggle = delete the row.
-- friend_id is nullable + voter_key reserved so a cold (non-friend) visitor can
-- vote later without a migration; v0 records only token-identified friends.
-- unique(friend_id, series) is the idempotency keystone: one vote per friend per
-- series (so the tally can't be inflated). on delete cascade keeps the admin
-- evict path clean (deleting a friend removes their votes).
create table if not exists series_votes (
  friend_id uuid references friends(id) on delete cascade,
  series text not null,                 -- 'f1' | (future) 'cricket' | ...
  voter_key text,                       -- anon fallback when friend_id is null
  created_at timestamptz not null default now(),
  unique (friend_id, series)
);
create index if not exists series_votes_series_idx on series_votes (series);

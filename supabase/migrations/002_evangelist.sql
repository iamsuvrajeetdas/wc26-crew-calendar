-- Hall of Fame (creator loop): induction timestamp.
-- null = not in the Hall of Fame. A set value = inducted, and the value itself
-- is the rank order (earliest = #1, permanent). The founder verifies a tagged
-- Instagram story, then inducts via the admin panel (sets this to now()).
alter table friends add column if not exists evangelist_at timestamptz;

-- WC26 Crew Calendar — schema v1 (additive-only migrations from here on).

create table matches (
  id text primary key,                  -- football-data.org match id (authoritative)
  espn_event_id text unique,            -- crosswalk (Eng A1), filled at spike
  state text not null default 'scheduled',
  kickoff_utc timestamptz not null,
  stage text not null,
  group_name text,
  home_code text not null,              -- placeholder slots allowed ("1A", "W49")
  home_name text not null,
  home_placeholder boolean not null default false,
  away_code text not null,
  away_name text not null,
  away_placeholder boolean not null default false,
  score jsonb,                          -- {home,away,pens?,aet?}
  clock jsonb,                          -- ClockState
  lineups jsonb,
  scorers jsonb,
  venue text,
  city text,
  venue_tz_label text,
  fetched_at_utc timestamptz,           -- stale-write guard (Eng E4)
  updated_at timestamptz not null default now()
);
create index on matches (kickoff_utc);
create index on matches (state);

create table friends (
  id uuid primary key default gen_random_uuid(),
  display_name text not null unique,    -- pre-seeded by builder; NO email (cid-link sharing)
  invite_token text not null unique,    -- 128-bit, issued at name claim
  claimed_at timestamptz,
  calendar_id text,                     -- pre-created google calendar (Design F5/F6)
  created_at timestamptz not null default now()
);

create table picks (
  friend_id uuid not null references friends(id),
  match_id text not null references matches(id),
  created_at timestamptz not null default now(),
  primary key (friend_id, match_id)
);

create table follows (
  friend_id uuid not null references friends(id),
  team_code text not null,
  primary key (friend_id, team_code)
);

-- The idempotency keystone (plan §event_mappings).
create table event_mappings (
  match_id text not null,               -- or alert/scenario anchor id
  friend_id uuid not null references friends(id),
  calendar_id text not null,
  google_event_id text not null,
  event_kind text not null default 'match',  -- match | alert | scenario
  last_synced_hash text,
  last_applied_fetched_at timestamptz,  -- stale-write guard
  updated_at timestamptz not null default now(),
  primary key (match_id, friend_id, event_kind)
);

-- Shard leases + observability in one place (plan §sync_log).
create table sync_log (
  id bigint generated always as identity primary key,
  tick_id text,
  shard_id text,
  source text,                          -- fdorg | espn | gcal | tick
  ok boolean,
  detail jsonb,
  created_at timestamptz not null default now()
);
create index on sync_log (created_at desc);

create table shard_leases (
  shard_id text primary key,
  holder text,
  lease_expires_at timestamptz
);

-- Atomic claim (Eng E4): single conditional UPDATE ... RETURNING.
-- Usage: select * from try_claim_shard('m:12345', 'worker-abc', interval '45 seconds');
create or replace function try_claim_shard(p_shard text, p_holder text, p_ttl interval)
returns boolean language sql as $$
  insert into shard_leases (shard_id, holder, lease_expires_at)
  values (p_shard, p_holder, now() + p_ttl)
  on conflict (shard_id) do update
    set holder = excluded.holder, lease_expires_at = excluded.lease_expires_at
    where shard_leases.lease_expires_at < now()
  returning true;
$$;

create table quota_days (
  day_utc date primary key,
  writes int not null default 0,
  budget int not null default 8000     -- placeholder; set empirically by spike write soak
);

create table adapter_health (
  source text primary key,              -- espn | fdorg
  enabled boolean not null default true,
  last_ok_at timestamptz,
  last_error text
);
alter table friends add column if not exists timezone text;

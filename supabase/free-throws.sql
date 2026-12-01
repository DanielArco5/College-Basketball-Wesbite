-- Free throws, one row per attempt, grouped into trips to the line.
--
-- Run once in the Supabase SQL editor. Safe to run again.
--
-- A table of its own on purpose: everything that reads shot_events (zone
-- counts, points per shot, the charts) assumes every row there is a
-- field goal. Filled by scripts/ingest-shots.ts on every import and, for
-- days imported before this existed, by scripts/backfill-free-throws.ts
-- from the raw plays kept in ingest_raw. 2026-27 onward only.

create table if not exists free_throw_events (
  source_play_id    text primary key,          -- CBBD play sourceId; idempotency key
  play_id           bigint,
  game_id           integer references games(id) on delete cascade,
  season            smallint not null,

  team_id           integer references teams(id),
  opponent_id       integer references teams(id),
  is_home           boolean,

  player_id         integer references players(id),
  player_name       text,

  period            smallint,
  clock             text,
  seconds_remaining integer,

  made              boolean not null,
  shot_no           smallint not null,         -- the 1 in "free throw 1 of 2"
  of_n              smallint not null,         -- the 2

  -- The trip this attempt belongs to: the source_play_id of its "1 of N".
  trip_id           text not null,
  -- two | three | and_one | one_miss | one_made
  --   and_one   1 of 1 right after the shooter's own made basket: part of
  --             that basket's possession, not a new one
  --   one_miss  any other missed 1 of 1: the front end of a one-and-one
  --             (a made front end is recorded as "1 of 2", so it's a `two`)
  --   one_made  any other made 1 of 1: technicals and the like
  trip_kind         text not null,

  created_at        timestamptz default now()
);

create index if not exists ft_player_idx on free_throw_events (season, player_id);
create index if not exists ft_team_idx   on free_throw_events (season, team_id);
create index if not exists ft_game_idx   on free_throw_events (game_id);

alter table free_throw_events enable row level security;
revoke all on free_throw_events from anon, authenticated;
grant all on free_throw_events to service_role;

notify pgrst, 'reload schema';

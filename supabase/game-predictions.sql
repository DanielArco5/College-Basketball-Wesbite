-- ============================================================
-- Game predictions: what the ratings expected of each game, saved
-- before it tipped, so the model can be scored against the result.
--
-- Run once in the Supabase SQL editor. Safe to run again.
--
-- One row per game, written the first time the game is seen on the
-- schedule and never changed afterwards: a prediction that could be
-- rewritten after the final score would prove nothing. The result is
-- not stored here; join to games on the ESPN id.
--
-- The game's row in games may not exist yet when the prediction is
-- written (games are added as they finish), so this table is keyed
-- on the ESPN id and does not reference games.
-- ============================================================

create table if not exists game_predictions (
  source_id        text        primary key,          -- ESPN game id, as games.source_id
  season           smallint    not null,
  start_date       timestamptz not null,             -- scheduled tip
  home_team_id     integer     not null references teams(id),
  away_team_id     integer     not null references teams(id),
  neutral          boolean     not null default false,

  -- The published ratings the prediction was made from.
  snapshot_day     date        not null,             -- formula_snapshots.day
  home_rating      real        not null,
  away_rating      real        not null,
  home_edge        real        not null,             -- points given for home court; 0 if neutral

  -- Home score minus away score, in points.
  predicted_margin real        not null,
  home_win_prob    real        check (home_win_prob between 0 and 1),

  predicted_at     timestamptz not null default now(),

  -- A prediction made after the tip is not a prediction.
  constraint game_predictions_before_tip check (predicted_at < start_date)
);

create index if not exists game_predictions_season_date_idx
  on game_predictions (season, start_date);

-- Written and read by the scripts only, like formula_snapshots.
alter table game_predictions enable row level security;
revoke all on game_predictions from anon, authenticated;
grant all on game_predictions to service_role;


-- ── Scoring it ────────────────────────────────────────────────
-- Each finished game beside its prediction. miss is how far off the
-- margin was; picked_winner is whether the favourite won.

create or replace view game_prediction_results
with (security_invoker = true) as
select
  p.source_id,
  p.season,
  p.start_date,
  p.home_team_id,
  p.away_team_id,
  p.neutral,
  p.predicted_margin,
  p.home_win_prob,
  g.home_points - g.away_points                               as actual_margin,
  (g.home_points - g.away_points) - p.predicted_margin        as miss,
  (p.predicted_margin > 0) = (g.home_points > g.away_points)  as picked_winner
from game_predictions p
join games g on g.source_id = p.source_id
where g.status = 'final'
  and g.home_points is not null
  and g.away_points is not null;

revoke all on game_prediction_results from anon, authenticated;
grant select on game_prediction_results to service_role;

-- Check it:
--   select count(*) from game_predictions;
--   select count(*), round(avg(abs(miss))::numeric, 1) as avg_miss,
--          round(avg(picked_winner::int)::numeric, 3) as winners
--   from game_prediction_results;

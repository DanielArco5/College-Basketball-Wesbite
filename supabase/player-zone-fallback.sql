-- ============================================================
-- Player zone stats: never drop a whole zone
-- Run once in the Supabase SQL editor. Safe to run again.
-- ============================================================
--
-- player_zone_stats shrinks each player's FG% in a zone toward the
-- league's, by a strength (k) fitted from players with 20+ attempts
-- there (zone_priors). Early in a season no one has 20 attempts from a
-- corner, so that zone has no fitted k, and the old inner join then
-- dropped every player's row for it: all of 2026-27's right-corner
-- threes were missing from player pages through November.
--
-- Now a zone without a fitted k uses the league rate as its mean and a
-- fixed k of 20, and every zone a player has shot from gets a row.
--
-- If the drop fails because something depends on the view, nothing is
-- changed: tell whoever maintains this, don't add CASCADE.

begin;

drop materialized view if exists player_zone_stats;

create materialized view player_zone_stats as
with raw as (
  select s.season, s.player_id, s.player_name, s.team_id, s.zone,
         count(*)                                   as attempts,
         sum(case when s.made then 1 else 0 end)    as makes
  from shot_events s
  join teams t on t.id = s.team_id
  where s.zone is not null
    and s.player_id is not null
    and t.is_d1
  group by s.season, s.player_id, s.player_name, s.team_id, s.zone
),
shrunk as (
  select r.*, b.fg_pct as league_fg_pct,
         (r.makes + coalesce(p.k, 20) * coalesce(p.prior_mean, b.fg_pct))
           / (r.attempts + coalesce(p.k, 20))       as fg_pct
  from raw r
  join zone_baselines   b on b.season = r.season and b.zone = r.zone
  left join zone_priors p on p.season = r.season and p.zone = r.zone
)
select
  season, player_id, player_name, team_id, zone, attempts, makes,
  makes::numeric / attempts          as raw_fg_pct,
  fg_pct,
  league_fg_pct,
  fg_pct - league_fg_pct             as fg_pct_vs_league,
  case
    when attempts < 5 then 'gray'
    when fg_pct - league_fg_pct >=  0.06 then 'hot'
    when fg_pct - league_fg_pct >=  0.02 then 'warm'
    when fg_pct - league_fg_pct <= -0.06 then 'cold'
    when fg_pct - league_fg_pct <= -0.02 then 'cool'
    else 'neutral'
  end                                as color_bucket
from shrunk;

-- One row per player, team and zone: a mid-season transfer has a row
-- for each team he shot for.
create unique index player_zone_stats_key
  on player_zone_stats (season, player_id, team_id, zone);
create index player_zone_stats_team_idx
  on player_zone_stats (season, team_id);

grant select on player_zone_stats to anon, authenticated, service_role;

commit;

notify pgrst, 'reload schema';

-- ── Check ──────────────────────────────────────────────────────────
--   select season, zone, count(*) from player_zone_stats group by 1, 2 order by 1, 2;
-- Every season should list all eight zones.

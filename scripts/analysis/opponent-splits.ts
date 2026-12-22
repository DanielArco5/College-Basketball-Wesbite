/**
 * Who they do it against: every team and every 20-minute player, split
 * by how good the opponent is (our ratings: top 50, 51-150, 151+) and
 * by home, away and neutral floor.
 *
 *   npm run analysis -- opponent-splits [--season 2027] [--all] [--refresh]
 */

import { boards, context, events, extremity, headlines, neutralGames, pct, read, round, scaleLine, table, teamCols, writeCsv, type Headline, type Options } from "./shared";

const TIERS = ["top50", "mid", "rest"] as const;
type Tier = (typeof TIERS)[number];
const SITES = ["home", "away", "neutral"] as const;
type Site = (typeof SITES)[number];
const MIN_MPG = 20;
const MIN_TIER_GAMES = 3;

type Eff = { games: Record<string, Record<string, [number, number, number, number]>> };
/** game, team, fgm, fga, three made, three attempted, (unused), ftm, fta, points */
type PlayerGame = [number, number, number, number, number, number, number, number, number, number];

export async function opponentSplits(o: Options) {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const games = new Map(ev.games.map((g) => [g.id, g]));
  const neutral = neutralGames(o.season, ev.games);
  const eff = read<Eff>(o.season, "eff.json");
  const tierOf = (opp: number): Tier | null => {
    const rk = ctx.ratings.get(opp)?.rk;
    return rk == null ? null : rk <= 50 ? "top50" : rk <= 150 ? "mid" : "rest";
  };
  const siteOf = (game: number, team: number): Site | null => {
    const g = games.get(game);
    return !g ? null : neutral.has(game) ? "neutral" : g.home_team_id === team ? "home" : "away";
  };

  // ── Teams ──
  type Acc = { g: number; pts: number; poss: number; opp: number; oppPoss: number; w: number };
  const acc = (): Acc => ({ g: 0, pts: 0, poss: 0, opp: 0, oppPoss: 0, w: 0 });
  const teams = new Map<number, Record<Tier | Site, Acc>>();
  for (const [game, sides] of Object.entries(eff.games)) {
    const ids = Object.keys(sides).map(Number);
    if (ids.length !== 2 || !ids.every((id) => ctx.d1.has(id))) continue;
    for (const id of ids) {
      const other = ids.find((x) => x !== id)!;
      const [mine, theirs] = [sides[id], sides[other]];
      if (!mine[3] || !theirs[3]) continue;
      let t = teams.get(id);
      if (!t) teams.set(id, (t = Object.fromEntries([...TIERS, ...SITES].map((k) => [k, acc()])) as Record<Tier | Site, Acc>));
      for (const k of [tierOf(other), siteOf(Number(game), id)]) {
        if (!k) continue;
        const a = t[k];
        a.g++;
        a.pts += mine[2];
        a.poss += mine[3];
        a.opp += theirs[2];
        a.oppPoss += theirs[3];
        if (mine[2] > theirs[2]) a.w++;
      }
    }
  }
  const net = (a: Acc) => (a.poss && a.oppPoss ? 100 * (a.pts / a.poss - a.opp / a.oppPoss) : null);
  const teamRows = [...teams.entries()].map(([id, t]) => ({
    ...teamCols(ctx, id),
    ...Object.fromEntries([...TIERS, ...SITES].flatMap((k) => [[`${k}_games`, t[k].g], [`${k}_record`, `${t[k].w}-${t[k].g - t[k].w}`], [`${k}_net`, net(t[k]) == null ? null : round(net(t[k])!, 1)]])) as Record<`${Tier | Site}_games`, number> & Record<`${Tier | Site}_record`, string> & Record<`${Tier | Site}_net`, number | null>,
    top50_minus_rest: net(t.top50) != null && net(t.rest) != null ? round(net(t.top50)! - net(t.rest)!, 1) : null,
    home_minus_away: net(t.home) != null && net(t.away) != null ? round(net(t.home)! - net(t.away)!, 1) : null,
    small_sample: false,
  })).sort((a, b) => (b.top50_net ?? -999) - (a.top50_net ?? -999));

  // ── Players ──
  type P = { g: number; pts: number; fgm: number; fga: number; three: number; fta: number };
  const p0 = (): P => ({ g: 0, pts: 0, fgm: 0, fga: 0, three: 0, fta: 0 });
  const log = read<Record<string, PlayerGame[]>>(o.season, "player-games.json");
  const playerRows = Object.entries(log).flatMap(([key, list]) => {
    const id = Number(key);
    const b = ctx.box.get(id);
    if (!b || !b.games || b.minutes / b.games < MIN_MPG || !ctx.d1.has(b.team_id)) return [];
    const by = Object.fromEntries([...TIERS, ...SITES].map((k) => [k, p0()])) as Record<Tier | Site, P>;
    for (const [game, team, fgm, fga, threeM, , , , fta, pts] of list) {
      const g = games.get(game);
      if (!g) continue;
      const opp = g.home_team_id === team ? g.away_team_id : g.home_team_id;
      for (const k of [tierOf(opp), siteOf(game, team)]) {
        if (!k) continue;
        const a = by[k];
        a.g++;
        a.pts += pts;
        a.fgm += fgm;
        a.fga += fga;
        a.three += threeM;
        a.fta += fta;
      }
    }
    const ppg = (a: P) => (a.g ? a.pts / a.g : null);
    // True shooting: points per two shooting chances.
    const ts = (a: P) => (a.fga + 0.44 * a.fta > 0 ? a.pts / (2 * (a.fga + 0.44 * a.fta)) : null);
    const rest: P = { g: by.mid.g + by.rest.g, pts: by.mid.pts + by.rest.pts, fgm: by.mid.fgm + by.rest.fgm, fga: by.mid.fga + by.rest.fga, three: 0, fta: by.mid.fta + by.rest.fta };
    return [{
      player: ctx.names.get(id) ?? `#${id}`, player_id: id, ...teamCols(ctx, b.team_id),
      ppg: round(b.points / b.games, 1), mpg: round(b.minutes / b.games, 1),
      ...Object.fromEntries([...TIERS, ...SITES].flatMap((k) => [[`${k}_games`, by[k].g], [`${k}_ppg`, ppg(by[k]) == null ? null : round(ppg(by[k])!, 1)], [`${k}_fg`, `${by[k].fgm}/${by[k].fga}`], [`${k}_ts`, ts(by[k]) == null ? null : round(ts(by[k])!)]])) as Record<`${Tier | Site}_games`, number> & Record<`${Tier | Site}_ppg` | `${Tier | Site}_ts`, number | null> & Record<`${Tier | Site}_fg`, string>,
      others_games: rest.g, others_ppg: ppg(rest) == null ? null : round(ppg(rest)!, 1), others_ts: ts(rest) == null ? null : round(ts(rest)!),
      top50_shots: by.top50.fga,
      top50_ppg_minus_others: ppg(by.top50) != null && ppg(rest) != null ? round(ppg(by.top50)! - ppg(rest)!, 1) : null,
      small_sample: by.top50.fga < 25,
    }];
  }).sort((a, b) => (b.top50_ppg_minus_others ?? -999) - (a.top50_ppg_minus_others ?? -999));

  const tag = `opponent-splits-${o.season}`;
  console.log(`Opponent splits, ${o.season}: games between D-I teams; tiers are today's ratings (top 50, 51-150, 151+). ${neutral.size} neutral-floor games known.`);
  console.log(`CSV: ${writeCsv(`${tag}-teams`, teamRows)}`);
  console.log(`CSV: ${writeCsv(`${tag}-players`, playerRows)}`);
  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  boards(`Teams by net points per 100 possessions against the top 50 (${scope}; min. ${MIN_TIER_GAMES} such games)`, teamRows.filter((r) => (!o.highMajorOnly || r.high_major) && r.top50_games >= MIN_TIER_GAMES),
    ["team", "record", "our_rank", "top50_games", "top50_record", "top50_net", "mid_games", "mid_net", "rest_games", "rest_net", "top50_minus_rest", "home_net", "away_net", "neutral_net"]);
  const showP = playerRows.filter((r) => (!o.highMajorOnly || r.high_major) && r.top50_games >= MIN_TIER_GAMES && r.others_games >= MIN_TIER_GAMES);
  boards(`Players: scoring against the top 50 minus everyone else (${scope}; ${MIN_MPG}+ minutes a game, ${MIN_TIER_GAMES}+ games each way)`, showP,
    ["player", "team", "ppg", "top50_games", "top50_ppg", "top50_fg", "top50_ts", "others_games", "others_ppg", "others_ts", "top50_ppg_minus_others"]);
  table("Ranked teams by games against the top 50", teamRows.filter((r) => (r.our_rank ?? 999) <= 25 || r.ap_rank != null).sort((a, b) => a.top50_games - b.top50_games).slice(0, 10), ["team", "record", "our_rank", "top50_games", "top50_record", "mid_games", "rest_games"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const pool = playerRows.filter((r) => r.top50_games >= MIN_TIER_GAMES && r.others_games >= MIN_TIER_GAMES && r.top50_ppg_minus_others != null);
  const known = pool.filter((r) => ctx.notable(r.team_id));
  const gameSql = (id: number) => `
select s.game_id, s.start_date::date, s.opponent_id, t.school as opponent, s.minutes, s.points, s.fgm, s.fga, s.three_m, s.three_a, s.ftm, s.fta
from player_game_stats s left join teams t on t.id = s.opponent_id
where s.season = ${o.season} and s.player_id = ${id} order by s.start_date;
-- The tier is the opponent's rank in our ratings today (collegebasketballtalk.com/rankings/all).`;
  const drop = known.filter((r) => r.ppg >= 15).sort((a, b) => a.top50_ppg_minus_others! - b.top50_ppg_minus_others!)[0];
  if (drop)
    list.push({
      text: `${drop.player} (${drop.team}) averages ${drop.others_ppg} against teams outside our top 50. Against the top 50: ${drop.top50_ppg}, on ${drop.top50_fg} shooting in ${drop.top50_games} games.`,
      extreme: extremity(drop.top50_ppg_minus_others!, pool.map((r) => r.top50_ppg_minus_others!)),
      fan: ctx.playerTag(drop.player_id),
      scale: scaleLine(pool, (r) => r.top50_ppg_minus_others!, (r) => `${r.player}, ${r.team}`, (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`) + " (points a game against the top 50 minus everyone else)",
      sample: `${drop.top50_games} games and ${drop.top50_shots} shots against the top 50`,
      small: drop.small_sample,
      verify: gameSql(drop.player_id),
    });
  const rise = known.filter((r) => r.ppg >= 10)[0];
  if (rise && rise.top50_ppg_minus_others! > 0)
    list.push({
      text: `${rise.player} (${rise.team}) gets better as the opponent does: ${rise.top50_ppg!.toFixed(1)} points a game against our top 50 (${rise.top50_fg} shooting), ${rise.others_ppg!.toFixed(1)} against everyone else.`,
      extreme: extremity(rise.top50_ppg_minus_others!, pool.map((r) => r.top50_ppg_minus_others!)),
      fan: ctx.playerTag(rise.player_id),
      scale: scaleLine(pool, (r) => r.top50_ppg_minus_others!, (r) => `${r.player}, ${r.team}`, (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`) + " (points a game against the top 50 minus everyone else)",
      sample: `${rise.top50_games} games and ${rise.top50_shots} shots against the top 50`,
      small: rise.small_sample,
      verify: gameSql(rise.player_id),
    });
  const ranked = teamRows.filter((r) => (r.our_rank ?? 999) <= 25 || r.ap_rank != null);
  const soft = [...ranked].sort((a, b) => a.top50_games - b.top50_games || (a.our_rank ?? 999) - (b.our_rank ?? 999))[0];
  if (soft)
    list.push({
      text: soft.top50_games === 0
        ? `${soft.team} is ${soft.record} and No. ${soft.our_rank} in our ratings. It has not played a team in our top 50.`
        : `${soft.team} is ${soft.record} and No. ${soft.our_rank} in our ratings. It has played ${soft.top50_games} game${soft.top50_games === 1 ? "" : "s"} against our top 50 (${soft.top50_record}), the fewest of any ranked team.`,
      extreme: extremity(soft.top50_games, ranked.map((r) => r.top50_games)),
      fan: ctx.teamTag(soft.team_id),
      scale: scaleLine(ranked, (r) => r.top50_games, (r) => r.team, (v) => v.toFixed(1)) + " (games against the top 50, ranked teams)",
      sample: `${soft.top50_games + soft.mid_games + soft.rest_games} games against D-I teams`,
      small: false,
      verify: `
select g.start_date::date, case when g.home_team_id = ${soft.team_id} then a.school else h.school end as opponent, g.home_points, g.away_points
from games g join teams h on h.id = g.home_team_id join teams a on a.id = g.away_team_id
where g.season = ${o.season} and ${soft.team_id} in (g.home_team_id, g.away_team_id) and g.status = 'final' order by g.start_date;
-- Then look each opponent up in our ratings.`,
    });
  const tested = ranked.filter((r) => r.top50_games >= MIN_TIER_GAMES && r.top50_net != null).sort((a, b) => b.top50_net! - a.top50_net!)[0];
  if (tested) {
    const tp = teamRows.filter((r) => r.top50_games >= MIN_TIER_GAMES && r.top50_net != null);
    list.push({
      text: `${tested.team} is ${tested.top50_record} against our top 50 and has outscored those teams by ${tested.top50_net!.toFixed(1)} points per 100 possessions, the best of any ranked team with ${MIN_TIER_GAMES}+ such games.`,
      extreme: extremity(tested.top50_net!, tp.map((r) => r.top50_net!)),
      fan: ctx.teamTag(tested.team_id),
      scale: scaleLine(tp, (r) => r.top50_net!, (r) => r.team, (v) => `${v > 0 ? "+" : ""}${v.toFixed(1)}`) + " (net per 100 against the top 50)",
      sample: `${tested.top50_games} games`,
      small: false,
      verify: `-- Same schedule query as above with team id ${tested.team_id}; possessions are the site's estimate.`,
    });
  }
  headlines(tag, list, ["Tiers use today's ratings, so an opponent's tier can change from week to week.", `Players: ${MIN_MPG}+ minutes a game and ${MIN_TIER_GAMES}+ games on each side of the split.`, "Neutral floors come from the cached results file (ESPN's flag)."]);
}

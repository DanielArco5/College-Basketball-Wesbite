/**
 * Floor and ceiling: how much each team's offense and defense move from
 * game to game, and how much its results ride on the three.
 *
 *   npm run analysis -- volatility [--season 2027] [--all]
 *
 * Read from data/<season>/ only (eff.json has every game's points and
 * possessions; games.json has every game's threes).
 */

import { boards, context, extremity, headlines, mean, pct, read, round, scaleLine, sd, table, teamCols, writeCsv, type Headline, type Options } from "./shared";

const MIN_GAMES = 8;

type Eff = { league: { ppp: number }; games: Record<string, Record<string, [number, number, number, number]>> };
type Sched = Record<string, { id: number; date: string; opponent: string; taken: [number, number, number, number, number] | null }[]>;

function corr(a: number[], b: number[]) {
  const [ma, mb] = [mean(a), mean(b)];
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < a.length; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

export async function volatility(o: Options) {
  const ctx = context(o.season);
  const eff = read<Eff>(o.season, "eff.json");
  const sched = read<Sched>(o.season, "games.json");
  const league = eff.league.ppp;
  type G = { game: number; off: number; def: number; margin: number; three: number | null; opp: number };
  const byTeam = new Map<number, G[]>();
  for (const [game, sides] of Object.entries(eff.games)) {
    const ids = Object.keys(sides).map(Number);
    if (ids.length !== 2 || !ids.every((id) => ctx.d1.has(id))) continue;
    for (const id of ids) {
      const mine = sides[id];
      const theirs = sides[ids.find((x) => x !== id)!];
      if (!mine[3] || !theirs[3]) continue;
      const taken = sched[String(id)]?.find((g) => g.id === Number(game))?.taken;
      byTeam.set(id, [...(byTeam.get(id) ?? []), { game: Number(game), off: mine[2] / mine[3], def: theirs[2] / theirs[3], margin: mine[2] - theirs[2], three: taken && taken[3] ? taken[2] / taken[3] : null, opp: ids.find((x) => x !== id)! }]);
    }
  }
  const rows = [...byTeam.entries()].filter(([, g]) => g.length >= MIN_GAMES).map(([id, g]) => {
    const off = g.map((x) => x.off);
    const def = g.map((x) => x.def);
    const withThree = g.filter((x) => x.three != null);
    const worst = g.reduce((a, b) => (b.off < a.off ? b : a));
    const best = g.reduce((a, b) => (b.off > a.off ? b : a));
    return {
      ...teamCols(ctx, id),
      games: g.length,
      off_mean: round(mean(off)), off_sd: round(sd(off)), off_worst: round(worst.off), off_worst_vs: ctx.school(worst.opp), off_best: round(best.off), off_best_vs: ctx.school(best.opp),
      off_games_above_d1: round(off.filter((v) => v > league).length / g.length),
      def_mean: round(mean(def)), def_sd: round(sd(def)), def_worst: round(Math.max(...def)), def_best: round(Math.min(...def)),
      def_games_below_d1: round(def.filter((v) => v < league).length / g.length),
      three_margin_corr: withThree.length >= MIN_GAMES ? round(corr(withThree.map((x) => x.three!), withThree.map((x) => x.margin))) : null,
      small_sample: g.length < MIN_GAMES,
    };
  }).sort((a, b) => a.off_sd - b.off_sd);

  const tag = `volatility-${o.season}`;
  console.log(`Floor and ceiling, ${o.season}: points per possession game by game, games between D-I teams, teams with ${MIN_GAMES}+. D-I average ${league.toFixed(3)}.`);
  console.log(`CSV: ${writeCsv(tag, rows)}`);
  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const show = rows.filter((r) => !o.highMajorOnly || r.high_major);
  boards(`Offense, steadiest first (${scope})`, show, ["team", "record", "games", "off_mean", "off_sd", "off_worst", "off_worst_vs", "off_best", "off_games_above_d1", "def_mean", "def_sd", "three_margin_corr"]);
  table(`Highest floors: the worst offensive game of the season (${scope})`, [...show].sort((a, b) => b.off_worst - a.off_worst).slice(0, 15), ["team", "record", "games", "off_worst", "off_worst_vs", "off_mean"]);
  table(`Most tied to the three: a game's 3-point % against its margin (${scope})`, show.filter((r) => r.three_margin_corr != null).sort((a, b) => b.three_margin_corr! - a.three_margin_corr!).slice(0, 15), ["team", "record", "games", "three_margin_corr", "off_sd"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const known = rows.filter((r) => ctx.notable(r.team_id));
  const gameSql = (id: number) => `
-- Points by game from the box scores; possessions are the site's estimate (data/${o.season}/eff.json), so check points and the opponent here.
select g.id, g.start_date::date, case when g.home_team_id = ${id} then g.home_points else g.away_points end as pts,
       case when g.home_team_id = ${id} then g.away_points else g.home_points end as opp_pts,
       case when g.home_team_id = ${id} then g.away_team_id else g.home_team_id end as opponent_id
from games g where g.season = ${o.season} and ${id} in (g.home_team_id, g.away_team_id) and g.status = 'final' order by g.start_date;`;
  const means = rows.map((r) => r.off_mean);
  const floor = [...known].sort((a, b) => b.off_worst - a.off_worst)[0];
  if (floor) {
    const below = means.filter((m) => m < floor.off_worst).length / means.length;
    list.push({
      text: `${floor.team}'s worst offensive game this season (${floor.off_worst.toFixed(2)} points per possession, against ${floor.off_worst_vs}) would be a better-than-usual night for ${pct(below)} of Division I.`,
      extreme: extremity(floor.off_worst, rows.map((r) => r.off_worst)),
      fan: ctx.teamTag(floor.team_id),
      scale: scaleLine(rows, (r) => r.off_worst, (r) => r.team, (v) => v.toFixed(2)) + " (each team's worst game)",
      sample: `${floor.games} games`,
      small: false,
      verify: gameSql(floor.team_id),
    });
  }
  const [steady, wild] = [known[0], known[known.length - 1]];
  for (const [t, word] of [[steady, "steadiest"], [wild, "most up-and-down"]] as const) {
    if (!t) continue;
    list.push({
      text: `${t.team} has the ${word} offense of any high-major or ranked team: between ${t.off_worst.toFixed(2)} and ${t.off_best.toFixed(2)} points per possession in every game, averaging ${t.off_mean.toFixed(2)}.`,
      extreme: extremity(t.off_sd, rows.map((r) => r.off_sd)),
      fan: ctx.teamTag(t.team_id),
      scale: scaleLine(rows, (r) => r.off_sd, (r) => r.team, (v) => v.toFixed(3), false) + " (game-to-game spread)",
      sample: `${t.games} games`,
      small: false,
      verify: gameSql(t.team_id),
    });
  }
  const three = known.filter((r) => r.three_margin_corr != null).sort((a, b) => b.three_margin_corr! - a.three_margin_corr!)[0];
  if (three) {
    const pool = rows.filter((r) => r.three_margin_corr != null);
    list.push({
      text: `No high-major or ranked team's results follow its 3-point shooting more closely than ${three.team}'s: the correlation between a game's 3-point % and its margin is ${three.three_margin_corr!.toFixed(2)}.`,
      extreme: extremity(three.three_margin_corr!, pool.map((r) => r.three_margin_corr!)),
      fan: `${ctx.teamTag(three.team_id)}; ${pct((ctx.ratings.get(three.team_id)?.three_pct ?? 0) / 100, 1)} from three on the season`,
      scale: scaleLine(pool, (r) => r.three_margin_corr!, (r) => r.team, (v) => v.toFixed(2)) + " (correlation)",
      sample: `${three.games} games: a correlation on this few is loose`,
      small: three.games < 10,
      verify: `
select game_id, count(*) filter (where score_value = 3) as three_a, count(*) filter (where score_value = 3 and made) as three_m
from shot_events where season = ${o.season} and team_id = ${three.team_id} and (zone is not null or x is null) group by game_id order by game_id;` + gameSql(three.team_id),
    });
  }
  headlines(tag, list, [`Games between two D-I teams; teams with ${MIN_GAMES}+ of them.`, "Possessions are the site's estimate from the box score."]);
}

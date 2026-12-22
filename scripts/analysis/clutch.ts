/**
 * Clutch: the last 5:00 of the second half or any overtime, with the
 * score within 5 at the time of the play.
 *
 *   npm run analysis -- clutch [--season 2027] [--all] [--refresh]
 *
 * What the data can't give: turnovers. The play-by-play we keep is
 * shots and free throws only, so there is no turnover rate here, and
 * "per chance" stands in for "per possession": a chance is a field goal
 * attempt or a trip to the line that didn't follow a made basket. An
 * offensive rebound starts a new chance, and a turnover isn't one.
 */

import { makeChance } from "../../lib/shot-quality";
import {
  add, boards, context, emptyCount, events, extremity, headlines, loadModel, pct, read, round, scaleLine, shrunk, timeline, writeCsv,
  type Count, type Headline, type Options, type Play, type Tend,
} from "./shared";

const LAST_SECONDS = 300;
const WITHIN = 5;
const MIN_TEAM_GAMES = 3;
const MIN_TEAM_SHOTS = 25;
const MIN_PLAYER_SHOTS = 12;
const MIN_FT = 20;

export const isClutch = (p: Play) => ((p.period === 2 && p.seconds <= LAST_SECONDS) || p.period >= 3) && Math.abs(p.margin) <= WITHIN;

export type Side = { pts: number; chances: number; fga: number; fgm: number; threeM: number; threeA: number; fta: number; ftm: number };
export const side = (): Side => ({ pts: 0, chances: 0, fga: 0, fgm: 0, threeM: 0, threeA: 0, fta: 0, ftm: 0 });

export function tally(s: Side, p: Play) {
  if (p.made) s.pts += p.value;
  if (p.kind === "fg") {
    s.fga++;
    s.chances++;
    if (p.made) s.fgm++;
    if (p.value === 3) {
      s.threeA++;
      if (p.made) s.threeM++;
    }
  } else {
    s.fta++;
    if (p.made) s.ftm++;
    // The first shot of a trip that wasn't an and-one opens a chance of its own.
    if (p.ft!.shot_no === 1 && p.ft!.trip_kind !== "and_one") s.chances++;
  }
}
export const ppc = (s: Side) => (s.chances ? s.pts / s.chances : 0);
export const efg = (s: Side) => (s.fga ? (s.fgm + 0.5 * s.threeM) / s.fga : 0);

/**
 * Every shot and free throw with the home team's lead before it, as the
 * opening of a SQL query: `run` has one row per play. For checking any
 * line by hand in the Supabase SQL editor.
 */
export const runSql = (season: number) => `
with ev as (
  select game_id, team_id, opponent_id, is_home, player_id, period, seconds_remaining, play_id,
         'fg' as kind, made, score_value as value
  from shot_events
  where season = ${season} and score_value <> 1 and (zone is not null or x is null)
  union all
  select game_id, team_id, opponent_id, is_home, player_id, period, seconds_remaining, play_id,
         'ft', made, 1
  from free_throw_events where season = ${season}
), run as (
  select *, coalesce(sum(case when not made then 0 when is_home then value else -value end) over (
           partition by game_id order by period, seconds_remaining desc, play_id
           rows between unbounded preceding and 1 preceding), 0) as home_margin
  from ev
)`;

/** The clutch plays as SQL. */
export const clutchSql = (season: number, select: string, where: string) => `${runSql(season)}, clutch as (
  select * from run
  where ((period = 2 and seconds_remaining <= ${LAST_SECONDS}) or period >= 3) and abs(home_margin) <= ${WITHIN}
)
select ${select}
from clutch
where ${where};`;

export type ClutchResult = { players: Map<number, { points: number; fga: number }> };

export async function clutch(o: Options): Promise<ClutchResult> {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const tl = timeline(ev);
  const model = loadModel(o.season);
  const tend = read<Tend>(o.season, "tend.json");
  const games = new Map(ev.games.map((g) => [g.id, g]));

  // Games between two Division I teams whose plays add up to the final score.
  const counted = (gameId: number) => {
    const g = games.get(gameId);
    return !!g && tl.reconciled.has(gameId) && ctx.d1.has(g.home_team_id) && ctx.d1.has(g.away_team_id);
  };

  type TeamRow = { id: number; games: Set<number>; wins: number; losses: number; off: Side; def: Side; restOff: Side; restDef: Side };
  const teams = new Map<number, TeamRow>();
  const team = (id: number) => {
    let t = teams.get(id);
    if (!t) teams.set(id, (t = { id, games: new Set(), wins: 0, losses: 0, off: side(), def: side(), restOff: side(), restDef: side() }));
    return t;
  };
  type PlayerRow = { id: number; team: number; s: Side; xpts: number; fgPts: number; games: Set<number> };
  const players = new Map<number, PlayerRow>();

  let usedGames = 0;
  for (const [gameId, plays] of tl.byGame) {
    if (!counted(gameId)) continue;
    usedGames++;
    for (const p of plays) {
      const off = team(p.team_id);
      const def = team(p.opponent_id);
      if (!isClutch(p)) {
        tally(off.restOff, p);
        tally(def.restDef, p);
        continue;
      }
      off.games.add(gameId);
      def.games.add(gameId);
      tally(off.off, p);
      tally(def.def, p);
      if (p.player_id == null) continue;
      let pl = players.get(p.player_id);
      if (!pl) players.set(p.player_id, (pl = { id: p.player_id, team: p.team_id, s: side(), xpts: 0, fgPts: 0, games: new Set() }));
      pl.team = p.team_id;
      pl.games.add(gameId);
      tally(pl.s, p);
      if (p.kind === "fg") {
        const s = p.shot!;
        pl.xpts += p.value * makeChance(model, { type: s.play_type, value: p.value, made: s.made, x: s.x, y: s.y, secondsLeft: s.seconds_remaining });
        if (p.made) pl.fgPts += p.value;
      }
    }
  }
  for (const t of teams.values()) {
    for (const id of t.games) {
      const g = games.get(id)!;
      const mine = g.home_team_id === t.id ? g.home_points! : g.away_points!;
      const theirs = g.home_team_id === t.id ? g.away_points! : g.home_points!;
      if (mine > theirs) t.wins++;
      else t.losses++;
    }
  }

  // Percentages on fewer than 100 attempts are pulled toward the D-I average.
  const count = <K>(rows: Iterable<[K, Side]>, of: (s: Side) => [number, number, number]) => {
    const m = new Map<K, Count>();
    for (const [k, s] of rows) {
      const [n, sum, sumsq] = of(s);
      m.set(k, { ...emptyCount(), n, sum, sumsq });
    }
    return m;
  };
  // An attempt is worth 0, 1 or 1.5 toward eFG%.
  const efgParts = (s: Side): [number, number, number] => [s.fga, s.fgm + 0.5 * s.threeM, s.fgm - s.threeM + 2.25 * s.threeM];
  const ftParts = (s: Side): [number, number, number] => [s.fta, s.ftm, s.ftm];
  const teamEfg = shrunk(count([...teams].map(([k, t]) => [k, t.off] as [number, Side]), efgParts));
  const teamFt = shrunk(count([...teams].map(([k, t]) => [k, t.off] as [number, Side]), ftParts));
  const playerEfg = shrunk(count([...players].map(([k, p]) => [k, p.s] as [number, Side]), efgParts));
  const playerFt = shrunk(count([...players].map(([k, p]) => [k, p.s] as [number, Side]), ftParts));

  // ── Teams ──
  const teamRows = [...teams.values()]
    .filter((t) => ctx.d1.has(t.id))
    .map((t) => {
      const net = ppc(t.off) - ppc(t.def);
      const restNet = ppc(t.restOff) - ppc(t.restDef);
      const r = ctx.ratings.get(t.id);
      return {
        team: ctx.school(t.id),
        team_id: t.id,
        conference: ctx.teams.get(t.id)?.conference ?? "",
        high_major: ctx.highMajor.has(t.id),
        our_rank: r?.rk ?? null,
        ap_rank: ctx.ap.get(t.id) ?? null,
        record: r ? `${r.wins}-${r.losses}` : "",
        clutch_games: t.games.size,
        clutch_w: t.wins,
        clutch_l: t.losses,
        clutch_pts: t.off.pts,
        clutch_pts_against: t.def.pts,
        chances: t.off.chances,
        chances_against: t.def.chances,
        pts_per_chance: round(ppc(t.off)),
        pts_per_chance_against: round(ppc(t.def)),
        clutch_net: round(net),
        rest_net: round(restNet),
        clutch_minus_rest: round(net - restNet),
        fgm: t.off.fgm,
        fga: t.off.fga,
        efg_raw: round(efg(t.off)),
        efg: round(teamEfg.get(t.id) ?? 0),
        ftm: t.off.ftm,
        fta: t.off.fta,
        ft_pct_raw: t.off.fta ? round(t.off.ftm / t.off.fta) : null,
        ft_pct: t.off.fta ? round(teamFt.get(t.id) ?? 0) : null,
        turnover_rate: "not in the data",
        small_sample: t.off.chances < 40 || t.off.fga < 25,
      };
    })
    .sort((a, b) => b.clutch_net - a.clutch_net);

  // ── Players ──
  const teamShots = new Map([...teams].map(([k, t]) => [k, t.off.fga]));
  const playerRows = [...players.values()]
    .filter((p) => ctx.d1.has(p.team))
    .map((p) => {
      const b = ctx.box.get(p.id);
      return {
        player: ctx.names.get(p.id) ?? `#${p.id}`,
        player_id: p.id,
        team: ctx.school(p.team),
        team_id: p.team,
        high_major: ctx.highMajor.has(p.team),
        ppg: b?.games ? round(b.points / b.games, 1) : null,
        usage: tend.players[String(p.id)]?.v.usage?.[0] ?? null,
        clutch_games: p.games.size,
        clutch_pts: p.s.pts,
        fgm: p.s.fgm,
        fga: p.s.fga,
        three_m: p.s.threeM,
        three_a: p.s.threeA,
        efg_raw: round(efg(p.s)),
        efg: round(playerEfg.get(p.id) ?? 0),
        ftm: p.s.ftm,
        fta: p.s.fta,
        ft_pct: p.s.fta ? round(playerFt.get(p.id) ?? 0) : null,
        turnovers: "not in the data",
        share_of_team_shots: teamShots.get(p.team) ? round(p.s.fga / teamShots.get(p.team)!) : null,
        expected_pts: round(p.xpts, 1),
        pts_over_expected: round(p.fgPts - p.xpts, 1),
        small_sample: p.s.fga < 25,
      };
    })
    .sort((a, b) => b.clutch_pts - a.clutch_pts);

  const tag = `clutch-${o.season}`;
  console.log(`Clutch, ${o.season}: last 5:00 of the second half or overtime, score within ${WITHIN}.`);
  console.log(`${usedGames} games between D-I teams whose plays add up to the final score (${tl.finals - tl.reconciled.size} of ${tl.finals} finals don't and are left out). Data read ${ev.fetchedAt}.`);
  console.log(`No turnovers in the play-by-play: "per chance" counts field goal attempts and trips to the line, not possessions.`);
  console.log(`CSV: ${writeCsv(`${tag}-teams`, teamRows)}`);
  console.log(`CSV: ${writeCsv(`${tag}-players`, playerRows)}`);

  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const showT = teamRows.filter((t) => (!o.highMajorOnly || t.high_major) && t.clutch_games >= MIN_TEAM_GAMES && t.fga >= MIN_TEAM_SHOTS);
  boards(`Teams by clutch net points per chance (${scope}; min. ${MIN_TEAM_GAMES} clutch games and ${MIN_TEAM_SHOTS} clutch shots)`, showT,
    ["team", "record", "our_rank", "clutch_games", "clutch_w", "clutch_l", "pts_per_chance", "pts_per_chance_against", "clutch_net", "clutch_minus_rest", "fga", "efg_raw", "efg", "ftm", "fta", "ft_pct"]);
  const showP = playerRows.filter((p) => (!o.highMajorOnly || p.high_major) && p.fga >= MIN_PLAYER_SHOTS);
  boards(`Players by clutch points (${scope}; min. ${MIN_PLAYER_SHOTS} clutch shots)`, showP,
    ["player", "team", "ppg", "clutch_games", "clutch_pts", "fgm", "fga", "three_m", "three_a", "efg_raw", "efg", "ftm", "fta", "share_of_team_shots", "pts_over_expected"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const qualT = teamRows.filter((t) => t.clutch_games >= MIN_TEAM_GAMES && t.fga >= MIN_TEAM_SHOTS);
  const netScale = scaleLine(qualT, (t) => t.clutch_net, (t) => t.team, (v) => v.toFixed(2));
  const teamCheck = (id: number) =>
    clutchSql(o.season,
      `sum(case when team_id = ${id} and made then value else 0 end) as pts_for,
       sum(case when opponent_id = ${id} and made then value else 0 end) as pts_against,
       count(*) filter (where team_id = ${id} and kind = 'fg') as fga,
       count(*) filter (where team_id = ${id} and kind = 'ft') as fta,
       count(*) filter (where team_id = ${id} and kind = 'ft' and made) as ftm,
       count(distinct game_id) as clutch_games`,
      `${id} in (team_id, opponent_id)`);
  const teamSample = (t: (typeof teamRows)[number]) => `${t.clutch_games} clutch games, ${t.fga} shots, ${t.chances} chances`;

  const ranked = qualT.filter((t) => (t.our_rank ?? 999) <= 25 || t.ap_rank != null);
  if (ranked.length >= 2) {
    const [best, worst] = [ranked[0], ranked[ranked.length - 1]];
    for (const [t, word] of [[best, "best"], [worst, "worst"]] as const) {
      list.push({
        text: `${t.team} is ${t.clutch_w}-${t.clutch_l} in clutch games and outscores teams by ${t.clutch_net.toFixed(2)} points per chance in clutch time, the ${word} of the ${ranked.length} ranked teams with ${MIN_TEAM_GAMES}+ clutch games.`.replace("outscores teams by -", "is outscored by "),
        extreme: extremity(t.clutch_net, qualT.map((x) => x.clutch_net)),
        fan: ctx.teamTag(t.team_id),
        scale: netScale,
        sample: teamSample(t),
        small: t.small_sample,
        verify: teamCheck(t.team_id),
      });
    }
  }

  const stars = playerRows.filter((p) => ctx.notable(p.team_id));
  const top = stars[0];
  if (top) {
    const pool = playerRows.filter((p) => p.fga >= MIN_PLAYER_SHOTS);
    const rankOf = (v: (p: (typeof playerRows)[number]) => number) => 1 + playerRows.filter((p) => v(p) > v(top)).length;
    list.push({
      text: `${top.player} (${top.team}) in the clutch this season: ${top.clutch_pts} points, No. ${rankOf((p) => p.clutch_pts)} in D-I, on ${top.fgm}/${top.fga} shooting, ${top.three_m}/${top.three_a} from three and ${top.ftm}/${top.fta} at the line.`,
      extreme: extremity(top.clutch_pts, pool.map((p) => p.clutch_pts)),
      fan: `${ctx.playerTag(top.player_id)}; ${top.team} is ${ctx.teamTag(top.team_id)}`,
      scale: scaleLine(pool, (p) => p.clutch_pts, (p) => `${p.player}, ${p.team}`, (v) => v.toFixed(0)),
      sample: `${top.fga} shots, ${top.fta} free throws, ${top.clutch_games} clutch games`,
      small: top.small_sample,
      verify: clutchSql(o.season, "sum(case when made then value else 0 end) as clutch_pts, count(*) filter (where kind = 'fg') as fga, count(*) filter (where kind = 'fg' and made) as fgm, count(*) filter (where kind = 'ft') as fta, count(*) filter (where kind = 'ft' and made) as ftm", `player_id = ${top.player_id}`),
    });
  }

  // A high-usage scorer shooting badly in the clutch.
  const poolP = playerRows.filter((p) => p.fga >= MIN_PLAYER_SHOTS);
  const cold = stars.filter((p) => p.fga >= MIN_PLAYER_SHOTS && (p.usage ?? 0) >= 0.25 && (p.ppg ?? 0) >= 14).sort((a, b) => a.efg_raw - b.efg_raw)[0];
  if (cold) {
    list.push({
      text: `${cold.player} (${cold.team}) averages ${cold.ppg} points, but in the clutch he is ${cold.fgm}/${cold.fga} from the field (${cold.three_m}/${cold.three_a} from three).`,
      extreme: extremity(cold.efg_raw, poolP.map((p) => p.efg_raw)),
      fan: ctx.playerTag(cold.player_id),
      scale: scaleLine(poolP, (p) => p.efg_raw, (p) => `${p.player}, ${p.team}`, (v) => pct(v, 1)) + ` (raw clutch eFG%, min. ${MIN_PLAYER_SHOTS} shots; pulled toward the D-I average his is ${pct(cold.efg, 1)})`,
      sample: `${cold.fga} shots in ${cold.clutch_games} clutch games`,
      small: cold.small_sample,
      verify: clutchSql(o.season, "count(*) filter (where kind = 'fg') as fga, count(*) filter (where kind = 'fg' and made) as fgm, count(*) filter (where kind = 'fg' and value = 3) as three_a, count(*) filter (where kind = 'fg' and value = 3 and made) as three_m", `player_id = ${cold.player_id}`),
    });
  }

  // A good record that close games are carrying.
  const carried = teamRows
    .filter((t) => ctx.notable(t.team_id) && t.clutch_games >= MIN_TEAM_GAMES)
    .map((t) => ({ t, r: ctx.ratings.get(t.team_id)! }))
    .filter(({ r }) => r && r.wins / Math.max(1, r.wins + r.losses) >= 0.75)
    .map(({ t, r }) => ({ t, r, share: t.clutch_w / Math.max(1, r.wins) }))
    .sort((a, b) => b.share - a.share)[0];
  if (carried && carried.t.clutch_w >= 3) {
    const { t, r } = carried;
    const all = teamRows.filter((x) => x.clutch_games >= MIN_TEAM_GAMES && ctx.ratings.get(x.team_id)?.wins).map((x) => ({ ...x, share: x.clutch_w / ctx.ratings.get(x.team_id)!.wins }));
    list.push({
      text: `${t.team} is ${r.wins}-${r.losses}. ${t.clutch_w} of those ${r.wins} wins were within 5 points in the last five minutes; it is ${t.clutch_w}-${t.clutch_l} in those games.`,
      extreme: extremity(carried.share, all.map((x) => x.share)),
      fan: ctx.teamTag(t.team_id),
      scale: scaleLine(all, (x) => x.share, (x) => x.team, (v) => pct(v)) + " (share of wins that were clutch games)",
      sample: teamSample(t),
      small: t.clutch_games < MIN_TEAM_GAMES,
      verify: teamCheck(t.team_id),
    });
  }

  // Free throws in the clutch.
  const ftT = teamRows.filter((t) => t.fta >= MIN_FT && (!o.highMajorOnly || ctx.notable(t.team_id))).sort((a, b) => b.ft_pct! - a.ft_pct!);
  const ftAll = teamRows.filter((t) => t.fta >= MIN_FT);
  if (ftT.length >= 2) {
    for (const [t, word] of [[ftT[0], "best"], [ftT[ftT.length - 1], "worst"]] as const) {
      list.push({
        text: `${t.team} is ${t.ftm}/${t.fta} at the line in the clutch (${pct(t.ftm / t.fta)}), the ${word} of any ${o.highMajorOnly ? "high-major or ranked team" : "team"} with ${MIN_FT} or more attempts.`,
        extreme: extremity(t.ft_pct!, ftAll.map((x) => x.ft_pct!)),
        fan: ctx.teamTag(t.team_id),
        scale: scaleLine(ftAll, (x) => x.ft_pct!, (x) => x.team, (v) => pct(v, 1)) + " (pulled toward the D-I average)",
        sample: `${t.fta} free throws in ${t.clutch_games} clutch games`,
        small: t.fta < 25,
        verify: clutchSql(o.season, "count(*) as fta, count(*) filter (where made) as ftm", `kind = 'ft' and team_id = ${t.team_id}`),
      });
    }
  }

  headlines(tag, list, [
    `Clutch: last 5:00 of the second half or any overtime, score within ${WITHIN} before the play.`,
    `Only games between two D-I teams whose shots and free throws add up to the final score (${usedGames} games).`,
    "No turnover data: per-chance figures are field goal attempts plus trips to the line, not possessions.",
    "The check queries run in the Supabase SQL editor. They count every game, including the handful left out above, so a figure can differ by a play or two.",
  ]);

  return { players: new Map(playerRows.map((p) => [p.player_id, { points: p.clutch_pts, fga: p.fga }])) };
}

/**
 * The luck ledger: points actually scored on field goals minus what the
 * shot-quality model says those shots were worth, on offense and on
 * defense, and how much of an early gap lasted last season.
 *
 *   npm run analysis -- luck-ledger [--season 2027] [--all] [--refresh]
 *
 * Teams come from data/<season>/quality.json (every rated game's shots,
 * already valued). Players are valued here, shot by shot, with the same
 * model. Games between two Division I teams only, as on the site.
 */

import { makeChance } from "../../lib/shot-quality";
import {
  boards, context, events, extremity, headlines, loadModel, mean, read, round, scaleLine, writeCsv,
  type Headline, type Options, type Quality,
} from "./shared";

const MIN_PLAYER_SHOTS = 80;
const MIN_TEAM_GAMES = 5;
const EARLY_GAMES = 10;
const MIN_REST_GAMES = 10;

type Sum = { games: Set<number>; n: number; pts: number; xpts: number };
const sum = (): Sum => ({ games: new Set(), n: 0, pts: 0, xpts: 0 });

function slope(xs: number[], ys: number[]) {
  const [mx, my] = [mean(xs), mean(ys)];
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return { slope: sxx ? sxy / sxx : 0, r: sxx && syy ? sxy / Math.sqrt(sxx * syy) : 0 };
}

/** Last season: how much of a team's gap over its first ten games it kept over the rest. */
function persistence(season: number) {
  const q = read<Quality>(season, "quality.json");
  const schedule = read<Record<string, { id: number; date: string }[]>>(season, "games.json");
  const date = new Map<number, string>();
  for (const list of Object.values(schedule)) for (const g of list) date.set(g.id, g.date);
  // Per team and game: offense gap, and defense gap (expected minus allowed).
  const per = new Map<number, Map<number, { off: number; def: number }>>();
  const cell = (team: number, game: number) => {
    let m = per.get(team);
    if (!m) per.set(team, (m = new Map()));
    let c = m.get(game);
    if (!c) m.set(game, (c = { off: 0, def: 0 }));
    return c;
  };
  for (const [game, off, def, , pts, xpts] of q.games) {
    cell(off, game).off += pts - xpts;
    cell(def, game).def += xpts - pts;
  }
  const early: { off: number; def: number; all: number }[] = [];
  const rest: { off: number; def: number; all: number }[] = [];
  for (const m of per.values()) {
    const games = [...m.entries()].filter(([id]) => date.has(id)).sort((a, b) => date.get(a[0])!.localeCompare(date.get(b[0])!));
    if (games.length < EARLY_GAMES + MIN_REST_GAMES) continue;
    const avg = (list: typeof games) => {
      const off = mean(list.map(([, c]) => c.off));
      const def = mean(list.map(([, c]) => c.def));
      return { off, def, all: off + def };
    };
    early.push(avg(games.slice(0, EARLY_GAMES)));
    rest.push(avg(games.slice(EARLY_GAMES)));
  }
  const fit = (k: "off" | "def" | "all") => slope(early.map((e) => e[k]), rest.map((e) => e[k]));
  return { teams: early.length, off: fit("off"), def: fit("def"), all: fit("all") };
}

export async function luckLedger(o: Options) {
  const ctx = context(o.season);
  const q = read<Quality>(o.season, "quality.json");

  // ── Teams ──
  const off = new Map<number, Sum>();
  const def = new Map<number, Sum>();
  const at = (m: Map<number, Sum>, k: number) => {
    let s = m.get(k);
    if (!s) m.set(k, (s = sum()));
    return s;
  };
  for (const [game, offense, defense, n, pts, xpts] of q.games) {
    for (const s of [at(off, offense), at(def, defense)]) {
      s.games.add(game);
      s.n += n;
      s.pts += pts;
      s.xpts += xpts;
    }
  }
  const teamRows = [...off.keys()]
    .filter((id) => ctx.d1.has(id) && def.has(id))
    .map((id) => {
      const [a, d] = [off.get(id)!, def.get(id)!];
      const games = new Set([...a.games, ...d.games]).size;
      const offGap = a.pts - a.xpts;
      const defGap = d.xpts - d.pts;
      const r = ctx.ratings.get(id);
      return {
        team: ctx.school(id),
        team_id: id,
        conference: ctx.teams.get(id)?.conference ?? "",
        high_major: ctx.highMajor.has(id),
        our_rank: r?.rk ?? null,
        ap_rank: ctx.ap.get(id) ?? null,
        record: r ? `${r.wins}-${r.losses}` : "",
        games,
        shots: a.n,
        points: a.pts,
        expected: round(a.xpts, 1),
        offense_gap: round(offGap, 1),
        shots_against: d.n,
        points_against: d.pts,
        expected_against: round(d.xpts, 1),
        defense_gap: round(defGap, 1),
        total_gap: round(offGap + defGap, 1),
        gap_per_game: round((offGap + defGap) / games, 2),
        offense_gap_per_game: round(offGap / games, 2),
        defense_gap_per_game: round(defGap / games, 2),
        small_sample: a.n < 25,
      };
    })
    .filter((t) => t.games >= MIN_TEAM_GAMES)
    .sort((a, b) => b.gap_per_game - a.gap_per_game);

  // ── Players ──
  const ev = await events(o.season, o.refresh);
  const model = loadModel(o.season);
  const players = new Map<number, Sum & { team: number }>();
  for (const s of ev.shots) {
    if (s.player_id == null || !ctx.d1.has(s.team_id) || !ctx.d1.has(s.opponent_id)) continue;
    let p = players.get(s.player_id);
    if (!p) players.set(s.player_id, (p = { ...sum(), team: s.team_id }));
    const value = s.score_value === 3 ? 3 : 2;
    p.team = s.team_id;
    p.games.add(s.game_id);
    p.n++;
    if (s.made) p.pts += value;
    p.xpts += value * makeChance(model, { type: s.play_type, value, made: s.made, x: s.x, y: s.y, secondsLeft: s.seconds_remaining });
  }
  const playerRows = [...players.entries()]
    .filter(([, p]) => p.n >= MIN_PLAYER_SHOTS)
    .map(([id, p]) => ({
      player: ctx.names.get(id) ?? `#${id}`,
      player_id: id,
      team: ctx.school(p.team),
      team_id: p.team,
      high_major: ctx.highMajor.has(p.team),
      games: p.games.size,
      shots: p.n,
      points: p.pts,
      expected: round(p.xpts, 1),
      gap: round(p.pts - p.xpts, 1),
      gap_per_shot: round((p.pts - p.xpts) / p.n),
      gap_per_game: round((p.pts - p.xpts) / p.games.size, 2),
      small_sample: p.n < 25,
    }))
    .sort((a, b) => b.gap - a.gap);

  // ── How much lasts ──
  const kept = persistence(o.season - 1);
  const keptPct = (f: { slope: number }) => `${Math.round(100 * f.slope)}%`;

  const tag = `luck-ledger-${o.season}`;
  console.log(`Luck ledger, ${o.season}: field goal points minus the points those shots were worth, games between D-I teams.`);
  console.log(`Gap = offense (points above expected) + defense (opponents' points below expected). Free throws aren't in it.`);
  console.log(`CSV: ${writeCsv(`${tag}-teams`, teamRows)}`);
  console.log(`CSV: ${writeCsv(`${tag}-players`, playerRows)}`);
  console.log(`\nHow much lasts (${o.season - 1}, ${kept.teams} teams with ${EARLY_GAMES + MIN_REST_GAMES}+ rated games): for every point a game a team was above expectation over its first ${EARLY_GAMES} games, it was this much above over the rest of the season`);
  console.log(`  offense   ${keptPct(kept.off)} kept (correlation ${kept.off.r.toFixed(2)})`);
  console.log(`  defense   ${keptPct(kept.def)} kept (correlation ${kept.def.r.toFixed(2)})`);
  console.log(`  combined  ${keptPct(kept.all)} kept (correlation ${kept.all.r.toFixed(2)})`);
  writeCsv(`${tag}-persistence`, (["off", "def", "all"] as const).map((k) => ({ side: k, season: o.season - 1, teams: kept.teams, first_games: EARLY_GAMES, share_kept: round(kept[k].slope), correlation: round(kept[k].r) })));

  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  boards(`Teams by gap per game (${scope}; min. ${MIN_TEAM_GAMES} games)`, teamRows.filter((t) => !o.highMajorOnly || t.high_major),
    ["team", "record", "our_rank", "games", "shots", "points", "expected", "offense_gap", "defense_gap", "total_gap", "gap_per_game"]);
  boards(`Players by points above expected (${scope}; min. ${MIN_PLAYER_SHOTS} shots)`, playerRows.filter((p) => !o.highMajorOnly || p.high_major),
    ["player", "team", "games", "shots", "points", "expected", "gap", "gap_per_shot"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const signed = (v: number, digits = 0) => `${v > 0 ? "+" : ""}${v.toFixed(digits)}`;
  const perGame = scaleLine(teamRows, (t) => t.gap_per_game, (t) => t.team, (v) => signed(v, 1)) + " (points a game)";
  const teamCheck = (id: number) => `
-- Not SQL: the expected points come from the model, which lives in the export. In a terminal:
node -e "const q=require('./data/${o.season}/quality.json');let o=[0,0,0],d=[0,0,0];for(const [g,off,def,n,p,x] of q.games){if(off===${id}){o[0]+=n;o[1]+=p;o[2]+=x}if(def===${id}){d[0]+=n;d[1]+=p;d[2]+=x}}console.log({shots:o[0],points:o[1],expected:o[2].toFixed(1),shots_against:d[0],points_against:d[1],expected_against:d[2].toFixed(1)})"
-- And the points themselves, from the database:
select sum(case when made then score_value else 0 end) as fg_points, count(*) as shots
from shot_events where season = ${o.season} and team_id = ${id} and score_value <> 1 and (zone is not null or x is null);`;
  const lasting = `Last season, teams kept about ${keptPct(kept.all)} of a first-${EARLY_GAMES}-games gap the rest of the way.`;

  const ranked = teamRows.filter((t) => (t.our_rank ?? 999) <= 25 || t.ap_rank != null);
  if (ranked.length >= 2) {
    const [up, down] = [ranked[0], ranked[ranked.length - 1]];
    list.push({
      text: `${up.team} has scored ${Math.round(up.offense_gap)} more points than its shots are worth, and its opponents ${Math.abs(Math.round(up.defense_gap))} ${up.defense_gap >= 0 ? "fewer" : "more"} than theirs: ${signed(up.gap_per_game, 1)} points a game, the most of any ranked team. ${lasting}`,
      extreme: extremity(up.gap_per_game, teamRows.map((t) => t.gap_per_game)),
      fan: ctx.teamTag(up.team_id),
      scale: perGame,
      sample: `${up.shots} shots, ${up.shots_against} against, ${up.games} games`,
      small: up.small_sample,
      verify: teamCheck(up.team_id),
    });
    list.push({
      text: `${down.team} has scored ${Math.abs(Math.round(down.offense_gap))} ${down.offense_gap >= 0 ? "more" : "fewer"} points than its shots are worth, and its opponents ${Math.abs(Math.round(down.defense_gap))} ${down.defense_gap >= 0 ? "fewer" : "more"} than theirs: ${signed(down.gap_per_game, 1)} points a game, the least of any ranked team. ${lasting}`,
      extreme: extremity(down.gap_per_game, teamRows.map((t) => t.gap_per_game)),
      fan: ctx.teamTag(down.team_id),
      scale: perGame,
      sample: `${down.shots} shots, ${down.shots_against} against, ${down.games} games`,
      small: down.small_sample,
      verify: teamCheck(down.team_id),
    });
  }

  const lucky = teamRows.filter((t) => ctx.notable(t.team_id)).sort((a, b) => b.defense_gap_per_game - a.defense_gap_per_game)[0];
  if (lucky)
    list.push({
      text: `${lucky.team}'s opponents have scored ${Math.round(lucky.defense_gap)} fewer points than their shots were worth, ${lucky.defense_gap_per_game.toFixed(1)} a game. No high-major or ranked defense has had more go its way. Last season about ${keptPct(kept.def)} of that lasted.`,
      extreme: extremity(lucky.defense_gap_per_game, teamRows.map((t) => t.defense_gap_per_game)),
      fan: ctx.teamTag(lucky.team_id),
      scale: scaleLine(teamRows, (t) => t.defense_gap_per_game, (t) => t.team, (v) => signed(v, 1)) + " (points a game)",
      sample: `${lucky.shots_against} shots against in ${lucky.games} games`,
      small: lucky.shots_against < 25,
      verify: teamCheck(lucky.team_id),
    });

  const hot = playerRows.filter((p) => ctx.notable(p.team_id))[0];
  if (hot)
    list.push({
      text: `${hot.player} (${hot.team}) has scored ${hot.points} points on shots worth ${Math.round(hot.expected)}: ${Math.round(hot.gap)} more than an average shooter would have on the same looks, the most on a high-major or ranked team.`,
      extreme: extremity(hot.gap, playerRows.map((p) => p.gap)),
      fan: ctx.playerTag(hot.player_id),
      scale: scaleLine(playerRows, (p) => p.gap, (p) => `${p.player}, ${p.team}`, (v) => signed(v)) + " (points)",
      sample: `${hot.shots} shots in ${hot.games} games`,
      small: hot.small_sample,
      verify: `
-- His field goal points; the expected side comes from the model (rerun this analysis to see it).
select count(*) as shots, sum(case when made then score_value else 0 end) as fg_points
from shot_events where season = ${o.season} and player_id = ${hot.player_id} and score_value <> 1 and (zone is not null or x is null);`,
    });

  headlines(tag, list, [
    "Field goals only, in games between two D-I teams. Expected points are the shot-quality model's, for an average D-I shooter.",
    `How much lasts: ${o.season - 1}, ${kept.teams} teams; the slope of the rest-of-season gap per game on the first-${EARLY_GAMES}-games gap per game. Offense ${keptPct(kept.off)}, defense ${keptPct(kept.def)}, combined ${keptPct(kept.all)}.`,
    "The gap is not all luck: good shooters beat the model on purpose. The share kept is the part that was real.",
  ]);
}

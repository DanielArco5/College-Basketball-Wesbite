/**
 * Shot types and timing: putbacks, quick shots and everything else; the
 * last 30 seconds of a half; and-ones; free throws by situation.
 *
 *   npm run analysis -- shot-context [--season 2027] [--all] [--refresh]
 *
 * "Quick" is a shot within seven seconds of the other team's shot, the
 * site's existing category. It is the nearest thing to transition the
 * data has: with no turnovers or rebounds recorded, a fast break off a
 * steal can't be seen.
 *
 * The front end of a one-and-one can't be isolated: the play-by-play
 * logs a made front end as "1 of 2", the same as an ordinary two-shot
 * trip. First and second of two are given instead.
 */

import { playTypes, type EffShot } from "../../lib/efficiency";
import { isClutch } from "./clutch";
import { boards, context, events, extremity, headlines, pct, round, scaleLine, shrunk, table, teamCols, timeline, writeCsv, type Count, type Headline, type Options } from "./shared";

const MIN_TYPE_SHOTS = 40;
const MIN_PLAYER_SHOTS = 60;
const MIN_FT = 30;
type Line = { n: number; pts: number };
const line = (): Line => ({ n: 0, pts: 0 });
const pps = (l: Line) => (l.n ? l.pts / l.n : 0);

type Row = {
  team: number; fga: number; fgm: number;
  putback: Line; quick: Line; set: Line; late: Line;
  andOnes: number; ft1: [number, number]; ft2: [number, number]; ftClutch: [number, number];
};
const blank = (team: number): Row => ({ team, fga: 0, fgm: 0, putback: line(), quick: line(), set: line(), late: line(), andOnes: 0, ft1: [0, 0], ft2: [0, 0], ftClutch: [0, 0] });

export async function shotContext(o: Options) {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const tl = timeline(ev);
  const types = playTypes(ev.shots as unknown as EffShot[]);
  const teams = new Map<number, Row>();
  const players = new Map<number, Row>();
  const at = (m: Map<number, Row>, k: number, team: number) => {
    let r = m.get(k);
    if (!r) m.set(k, (r = blank(team)));
    r.team = team;
    return r;
  };
  for (const s of ev.shots) {
    if (!ctx.d1.has(s.team_id) || !ctx.d1.has(s.opponent_id)) continue;
    const value = s.score_value === 3 ? 3 : 2;
    for (const r of [at(teams, s.team_id, s.team_id), ...(s.player_id != null ? [at(players, s.player_id, s.team_id)] : [])]) {
      r.fga++;
      if (s.made) r.fgm++;
      const l = r[types.get(s.id) ?? "set"];
      l.n++;
      if (s.made) l.pts += value;
      if ((s.period === 1 || s.period === 2) && s.seconds_remaining <= 30) {
        r.late.n++;
        if (s.made) r.late.pts += value;
      }
    }
  }
  const seen = new Set<string>();
  for (const p of tl.plays) {
    if (p.kind !== "ft" || !ctx.d1.has(p.team_id) || !ctx.d1.has(p.opponent_id)) continue;
    const f = p.ft!;
    for (const r of [at(teams, f.team_id, f.team_id), ...(f.player_id != null ? [at(players, f.player_id, f.team_id)] : [])]) {
      if (f.trip_kind === "and_one" && !seen.has(`${f.trip_id}|${r === teams.get(f.team_id) ? "t" : "p"}`)) {
        seen.add(`${f.trip_id}|${r === teams.get(f.team_id) ? "t" : "p"}`);
        r.andOnes++;
      }
      if (f.trip_kind === "two") {
        const slot = f.shot_no === 1 ? r.ft1 : r.ft2;
        slot[1]++;
        if (f.made) slot[0]++;
      }
      if (tl.reconciled.has(p.game_id) && isClutch(p)) {
        r.ftClutch[1]++;
        if (f.made) r.ftClutch[0]++;
      }
    }
  }
  // Free throw percentages on fewer than 100 attempts are pulled toward the D-I average.
  const ft = (m: Map<number, Row>, pick: (r: Row) => [number, number]) =>
    shrunk(new Map<number, Count>([...m].map(([k, r]) => [k, { n: pick(r)[1], sum: pick(r)[0], sumsq: pick(r)[0] }])));
  const build = (m: Map<number, Row>, head: (id: number, r: Row) => Record<string, string | number | boolean | null>) => {
    const [one, two, late] = [ft(m, (r) => r.ft1), ft(m, (r) => r.ft2), ft(m, (r) => r.ftClutch)];
    return [...m.entries()].map(([id, r]) => ({
      ...head(id, r),
      fga: r.fga,
      putback_shots: r.putback.n, putback_share: round(r.putback.n / r.fga), putback_pps: round(pps(r.putback)),
      quick_shots: r.quick.n, quick_share: round(r.quick.n / r.fga), quick_pps: round(pps(r.quick)),
      set_shots: r.set.n, set_pps: round(pps(r.set)),
      last30_shots: r.late.n, last30_pps: round(pps(r.late)),
      and_ones: r.andOnes, and_one_rate: r.fgm ? round(r.andOnes / r.fgm) : null,
      ft_first_of_two: `${r.ft1[0]}/${r.ft1[1]}`, ft_first_pct: r.ft1[1] ? round(one.get(id)!) : null,
      ft_second_of_two: `${r.ft2[0]}/${r.ft2[1]}`, ft_second_pct: r.ft2[1] ? round(two.get(id)!) : null,
      ft_first_attempts: r.ft1[1], ft_first_raw: r.ft1[1] ? round(r.ft1[0] / r.ft1[1]) : null,
      ft_clutch: `${r.ftClutch[0]}/${r.ftClutch[1]}`, ft_clutch_pct: r.ftClutch[1] ? round(late.get(id)!) : null,
      ft_front_end_one_and_one: "not in the data",
      small_sample: r.fga < 25,
    }));
  };
  const teamRows = build(teams, (id) => teamCols(ctx, id)).sort((a, b) => b.quick_pps - a.quick_pps) as (ReturnType<typeof teamCols> & ReturnType<typeof build>[number])[];
  const playerRows = (build(players, (id, r) => ({ player: ctx.names.get(id) ?? `#${id}`, player_id: id, ...teamCols(ctx, r.team) })) as ({ player: string; player_id: number } & ReturnType<typeof teamCols> & ReturnType<typeof build>[number])[])
    .filter((r) => r.fga >= MIN_PLAYER_SHOTS).sort((a, b) => b.and_ones - a.and_ones);

  const tag = `shot-context-${o.season}`;
  console.log(`Shot types and timing, ${o.season}: games between D-I teams. Putback = a tip, or a shot within 5 seconds of the same team's miss; quick = within 7 seconds of the other team's shot.`);
  console.log(`The front end of a one-and-one can't be told from a two-shot trip in this play-by-play; first and second of two are shown instead.`);
  console.log(`CSV: ${writeCsv(`${tag}-teams`, teamRows)}`);
  console.log(`CSV: ${writeCsv(`${tag}-players`, playerRows)}`);
  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const showT = teamRows.filter((r) => (!o.highMajorOnly || r.high_major) && r.quick_shots >= MIN_TYPE_SHOTS);
  boards(`Points per quick shot (${scope}; min. ${MIN_TYPE_SHOTS} quick shots)`, showT, ["team", "record", "fga", "quick_shots", "quick_share", "quick_pps", "putback_share", "putback_pps", "set_pps", "last30_shots", "last30_pps", "and_ones", "ft_first_pct", "ft_second_pct"]);
  table(`Players with the most and-ones (${scope}; min. ${MIN_PLAYER_SHOTS} shots)`, playerRows.filter((r) => !o.highMajorOnly || r.high_major).slice(0, 15), ["player", "team", "fga", "and_ones", "and_one_rate", "quick_pps", "putback_shots"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const d1Quick = teamRows.filter((r) => r.quick_shots >= MIN_TYPE_SHOTS);
  const all = teamRows.reduce((a, r) => ({ n: a.n + r.quick_shots, pts: a.pts + r.quick_pps * r.quick_shots }), { n: 0, pts: 0 });
  const typeSql = (id: number) => `
-- Shots by this team within 7 seconds of the other team's shot ("quick"). Tips and shots right after its own miss are putbacks.
with s as (
  select *, lag(team_id) over w as prev_team, lag(seconds_remaining) over w as prev_sec, lag(period) over w as prev_period, lag(made) over w as prev_made
  from shot_events where season = ${o.season} and score_value <> 1 and (zone is not null or x is null)
  window w as (partition by game_id order by period, seconds_remaining desc, id)
)
select count(*) as quick_shots, sum(case when made then score_value else 0 end) as points
from s
where team_id = ${id} and play_type <> 'TipShot' and prev_team <> team_id and prev_period = period and prev_sec - seconds_remaining between 0 and 7;
-- Counts every opponent; the analysis keeps games between D-I teams only.`;
  const run = showT.filter((r) => ctx.notable(r.team_id))[0];
  if (run)
    list.push({
      text: `${run.team} scores ${run.quick_pps.toFixed(2)} points per shot within seven seconds of the other team's shot. The D-I average is ${(all.pts / all.n).toFixed(2)}. No high-major or ranked team runs like this.`,
      extreme: extremity(run.quick_pps, d1Quick.map((r) => r.quick_pps)),
      fan: ctx.teamTag(run.team_id),
      scale: scaleLine(d1Quick, (r) => r.quick_pps, (r) => r.team, (v) => v.toFixed(2)) + ` (min. ${MIN_TYPE_SHOTS} quick shots)`,
      sample: `${run.quick_shots} quick shots`,
      small: run.quick_shots < 25,
      verify: typeSql(run.team_id),
    });
  const tips = teamRows.filter((r) => ctx.notable(r.team_id) && r.fga >= 300).sort((a, b) => b.putback_share - a.putback_share)[0];
  if (tips) {
    const pool = teamRows.filter((r) => r.fga >= 300);
    list.push({
      text: `${pct(tips.putback_share, 1)} of ${tips.team}'s shots are putbacks, the most of any high-major or ranked team, worth ${tips.putback_pps.toFixed(2)} points each.`,
      extreme: extremity(tips.putback_share, pool.map((r) => r.putback_share)),
      fan: ctx.teamTag(tips.team_id),
      scale: scaleLine(pool, (r) => r.putback_share, (r) => r.team, (v) => pct(v, 1)) + " (share of shots that are putbacks)",
      sample: `${tips.putback_shots} putbacks of ${tips.fga} shots`,
      small: tips.putback_shots < 25,
      verify: `select count(*) filter (where play_type = 'TipShot') as tips, count(*) as shots from shot_events where season = ${o.season} and team_id = ${tips.team_id} and score_value <> 1 and (zone is not null or x is null);\n-- Tips only; the analysis also counts shots within 5 seconds of the team's own miss.`,
    });
  }
  const ftPool = teamRows.filter((r) => r.ft_first_attempts >= MIN_FT);
  const ftKnown = ftPool.filter((r) => ctx.notable(r.team_id)).sort((a, b) => b.ft_first_pct! - a.ft_first_pct!);
  for (const [t, word] of [[ftKnown[0], "best"], [ftKnown[ftKnown.length - 1], "worst"]] as const) {
    if (!t || ftKnown.length < 2) continue;
    list.push({
      text: `${t.team} on the first of two free throws: ${t.ft_first_of_two} (${pct(t.ft_first_raw!)}), the ${word} of any high-major or ranked team. On the second: ${t.ft_second_of_two}.`,
      extreme: extremity(t.ft_first_pct!, ftPool.map((r) => r.ft_first_pct!)),
      fan: ctx.teamTag(t.team_id),
      scale: scaleLine(ftPool, (r) => r.ft_first_pct!, (r) => r.team, (v) => pct(v, 1)) + " (first of two, pulled toward the D-I average)",
      sample: `${t.ft_first_attempts} trips`,
      small: t.ft_first_attempts < 25,
      verify: `select shot_no, count(*) as attempts, count(*) filter (where made) as made from free_throw_events where season = ${o.season} and team_id = ${t.team_id} and trip_kind = 'two' group by shot_no order by shot_no;`,
    });
  }
  const and1 = playerRows.filter((r) => ctx.notable(r.team_id))[0];
  if (and1)
    list.push({
      text: `${and1.player} (${and1.team}) has ${and1.and_ones} and-ones this season, the most on a high-major or ranked team.`,
      extreme: extremity(and1.and_ones, playerRows.map((r) => r.and_ones)),
      fan: ctx.playerTag(and1.player_id),
      scale: scaleLine(playerRows, (r) => r.and_ones, (r) => `${r.player}, ${r.team}`, (v) => v.toFixed(1)) + ` (players with ${MIN_PLAYER_SHOTS}+ shots)`,
      sample: `${and1.fga} shots`,
      small: and1.small_sample,
      verify: `select count(distinct trip_id) as and_ones from free_throw_events where season = ${o.season} and player_id = ${and1.player_id} and trip_kind = 'and_one';`,
    });
  headlines(tag, list, ["Games between two D-I teams.", "No front-end one-and-one figures: a made front end is logged as 1 of 2.", "Quick shots stand in for transition; steals and rebounds aren't recorded."]);
}

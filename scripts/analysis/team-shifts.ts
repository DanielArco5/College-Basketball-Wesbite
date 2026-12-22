/**
 * Team identity changes: this season against last.
 *
 *   npm run analysis -- team-shifts [--season 2027] [--all]
 *
 * What the data can't give: last season's place in our ratings (the
 * ratings began this season) and head coaches. Rank here is the
 * shot-quality net rank, which exists for both seasons. Offensive
 * rebound rate wasn't kept last season either.
 */

import { boards, context, extremity, headlines, pct, read, round, scaleLine, table, teamCols, writeCsv, type Headline, type Options, type Quality, type Tend } from "./shared";

const ZONES = ["rim", "paint", "mid", "three"] as const;
const LABEL = { rim: "at the rim", paint: "in the paint", mid: "from mid-range", three: "from three" };

export async function teamShifts(o: Options) {
  const last = o.season - 1;
  const ctx = context(o.season);
  const tend = { now: read<Tend>(o.season, "tend.json"), last: read<Tend>(last, "tend.json") };
  const q = { now: new Map(read<Quality>(o.season, "quality.json").teams.map((t) => [t.team_id, t])), last: new Map(read<Quality>(last, "quality.json").teams.map((t) => [t.team_id, t])) };
  const v = (w: "now" | "last", id: number, k: string) => tend[w].teams[String(id)]?.v[k]?.[0] ?? null;
  const d = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : round(a - b));
  const rows = [...ctx.d1].filter((id) => q.now.has(id) && q.last.has(id)).map((id) => {
    const [n, l] = [q.now.get(id)!, q.last.get(id)!];
    const moves = ZONES.map((z) => d(v("now", id, z), v("last", id, z)));
    const big = ZONES.map((z, i) => ({ z, m: moves[i] ?? 0 })).sort((a, b) => Math.abs(b.m) - Math.abs(a.m))[0];
    return {
      ...teamCols(ctx, id),
      sq_rank_last: l.rank, sq_rank_now: n.rank, sq_rank_change: l.rank - n.rank,
      pace_last: v("last", id, "pace"), pace_now: v("now", id, "pace"), pace_change: d(v("now", id, "pace"), v("last", id, "pace")),
      ...Object.fromEntries(ZONES.flatMap((z, i) => [[`${z}_last`, v("last", id, z)], [`${z}_now`, v("now", id, z)], [`${z}_change`, moves[i]]])) as Record<`${(typeof ZONES)[number]}_${"last" | "now" | "change"}`, number | null>,
      diet_change: moves.every((m) => m != null) ? round(moves.reduce<number>((a, m) => a + Math.abs(m!), 0)) : null,
      biggest_shift: `${big.z} ${big.m > 0 ? "+" : ""}${(100 * big.m).toFixed(0)} pts`,
      biggest_zone: big.z,
      tov_last: v("last", id, "tov"), tov_now: v("now", id, "tov"), tov_change: d(v("now", id, "tov"), v("last", id, "tov")),
      off_looks_last: l.offense.quality, off_looks_now: n.offense.quality, off_makes_last: l.offense.making, off_makes_now: n.offense.making,
      def_looks_last: l.defense.quality, def_looks_now: n.defense.quality, def_makes_last: l.defense.making, def_makes_now: n.defense.making,
      off_total_change: round(n.offense.total - l.offense.total), def_total_change: round(n.defense.total - l.defense.total),
      oreb_rate: "not kept last season", new_coach: "not in the data",
      small_sample: false,
    };
  }).sort((a, b) => b.sq_rank_change - a.sq_rank_change);

  const tag = `team-shifts-${o.season}`;
  console.log(`Team identity changes, ${last} to ${o.season}: ${rows.length} teams. Rank is the shot-quality net rank (our ratings have no ${last} season). No coach data; no offensive rebound rate for ${last}.`);
  console.log(`CSV: ${writeCsv(tag, rows)}`);
  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const show = rows.filter((r) => !o.highMajorOnly || r.high_major);
  boards(`Shot-quality rank, places gained (${scope})`, show, ["team", "record", "our_rank", "sq_rank_last", "sq_rank_now", "sq_rank_change", "pace_change", "biggest_shift", "off_total_change", "def_total_change", "tov_change"]);
  table(`Shot diet changed most (${scope})`, show.filter((r) => r.diet_change != null).sort((a, b) => b.diet_change! - a.diet_change!).slice(0, 15), ["team", "record", "diet_change", "rim_last", "rim_now", "mid_last", "mid_now", "three_last", "three_now", "pace_last", "pace_now"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const known = rows.filter((r) => ctx.notable(r.team_id));
  const zoneSql = (id: number) => `
select season, count(*) as located_shots,
       round(avg((zone = 'restricted_area')::int), 3) as rim, round(avg((zone = 'paint_non_ra')::int), 3) as paint,
       round(avg((zone = 'mid_range')::int), 3) as mid, round(avg((zone like '%3%')::int), 3) as three
from shot_events where team_id = ${id} and season in (${last}, ${o.season}) and zone is not null and score_value <> 1
group by season order by season;
-- Shot-quality ranks are on the site's shot quality page for each season.`;
  const one = (r: (typeof rows)[number]) => `${pct(r[`${r.biggest_zone as (typeof ZONES)[number]}_last`]!)} of its shots ${LABEL[r.biggest_zone as (typeof ZONES)[number]]} last season, ${pct(r[`${r.biggest_zone as (typeof ZONES)[number]}_now`]!)} now`;
  const rankScale = scaleLine(rows, (r) => r.sq_rank_change, (r) => r.team, (x) => `${x > 0 ? "+" : ""}${x.toFixed(0)}`) + " (places gained in shot-quality rank)";
  for (const [t, verb] of [[known[0], "finished last season"], [known[known.length - 1], "finished last season"]] as const) {
    if (!t) continue;
    list.push({
      text: `${t.team} ${verb} No. ${t.sq_rank_last} in our shot-quality ratings. It is No. ${t.sq_rank_now} now. The biggest change in how it plays: ${one(t)}.`,
      extreme: extremity(t.sq_rank_change, rows.map((r) => r.sq_rank_change)),
      fan: ctx.teamTag(t.team_id),
      scale: rankScale,
      sample: "full last season against this season to date",
      small: false,
      verify: zoneSql(t.team_id),
    });
  }
  const diet = known.filter((r) => r.diet_change != null).sort((a, b) => b.diet_change! - a.diet_change!)[0];
  if (diet) {
    const pool = rows.filter((r) => r.diet_change != null);
    list.push({
      text: `No high-major or ranked team has changed its shot diet more than ${diet.team}: ${one(diet)}.`,
      extreme: extremity(diet.diet_change!, pool.map((r) => r.diet_change!)),
      fan: ctx.teamTag(diet.team_id),
      scale: scaleLine(pool, (r) => r.diet_change!, (r) => r.team, (x) => `${(100 * x).toFixed(0)} pts`) + " (zone shares moved, added up)",
      sample: "full last season against this season to date",
      small: false,
      verify: zoneSql(diet.team_id),
    });
  }
  const pace = known.filter((r) => r.pace_change != null).sort((a, b) => Math.abs(b.pace_change!) - Math.abs(a.pace_change!))[0];
  if (pace) {
    const pool = rows.filter((r) => r.pace_change != null);
    list.push({
      text: `${pace.team} played ${pace.pace_last!.toFixed(1)} possessions a game last season. This season: ${pace.pace_now!.toFixed(1)}, the biggest change of pace on a high-major or ranked team.`,
      extreme: extremity(pace.pace_change!, pool.map((r) => r.pace_change!)),
      fan: ctx.teamTag(pace.team_id),
      scale: scaleLine(pool, (r) => r.pace_change!, (r) => r.team, (x) => `${x > 0 ? "+" : ""}${x.toFixed(1)}`) + " (change in possessions a game)",
      sample: "full last season against this season to date",
      small: false,
      verify: `-- Pace is the site's estimate from box scores (data/${last}/tend.json and data/${o.season}/tend.json); it is on each team's page.`,
    });
  }
  headlines(tag, list, [`Rank is shot-quality net rank: our ratings did not exist in ${last}.`, "Head coaches and last season's offensive rebound rate are not in the data.", "Zone shares are of located shots."]);
}

/**
 * Duos: who passes to whom, the highest-scoring pairs of teammates, and
 * the scorers who get the least help.
 *
 *   npm run analysis -- duos [--season 2027] [--all] [--refresh]
 *
 * An assist is only ever recorded on a made shot, so everything here is
 * about makes.
 */

import { areaOf } from "../../lib/efficiency";
import { boards, context, events, extremity, headlines, pct, round, scaleLine, table, teamCols, writeCsv, type Headline, type Options } from "./shared";

const MIN_BASKETS = 12;
const MIN_MAKES = 40;
const AREA: Record<string, string> = { rim: "rim", paint: "paint", mid: "mid", corner3: "three", above3: "three", none: "unlocated" };

export async function duos(o: Options) {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  type Pair = { passer: number; scorer: number; team: number; baskets: number; points: number; zones: Record<string, number> };
  const pairs = new Map<string, Pair>();
  const makes = new Map<number, { team: number; makes: number; assisted: number }>();
  for (const s of ev.shots) {
    if (!s.made || s.player_id == null || !ctx.d1.has(s.team_id)) continue;
    let m = makes.get(s.player_id);
    if (!m) makes.set(s.player_id, (m = { team: s.team_id, makes: 0, assisted: 0 }));
    m.team = s.team_id;
    m.makes++;
    if (!s.assisted || s.assisted_by_id == null) continue;
    m.assisted++;
    const key = `${s.assisted_by_id}>${s.player_id}`;
    let p = pairs.get(key);
    if (!p) pairs.set(key, (p = { passer: s.assisted_by_id, scorer: s.player_id, team: s.team_id, baskets: 0, points: 0, zones: {} }));
    p.baskets++;
    p.points += s.score_value === 3 ? 3 : 2;
    const z = AREA[areaOf(s.zone)];
    p.zones[z] = (p.zones[z] ?? 0) + 1;
  }
  const name = (id: number) => ctx.names.get(id) ?? `#${id}`;
  const pairRows = [...pairs.values()].map((p) => {
    const scorer = makes.get(p.scorer)!;
    const top = Object.entries(p.zones).sort((a, b) => b[1] - a[1])[0];
    return {
      passer: name(p.passer), passer_id: p.passer, scorer: name(p.scorer), scorer_id: p.scorer,
      ...teamCols(ctx, p.team),
      baskets: p.baskets, points: p.points,
      scorer_makes: scorer.makes,
      share_of_scorer_makes: round(p.baskets / scorer.makes),
      rim: p.zones.rim ?? 0, paint: p.zones.paint ?? 0, mid: p.zones.mid ?? 0, three: p.zones.three ?? 0,
      most_from: top ? top[0] : "",
      small_sample: p.baskets < 25,
    };
  }).sort((a, b) => b.baskets - a.baskets);

  // The two highest scorers on each team, together.
  const byTeam = new Map<number, { id: number; ppg: number; games: number }[]>();
  for (const [id, b] of ctx.box) {
    const teamGames = ctx.ratings.get(b.team_id)?.games ?? 0;
    if (!ctx.d1.has(b.team_id) || !b.games || b.games < 0.6 * teamGames) continue;
    byTeam.set(b.team_id, [...(byTeam.get(b.team_id) ?? []), { id, ppg: b.points / b.games, games: b.games }]);
  }
  const scoringRows = [...byTeam.entries()].filter(([, l]) => l.length >= 2).map(([team, l]) => {
    const [a, b] = l.sort((x, y) => y.ppg - x.ppg);
    return { ...teamCols(ctx, team), first: name(a.id), first_ppg: round(a.ppg, 1), second: name(b.id), second_ppg: round(b.ppg, 1), combined_ppg: round(a.ppg + b.ppg, 1), small_sample: false };
  }).sort((a, b) => b.combined_ppg - a.combined_ppg);

  const soloRows = [...makes.entries()].filter(([, m]) => m.makes >= MIN_MAKES).map(([id, m]) => ({
    player: name(id), player_id: id, ...teamCols(ctx, m.team), makes: m.makes, unassisted: m.makes - m.assisted, self_created: round(1 - m.assisted / m.makes), small_sample: m.makes < 25,
  })).sort((a, b) => b.self_created - a.self_created);

  const tag = `duos-${o.season}`;
  console.log(`Duos, ${o.season}. Assists exist only on made shots.`);
  console.log(`CSV: ${writeCsv(`${tag}-passer-scorer`, pairRows)}`);
  console.log(`CSV: ${writeCsv(`${tag}-scoring`, scoringRows)}`);
  console.log(`CSV: ${writeCsv(`${tag}-self-created`, soloRows)}`);
  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const hm = <T extends { high_major: boolean }>(rows: T[]) => rows.filter((r) => !o.highMajorOnly || r.high_major);
  table(`Passer to scorer, most baskets (${scope})`, hm(pairRows).slice(0, 15), ["passer", "scorer", "team", "baskets", "points", "scorer_makes", "share_of_scorer_makes", "rim", "paint", "mid", "three"]);
  table(`Highest-scoring pairs of teammates (${scope}; each in 60%+ of the team's games)`, hm(scoringRows).slice(0, 15), ["team", "record", "first", "first_ppg", "second", "second_ppg", "combined_ppg"]);
  boards(`Share of makes nobody assisted (${scope}; min. ${MIN_MAKES} makes)`, hm(soloRows), ["player", "team", "makes", "unassisted", "self_created"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const pairSql = (passer: number, scorer: number) => `
select count(*) filter (where assisted_by_id = ${passer}) as baskets_from_passer,
       sum(case when assisted_by_id = ${passer} then score_value else 0 end) as points_from_passer,
       count(*) as scorer_makes,
       count(*) filter (where assisted_by_id = ${passer} and zone = 'restricted_area') as at_rim,
       count(*) filter (where assisted_by_id = ${passer} and score_value = 3) as threes
from shot_events
where season = ${o.season} and player_id = ${scorer} and made and score_value <> 1 and (zone is not null or x is null);`;
  const qual = pairRows.filter((p) => p.baskets >= MIN_BASKETS);
  const known = qual.filter((p) => ctx.notable(p.team_id));
  const best = known[0];
  if (best)
    list.push({
      text: `The most productive duo on a high-major or ranked team: ${best.passer} to ${best.scorer} (${best.team}), ${best.baskets} baskets. ${pct(best.share_of_scorer_makes)} of ${best.scorer.split(" ").slice(-1)[0]}'s made shots start with one passer.`,
      extreme: extremity(best.baskets, qual.map((p) => p.baskets)),
      fan: `${ctx.playerTag(best.scorer_id)}; ${best.team} is ${ctx.teamTag(best.team_id)}`,
      scale: scaleLine(qual, (p) => p.baskets, (p) => `${p.passer} to ${p.scorer}, ${p.team}`, (v) => v.toFixed(0)) + ` (baskets, pairs with ${MIN_BASKETS}+)`,
      sample: `${best.baskets} baskets, ${best.scorer_makes} makes by the scorer`,
      small: best.small_sample,
      verify: pairSql(best.passer_id, best.scorer_id),
    });
  const tied = known.filter((p) => p.scorer_makes >= MIN_MAKES).sort((a, b) => b.share_of_scorer_makes - a.share_of_scorer_makes)[0];
  if (tied && tied !== best) {
    const pool = qual.filter((p) => p.scorer_makes >= MIN_MAKES);
    list.push({
      text: `${pct(tied.share_of_scorer_makes)} of ${tied.scorer}'s made shots for ${tied.team} come off a pass from one teammate: ${tied.passer} (${tied.baskets} of ${tied.scorer_makes}).`,
      extreme: extremity(tied.share_of_scorer_makes, pool.map((p) => p.share_of_scorer_makes)),
      fan: ctx.playerTag(tied.scorer_id),
      scale: scaleLine(pool, (p) => p.share_of_scorer_makes, (p) => `${p.passer} to ${p.scorer}, ${p.team}`, (v) => pct(v)) + ` (share of a scorer's makes from one passer; ${MIN_MAKES}+ makes)`,
      sample: `${tied.baskets} baskets of ${tied.scorer_makes} makes`,
      small: tied.small_sample,
      verify: pairSql(tied.passer_id, tied.scorer_id),
    });
  }
  const top = scoringRows.filter((r) => ctx.notable(r.team_id))[0];
  if (top)
    list.push({
      text: `The highest-scoring duo on a high-major or ranked team: ${top.first} (${top.first_ppg}) and ${top.second} (${top.second_ppg}) of ${top.team}, ${top.combined_ppg} points a game between them.`,
      extreme: extremity(top.combined_ppg, scoringRows.map((r) => r.combined_ppg)),
      fan: ctx.teamTag(top.team_id),
      scale: scaleLine(scoringRows, (r) => r.combined_ppg, (r) => r.team, (v) => v.toFixed(1)) + " (a team's top two scorers, combined)",
      sample: "season scoring averages",
      small: false,
      verify: `
select p.name, b.games, b.points, round(b.points::numeric / b.games, 1) as ppg
from player_box_seasons b join players p on p.id = b.player_id
where b.season = ${o.season} and b.team_id = ${top.team_id} order by ppg desc limit 5;`,
    });
  const solo = soloRows.filter((r) => ctx.notable(r.team_id))[0];
  if (solo)
    list.push({
      text: `${solo.player} (${solo.team}) has made ${solo.makes} shots this season. Nobody assisted ${solo.unassisted} of them (${pct(solo.self_created)}), the most self-made scorer on a high-major or ranked team.`,
      extreme: extremity(solo.self_created, soloRows.map((r) => r.self_created)),
      fan: ctx.playerTag(solo.player_id),
      scale: scaleLine(soloRows, (r) => r.self_created, (r) => `${r.player}, ${r.team}`, (v) => pct(v)) + ` (unassisted share of makes; ${MIN_MAKES}+ makes)`,
      sample: `${solo.makes} makes`,
      small: solo.small_sample,
      verify: `
select count(*) as makes, count(*) filter (where not assisted) as unassisted
from shot_events where season = ${o.season} and player_id = ${solo.player_id} and made and score_value <> 1 and (zone is not null or x is null);`,
    });
  headlines(tag, list, ["Assists are recorded only on makes, so a pair's count is baskets, not passes.", `Pairs need ${MIN_BASKETS}+ baskets; the self-made list needs ${MIN_MAKES}+ makes.`]);
}

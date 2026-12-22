/**
 * Player leaps and declines: this season against last, for players with
 * 100+ shots last season and 60+ this season. Transfers are matched by
 * player id.
 *
 *   npm run analysis -- player-leaps [--season 2027] [--all]
 *
 * Read from data/<season>/ and data/<season - 1>/ only: no database.
 */

import {
  boards, boxByPlayer, context, extremity, headlines, pct, read, round, scaleLine, shrunk, table, writeCsv,
  type BoxSeason, type Count, type Headline, type Options, type Quality, type Tend,
} from "./shared";

const MIN_LAST = 100;
const MIN_NOW = 60;
const NEW_SHOT_POINTS = 0.1;
const ZONES = ["rim", "paint", "mid", "three"] as const;

export async function playerLeaps(o: Options) {
  const last = o.season - 1;
  const ctx = context(o.season);
  const before = context(last);
  const box = { now: ctx.box, last: boxByPlayer(last) };
  const tend = { now: read<Tend>(o.season, "tend.json"), last: read<Tend>(last, "tend.json") };
  const quality = {
    now: new Map(read<Quality>(o.season, "quality.json").players.map((p) => [p.player_id, p])),
    last: new Map(read<Quality>(last, "quality.json").players.map((p) => [p.player_id, p])),
  };

  const ids = [...box.now.keys()].filter((id) => (box.last.get(id)?.fga ?? 0) >= MIN_LAST && (box.now.get(id)?.fga ?? 0) >= MIN_NOW && ctx.d1.has(box.now.get(id)!.team_id));

  // Percentages on fewer than 100 attempts are pulled toward the average of this group.
  const counts = (which: "now" | "last", of: (b: BoxSeason) => [number, number, number]) => {
    const m = new Map<number, Count>();
    for (const id of ids) {
      const [n, sum, sumsq] = of(box[which].get(id)!);
      m.set(id, { n, sum, sumsq });
    }
    return shrunk(m);
  };
  const efgParts = (b: BoxSeason): [number, number, number] => [b.fga, b.fgm + 0.5 * b.three_m, b.fgm - b.three_m + 2.25 * b.three_m];
  const threeParts = (b: BoxSeason): [number, number, number] => [b.three_a, b.three_m, b.three_m];
  const efg = { now: counts("now", efgParts), last: counts("last", efgParts) };
  const three = { now: counts("now", threeParts), last: counts("last", threeParts) };

  const v = (which: "now" | "last", id: number, key: string) => tend[which].players[String(id)]?.v[key]?.[0] ?? null;
  const diff = (a: number | null | undefined, b: number | null | undefined) => (a == null || b == null ? null : round(a - b));

  const rows = ids.map((id) => {
    const [n, l] = [box.now.get(id)!, box.last.get(id)!];
    const pps = (b: BoxSeason) => (2 * b.fgm + b.three_m) / b.fga;
    const zone = Object.fromEntries(ZONES.flatMap((z) => [[`${z}_share_last`, v("last", id, z)], [`${z}_share_now`, v("now", id, z)], [`${z}_share_change`, diff(v("now", id, z), v("last", id, z))]])) as Record<`${(typeof ZONES)[number]}_share_${"last" | "now" | "change"}`, number | null>;
    const moves = ZONES.map((z) => diff(v("now", id, z), v("last", id, z)));
    const diet = moves.every((m) => m != null) ? round(moves.reduce<number>((a, m) => a + Math.abs(m!), 0)) : null;
    const biggest = ZONES.map((z, i) => ({ z, m: moves[i] })).filter((x) => x.m != null).sort((a, b) => Math.abs(b.m!) - Math.abs(a.m!))[0];
    const [qn, ql] = [quality.now.get(id), quality.last.get(id)];
    return {
      player: ctx.names.get(id) ?? before.names.get(id) ?? `#${id}`,
      player_id: id,
      team: ctx.school(n.team_id),
      team_id: n.team_id,
      team_last: before.school(l.team_id),
      transfer: n.team_id !== l.team_id,
      high_major: ctx.highMajor.has(n.team_id),
      fga_last: l.fga,
      fga_now: n.fga,
      ppg_last: round(l.points / l.games, 1),
      ppg_now: round(n.points / n.games, 1),
      pts_per_shot_last: round(pps(l)),
      pts_per_shot_now: round(pps(n)),
      pts_per_shot_change: round(pps(n) - pps(l)),
      efg_last: round(efg.last.get(id)!),
      efg_now: round(efg.now.get(id)!),
      efg_change: round(efg.now.get(id)! - efg.last.get(id)!),
      three_m_last: l.three_m,
      three_a_last: l.three_a,
      three_m_now: n.three_m,
      three_a_now: n.three_a,
      three_pct_last: l.three_a ? round(three.last.get(id)!) : null,
      three_pct_now: n.three_a ? round(three.now.get(id)!) : null,
      threes_a_game_last: round(l.three_a / l.games, 1),
      threes_a_game_now: round(n.three_a / n.games, 1),
      ...zone,
      diet_change: diet,
      new_shot: biggest && Math.abs(biggest.m!) >= NEW_SHOT_POINTS ? `${biggest.z} ${biggest.m! > 0 ? "+" : ""}${(100 * biggest.m!).toFixed(0)} pts` : "",
      ft_rate_last: round(l.fta / l.fga),
      ft_rate_now: round(n.fta / n.fga),
      tov_rate_last: v("last", id, "tov"),
      tov_rate_now: v("now", id, "tov"),
      usage_last: v("last", id, "usage"),
      usage_now: v("now", id, "usage"),
      usage_change: diff(v("now", id, "usage"), v("last", id, "usage")),
      looks_last: ql?.quality ?? null,
      looks_now: qn?.quality ?? null,
      makes_last: ql?.making ?? null,
      makes_now: qn?.making ?? null,
      small_sample: n.fga < 25,
    };
  }).sort((a, b) => b.efg_change - a.efg_change);

  const tag = `player-leaps-${o.season}`;
  console.log(`Player leaps, ${last} to ${o.season}: ${rows.length} players with ${MIN_LAST}+ shots last season and ${MIN_NOW}+ this season.`);
  console.log("eFG% and 3-point % on fewer than 100 attempts are pulled toward the group's average; ranks use those.");
  console.log(`CSV: ${writeCsv(tag, rows)}`);

  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const show = rows.filter((r) => !o.highMajorOnly || r.high_major);
  boards(`Change in eFG% (${scope})`, show, ["player", "team", "transfer", "fga_last", "fga_now", "ppg_last", "ppg_now", "efg_last", "efg_now", "efg_change", "usage_last", "usage_now", "threes_a_game_last", "threes_a_game_now"]);
  table(`New shot: a zone's share moved ${100 * NEW_SHOT_POINTS}+ points (${scope}), biggest first`,
    show.filter((r) => r.new_shot).sort((a, b) => (b.diet_change ?? 0) - (a.diet_change ?? 0)).slice(0, 15),
    ["player", "team", "team_last", "fga_last", "fga_now", "new_shot", "rim_share_last", "rim_share_now", "mid_share_last", "mid_share_now", "three_share_last", "three_share_now"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const known = rows.filter((r) => ctx.notable(r.team_id));
  const boxSql = (id: number) => `
select season, team_id, games, points, fgm, fga, three_m, three_a, ftm, fta, turnovers,
       round((2.0 * fgm + three_m) / nullif(fga, 0), 3) as pts_per_shot,
       round((fgm + 0.5 * three_m) / nullif(fga, 0), 3) as efg
from player_box_seasons
where player_id = ${id} and season in (${last}, ${o.season})
order by season;`;
  const zoneSql = (id: number) => `
select season, count(*) as located_shots,
       round(avg((zone = 'restricted_area')::int), 3) as rim_share,
       round(avg((zone = 'mid_range')::int), 3) as mid_share,
       round(avg((zone like '%3%')::int), 3) as three_share
from shot_events
where player_id = ${id} and season in (${last}, ${o.season}) and zone is not null and score_value <> 1
group by season order by season;`;
  const efgScale = scaleLine(rows, (r) => r.efg_change, (r) => `${r.player}, ${r.team}`, (x) => `${x > 0 ? "+" : ""}${(100 * x).toFixed(1)} pts`);
  const shotLine = (r: (typeof rows)[number]) => `${r.player} (${r.team}) last season: ${r.pts_per_shot_last.toFixed(2)} points per shot. This season: ${r.pts_per_shot_now.toFixed(2)}.`;
  const rimLine = (r: (typeof rows)[number]) => (r.rim_share_last != null && r.rim_share_now != null ? ` He took ${pct(r.rim_share_last as number)} of his shots at the rim then. Now ${pct(r.rim_share_now as number)}.` : "");

  const jump = known.filter((r) => (r.usage_change ?? 0) >= 0.02).sort((a, b) => b.efg_change - a.efg_change)[0];
  if (jump)
    list.push({
      text: shotLine(jump) + rimLine(jump) + ` His usage went up too, ${pct(jump.usage_last!)} to ${pct(jump.usage_now!)}.`,
      extreme: extremity(jump.efg_change, rows.map((r) => r.efg_change)),
      fan: `${jump.ppg_last} points a game last season, ${jump.ppg_now} now`,
      scale: efgScale + " (change in eFG%)",
      sample: `${jump.fga_last} shots last season, ${jump.fga_now} this season`,
      small: jump.small_sample,
      verify: boxSql(jump.player_id) + "\n" + zoneSql(jump.player_id),
    });

  const added = known
    // Under one shot in eight from three last season; a real part of his game now.
    .filter((r) => r.three_a_last / r.fga_last <= 0.125 && r.three_a_now >= 20 && r.three_a_now / r.fga_now >= 0.2 && r.three_m_now / r.three_a_now >= 0.33)
    .sort((a, b) => b.threes_a_game_now - b.threes_a_game_last - (a.threes_a_game_now - a.threes_a_game_last))[0];
  if (added) {
    const move = (r: (typeof rows)[number]) => r.threes_a_game_now - r.threes_a_game_last;
    list.push({
      text: `${added.player} (${added.team}) took ${added.three_a_last} threes all of last season. He has taken ${added.three_a_now} already, and made ${added.three_m_now} (${pct(added.three_m_now / added.three_a_now)}).`,
      extreme: extremity(move(added), rows.map(move)),
      fan: `${added.three_m_now}/${added.three_a_now} from three this season, ${added.three_m_last}/${added.three_a_last} last season`,
      scale: scaleLine(rows, move, (r) => `${r.player}, ${r.team}`, (x) => `${x > 0 ? "+" : ""}${x.toFixed(1)}`) + " (change in threes attempted a game)",
      sample: `${added.three_a_now} threes this season, ${added.three_a_last} last season`,
      small: added.three_a_now < 25,
      verify: boxSql(added.player_id),
    });
  }

  const fell = known.filter((r) => r.ppg_last >= 14 && r.fga_last >= 300).sort((a, b) => a.efg_change - b.efg_change)[0];
  if (fell)
    list.push({
      text: shotLine(fell) + rimLine(fell) + ` He averaged ${fell.ppg_last} last season${fell.transfer ? ` at ${fell.team_last}` : ""}.`,
      extreme: extremity(fell.efg_change, rows.map((r) => r.efg_change)),
      fan: `${fell.ppg_last} points a game last season, ${fell.ppg_now} now`,
      scale: efgScale + " (change in eFG%)",
      sample: `${fell.fga_last} shots last season, ${fell.fga_now} this season`,
      small: fell.small_sample,
      verify: boxSql(fell.player_id) + "\n" + zoneSql(fell.player_id),
    });

  const moved = known.filter((r) => r.transfer && r.diet_change != null).sort((a, b) => b.diet_change! - a.diet_change!)[0];
  if (moved) {
    const withDiet = rows.filter((r) => r.diet_change != null);
    const z = ZONES.map((k) => ({ k, m: (moved[`${k}_share_change` as keyof typeof moved] as number) ?? 0 })).sort((a, b) => Math.abs(b.m) - Math.abs(a.m))[0];
    const label = { rim: "at the rim", paint: "in the paint", mid: "from mid-range", three: "from three" }[z.k];
    list.push({
      text: `${moved.player} took ${pct(moved[`${z.k}_share_last` as keyof typeof moved] as number)} of his shots ${label} at ${moved.team_last}. At ${moved.team}: ${pct(moved[`${z.k}_share_now` as keyof typeof moved] as number)}. No transfer on a high-major or ranked team changed his shot diet more.`,
      extreme: extremity(moved.diet_change!, withDiet.map((r) => r.diet_change!)),
      fan: `${moved.ppg_last} points a game last season, ${moved.ppg_now} now`,
      scale: scaleLine(withDiet, (r) => r.diet_change!, (r) => `${r.player}, ${r.team}`, (x) => `${(100 * x).toFixed(0)} pts`) + " (zone shares moved, added up)",
      sample: `${moved.fga_last} shots last season, ${moved.fga_now} this season`,
      small: moved.small_sample,
      verify: zoneSql(moved.player_id),
    });
  }

  headlines(tag, list, [
    `Players with ${MIN_LAST}+ field goal attempts in ${last} and ${MIN_NOW}+ in ${o.season}.`,
    "Zone shares are of located shots only (about 85 to 90% of all shots); the check query's shares can differ by a point from the site's.",
    "Usage and turnover rate come from the site's tendencies file, not from a table: check those on the player's page.",
  ]);
}

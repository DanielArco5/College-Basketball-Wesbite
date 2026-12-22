/**
 * The "only" finder: for one player or team, every pair or trio of
 * season-long thresholds that five or fewer in Division I meet, and his
 * (its) rank in everything tracked.
 *
 *   npm run analysis -- only-finder --player "Dior Johnson"
 *   npm run analysis -- only-finder --team "Illinois"
 *
 * Read from data/<season>/ only. Clutch points are included when
 * `npm run analysis -- clutch` has been run (analysis-out/).
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { OUT, context, headlines, mean, option, read, round, sd, table, writeCsv, type Headline, type Options, type Quality, type Tend } from "./shared";

const MIN_MINUTES = 150;
const MAX_CLUB = 5;
/** A threshold is only worth a caption where the subject is among the best. */
const TOP_SHARE = 0.15;

type Stat = {
  key: string;
  /** "points a game" */
  label: string;
  value: (id: number) => number | null;
  lower?: boolean;
  /** Thresholds snap to this, and to five times this. */
  step: number;
  show: (v: number) => string;
  /** "18+ points a game" */
  phrase: (threshold: string) => string;
  /** The same figure from player_box_seasons, when it is a box-score stat. */
  sql?: string;
};

const num = (digits: number) => (v: number) => v.toFixed(digits);
const share = (v: number) => `${Math.round(100 * v)}%`;

function playerStats(season: number, ctx: ReturnType<typeof context>): { pool: number[]; stats: Stat[] } {
  const tend = read<Tend>(season, "tend.json");
  const quality = new Map(read<Quality>(season, "quality.json").players.map((p) => [p.player_id, p]));
  const clutchFile = join(OUT, `clutch-${season}-players.csv`);
  const clutch = new Map<number, number>();
  if (existsSync(clutchFile)) {
    const [head, ...lines] = readFileSync(clutchFile, "utf8").trim().split("\n");
    const cols = head.split(",");
    const [idAt, ptsAt] = [cols.indexOf("player_id"), cols.indexOf("clutch_pts")];
    // Names can hold commas inside quotes; the two columns wanted are counted from the right-hand side instead.
    for (const line of lines) {
      const cells = line.split(",");
      const shift = cells.length - cols.length;
      clutch.set(Number(cells[idAt + shift]), Number(cells[ptsAt + shift]));
    }
  }
  const b = (id: number) => ctx.box.get(id)!;
  const per = (f: (x: NonNullable<ReturnType<typeof b>>) => number) => (id: number) => (b(id).games ? f(b(id)) / b(id).games : null);
  const rate = (m: "three_m" | "fgm" | "ftm", a: "three_a" | "fga" | "fta", min: number) => (id: number) => (b(id)[a] >= min ? b(id)[m] / b(id)[a] : null);
  const t = (key: string) => (id: number) => tend.players[String(id)]?.v[key]?.[0] ?? null;
  const pool = [...ctx.box.keys()].filter((id) => ctx.d1.has(b(id).team_id) && b(id).minutes >= MIN_MINUTES);
  const stats: Stat[] = [
    { key: "ppg", label: "points a game", value: per((x) => x.points), step: 1, show: num(1), phrase: (v) => `${v}+ points a game`, sql: "points::numeric / games" },
    { key: "rpg", label: "rebounds a game", value: per((x) => x.rebounds), step: 1, show: num(1), phrase: (v) => `${v}+ rebounds a game`, sql: "rebounds::numeric / games" },
    { key: "apg", label: "assists a game", value: per((x) => x.assists), step: 1, show: num(1), phrase: (v) => `${v}+ assists a game`, sql: "assists::numeric / games" },
    { key: "spg", label: "steals a game", value: per((x) => x.steals), step: 0.5, show: num(1), phrase: (v) => `${v}+ steals a game`, sql: "steals::numeric / games" },
    { key: "bpg", label: "blocks a game", value: per((x) => x.blocks), step: 0.5, show: num(1), phrase: (v) => `${v}+ blocks a game`, sql: "blocks::numeric / games" },
    { key: "threes", label: "threes made a game", value: per((x) => x.three_m), step: 0.5, show: num(1), phrase: (v) => `${v}+ threes a game`, sql: "three_m::numeric / games" },
    { key: "three_pct", label: "3-point % (min. 30 attempts)", value: rate("three_m", "three_a", 30), step: 0.01, show: share, phrase: (v) => `${v}+ from three`, sql: "case when three_a >= 30 then three_m::numeric / three_a end" },
    { key: "fg_pct", label: "field goal % (min. 60 attempts)", value: rate("fgm", "fga", 60), step: 0.01, show: share, phrase: (v) => `${v}+ from the field`, sql: "case when fga >= 60 then fgm::numeric / fga end" },
    { key: "efg", label: "effective FG% (min. 60 attempts)", value: (id) => (b(id).fga >= 60 ? (b(id).fgm + 0.5 * b(id).three_m) / b(id).fga : null), step: 0.01, show: share, phrase: (v) => `an effective FG% of ${v}+`, sql: "case when fga >= 60 then (fgm + 0.5 * three_m) / fga end" },
    { key: "ft_pct", label: "free throw % (min. 25 attempts)", value: rate("ftm", "fta", 25), step: 0.01, show: share, phrase: (v) => `${v}+ at the line`, sql: "case when fta >= 25 then ftm::numeric / fta end" },
    { key: "fta", label: "free throws attempted a game", value: per((x) => x.fta), step: 1, show: num(1), phrase: (v) => `${v}+ free throws a game`, sql: "fta::numeric / games" },
    { key: "rim", label: "share of shots at the rim", value: t("rim"), step: 0.01, show: share, phrase: (v) => `${v}+ of his shots at the rim` },
    { key: "three_share", label: "share of shots from three", value: t("three"), step: 0.01, show: share, phrase: (v) => `${v}+ of his shots from three` },
    { key: "usage", label: "usage", value: t("usage"), step: 0.01, show: share, phrase: (v) => `${v}+ usage` },
    { key: "tov", label: "turnover rate", value: t("tov"), lower: true, step: 0.01, show: share, phrase: (v) => `a turnover rate under ${v}` },
    { key: "looks", label: "shot-quality looks (expected points a shot)", value: (id) => quality.get(id)?.quality ?? null, step: 0.01, show: num(2), phrase: (v) => `shots worth ${v}+ points each` },
    { key: "makes", label: "shot making (points a shot above expected)", value: (id) => quality.get(id)?.making ?? null, step: 0.01, show: num(2), phrase: (v) => `${v}+ points a shot above expected` },
  ];
  if (clutch.size) stats.push({ key: "clutch", label: "clutch points", value: (id) => clutch.get(id) ?? 0, step: 1, show: num(0), phrase: (v) => `${v}+ clutch points` });
  return { pool, stats };
}

function teamStats(season: number, ctx: ReturnType<typeof context>): { pool: number[]; stats: Stat[] } {
  const tend = read<Tend>(season, "tend.json");
  const quality = new Map(read<Quality>(season, "quality.json").teams.map((t) => [t.team_id, t]));
  const r = (f: (x: NonNullable<ReturnType<typeof ctx.ratings.get>>) => number) => (id: number) => (ctx.ratings.get(id) ? f(ctx.ratings.get(id)!) : null);
  const t = (key: string) => (id: number) => tend.teams[String(id)]?.v[key]?.[0] ?? null;
  const pool = [...ctx.d1].filter((id) => ctx.ratings.has(id));
  const stats: Stat[] = [
    { key: "off", label: "points per 100 possessions, adjusted", value: r((x) => x.off_eff), step: 1, show: num(1), phrase: (v) => `${v}+ points per 100 possessions` },
    { key: "def", label: "points allowed per 100 possessions, adjusted", value: r((x) => x.def_eff), lower: true, step: 1, show: num(1), phrase: (v) => `under ${v} points allowed per 100 possessions` },
    { key: "three_pct", label: "3-point %", value: r((x) => x.three_pct / 100), step: 0.01, show: share, phrase: (v) => `${v}+ from three` },
    { key: "oreb", label: "offensive rebound rate", value: r((x) => x.oreb_pct / 100), step: 0.01, show: share, phrase: (v) => `${v}+ of its misses rebounded` },
    { key: "to_margin", label: "turnover margin", value: r((x) => x.to_margin), step: 1, show: num(1), phrase: (v) => `a turnover margin of +${v} or better` },
    { key: "pace", label: "possessions a game", value: t("pace"), step: 1, show: num(1), phrase: (v) => `${v}+ possessions a game` },
    { key: "rim", label: "share of shots at the rim", value: t("rim"), step: 0.01, show: share, phrase: (v) => `${v}+ of its shots at the rim` },
    { key: "three_share", label: "share of shots from three", value: t("three"), step: 0.01, show: share, phrase: (v) => `${v}+ of its shots from three` },
    { key: "ftr", label: "free throw rate", value: t("ftr"), step: 0.01, show: share, phrase: (v) => `a free throw rate of ${v}+` },
    { key: "tov", label: "turnover rate", value: t("tov"), lower: true, step: 0.01, show: share, phrase: (v) => `a turnover rate under ${v}` },
    { key: "opp_tov", label: "turnovers forced", value: t("oppTov"), step: 0.01, show: share, phrase: (v) => `turnovers forced on ${v}+ of possessions` },
    { key: "looks", label: "shot-quality looks (expected points a shot)", value: (id) => quality.get(id)?.offense.quality ?? null, step: 0.01, show: num(2), phrase: (v) => `shots worth ${v}+ points each` },
    { key: "makes", label: "shot making (points a shot above expected)", value: (id) => quality.get(id)?.offense.making ?? null, step: 0.01, show: num(2), phrase: (v) => `${v}+ points a shot above expected` },
    { key: "looks_allowed", label: "looks allowed (expected points a shot)", value: (id) => quality.get(id)?.defense.quality ?? null, lower: true, step: 0.01, show: num(2), phrase: (v) => `opponents' shots worth under ${v} points each` },
  ];
  return { pool, stats };
}

export async function onlyFinder(o: Options) {
  const ctx = context(o.season);
  const [playerName, teamName] = [option("--player"), option("--team")];
  if (!playerName && !teamName) throw new Error('Usage: npm run analysis -- only-finder --player "Name" | --team "Name"');
  const isPlayer = !!playerName;
  const { pool, stats } = isPlayer ? playerStats(o.season, ctx) : teamStats(o.season, ctx);
  const nameOf = (id: number) => (isPlayer ? `${ctx.names.get(id) ?? `#${id}`} (${ctx.school(ctx.box.get(id)!.team_id)})` : ctx.school(id));
  const want = (playerName ?? teamName)!.toLowerCase();
  const matches = pool.filter((id) => (isPlayer ? ctx.names.get(id) : ctx.teams.get(id)?.school)?.toLowerCase() === want);
  if (!matches.length) throw new Error(`No ${isPlayer ? `player with ${MIN_MINUTES}+ minutes` : "team"} named "${playerName ?? teamName}".`);
  const subject = isPlayer ? matches.sort((a, b) => ctx.box.get(b)!.minutes - ctx.box.get(a)!.minutes)[0] : matches[0];
  if (matches.length > 1) console.log(`${matches.length} players share that name; using ${nameOf(subject)}.`);
  const teamOf = (id: number) => (isPlayer ? ctx.box.get(id)!.team_id : id);

  // ── Ranks ──
  const values = new Map(stats.map((s) => [s.key, new Map(pool.map((id) => [id, s.value(id)] as const).filter((e): e is [number, number] => e[1] != null))]));
  const better = (s: Stat, a: number, b: number) => (s.lower ? a < b : a > b);
  const ranks = stats
    .filter((s) => values.get(s.key)!.has(subject))
    .map((s) => {
      const all = values.get(s.key)!;
      const mine = all.get(subject)!;
      const ahead = [...all].filter(([, v]) => better(s, v, mine));
      const z = sd([...all.values()]) ? ((mine - mean([...all.values()])) / sd([...all.values()])) * (s.lower ? -1 : 1) : 0;
      return {
        stat: s.label,
        key: s.key,
        value: s.show(mine),
        d1_rank: ahead.length + 1,
        of: all.size,
        high_major_rank: ctx.highMajor.has(teamOf(subject)) ? ahead.filter(([id]) => ctx.highMajor.has(teamOf(id))).length + 1 : null,
        z: round(z, 2),
      };
    })
    .sort((a, b) => a.d1_rank / a.of - b.d1_rank / b.of);

  const slug = nameOf(subject).replace(/\s*\(.*\)$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const tag = `only-${slug}-${o.season}`;
  console.log(`${nameOf(subject)}, ${o.season}. ${isPlayer ? `Against ${pool.length} D-I players with ${MIN_MINUTES}+ minutes` : `Against ${pool.length} D-I teams`}.`);
  console.log(`CSV: ${writeCsv(`${tag}-ranks`, ranks)}`);
  table("Ranks, best first", ranks, ["stat", "value", "d1_rank", "of", "high_major_rank"]);

  // ── Thresholds few can meet ──
  // The subject's own figure snapped down to a round number (up, where lower is better).
  const snap = (s: Stat, v: number, step: number) => {
    const t = s.lower ? Math.ceil(v / step + 1e-9) * step : Math.floor(v / step + 1e-9) * step;
    return round(t, 4);
  };
  type Bar = { s: Stat; t: number; coarse: boolean };
  const bars = new Map<string, Bar[]>();
  for (const r of ranks) {
    if (r.d1_rank / r.of > TOP_SHARE) continue;
    const s = stats.find((x) => x.key === r.key)!;
    const mine = values.get(s.key)!.get(subject)!;
    const fine = snap(s, mine, s.step);
    const coarse = snap(s, mine, s.step * 5);
    const list: Bar[] = [{ s, t: fine, coarse: false }];
    if (coarse !== fine && (s.lower || coarse > 0)) list.push({ s, t: coarse, coarse: true });
    bars.set(s.key, list);
  }
  const meets = (b: Bar, id: number) => {
    const v = values.get(b.s.key)!.get(id);
    return v != null && (b.s.lower ? v < b.t || v === b.t : v >= b.t);
  };
  const keys = [...bars.keys()];
  type Club = { bars: Bar[]; members: number[] };
  const clubs: Club[] = [];
  const consider = (sets: string[][]) => {
    for (const set of sets) {
      // A trio adds nothing where two of its three already make the club.
      if (set.length === 3 && clubs.some((c) => c.bars.length === 2 && c.bars.every((b) => set.includes(b.s.key)))) continue;
      let best: Club | null = null;
      const walk = (i: number, chosen: Bar[]) => {
        if (i === set.length) {
          const members = pool.filter((id) => chosen.every((b) => meets(b, id)));
          if (members.length > MAX_CLUB || !members.includes(subject)) return;
          const roundness = chosen.filter((b) => b.coarse).length;
          const have = best ? best.bars.filter((b) => b.coarse).length : -1;
          if (!best || roundness > have || (roundness === have && members.length < best.members.length)) best = { bars: [...chosen], members };
          return;
        }
        for (const b of bars.get(set[i])!) walk(i + 1, [...chosen, b]);
      };
      walk(0, []);
      if (best) clubs.push(best);
    }
  };
  const pairs = keys.flatMap((a, i) => keys.slice(i + 1).map((b) => [a, b]));
  const trios = keys.flatMap((a, i) => keys.slice(i + 1).flatMap((b, j) => keys.slice(i + j + 2).map((c) => [a, b, c])));
  consider(pairs);
  consider(trios);
  clubs.sort((a, b) => a.members.length - b.members.length || a.bars.length - b.bars.length || b.bars.filter((x) => x.coarse).length - a.bars.filter((x) => x.coarse).length);

  // "25.0+" reads better as "25+".
  const describe = (c: Club) => c.bars.map((b) => b.s.phrase(b.s.show(b.t).replace(/\.0+$/, ""))).join(c.bars.length === 2 ? " and " : ", ");
  const clubRows = clubs.map((c) => ({
    thresholds: describe(c),
    stats: c.bars.map((b) => b.s.key).join(" + "),
    count: c.members.length,
    members: c.members.map(nameOf).join("; "),
  }));
  console.log(`\nCSV: ${writeCsv(`${tag}-clubs`, clubRows)}`);
  table(`Thresholds ${MAX_CLUB} or fewer meet (${clubs.length} found; the 15 smallest)`, clubRows.slice(0, 15), ["thresholds", "count", "members"]);

  // ── Headline candidates ──
  const zOf = new Map(ranks.map((r) => [r.key, r.z]));
  const who = isPlayer ? "players" : "teams";
  const list: Headline[] = clubs.slice(0, 12).map((c) => {
    const others = c.members.filter((id) => id !== subject).map(nameOf);
    const text = c.members.length === 1
      ? `${nameOf(subject)} is the only ${isPlayer ? "player" : "team"} in the country with ${describe(c)}.`
      : `The only ${who} in the country with ${describe(c)}: ${[nameOf(subject), ...others].join(", ")}.`;
    const boxOnly = isPlayer && c.bars.every((b) => b.s.sql);
    return {
      text,
      extreme: mean(c.bars.map((b) => zOf.get(b.s.key) ?? 0)),
      fan: isPlayer ? ctx.playerTag(subject) : ctx.teamTag(subject),
      scale: c.bars.map((b) => { const all = [...values.get(b.s.key)!.values()]; return `${b.s.label}: D-I average ${b.s.show(mean(all))}, best ${b.s.show(b.s.lower ? Math.min(...all) : Math.max(...all))}, worst ${b.s.show(b.s.lower ? Math.max(...all) : Math.min(...all))}`; }).join("; "),
      sample: isPlayer ? `${ctx.box.get(subject)!.games} games, ${ctx.box.get(subject)!.minutes} minutes, ${ctx.box.get(subject)!.fga} shots` : `${ctx.ratings.get(subject)!.games} games`,
      small: isPlayer ? ctx.box.get(subject)!.fga < 25 : false,
      verify: boxOnly
        ? `
select p.name, b.team_id, b.games, ${c.bars.map((b) => `round(${b.s.sql}, 3) as ${b.s.key}`).join(", ")}
from player_box_seasons b join players p on p.id = b.player_id
where b.season = ${o.season} and b.minutes >= ${MIN_MINUTES}
  and ${c.bars.map((b) => `${b.s.sql} ${b.s.lower ? "<=" : ">="} ${b.t}`).join("\n  and ")};
-- A player who changed teams mid-season has one row per team here; the analysis adds them up.`
        : `-- Not all of these are box-score stats: the list comes from data/${o.season}/ (tend.json, quality.json${isPlayer ? "" : ", ratings.json"}).\n-- Rerun: npm run analysis -- only-finder ${isPlayer ? "--player" : "--team"} "${playerName ?? teamName}"   and read ${tag}-clubs.csv`,
    };
  });
  const top = ranks.filter((r) => r.d1_rank <= 5);
  if (top.length >= 2)
    list.push({
      text: `${nameOf(subject)} this season: ${top.slice(0, 5).map((r) => `${r.d1_rank === 1 ? "1st" : r.d1_rank === 2 ? "2nd" : r.d1_rank === 3 ? "3rd" : `${r.d1_rank}th`} in ${r.stat.replace(/ \(.*\)$/, "")}`).join(", ")}.`,
      extreme: mean(top.slice(0, 5).map((r) => r.z)),
      fan: isPlayer ? ctx.playerTag(subject) : ctx.teamTag(subject),
      scale: top.slice(0, 5).map((r) => `${r.stat}: ${r.value}, No. ${r.d1_rank} of ${r.of}`).join("; "),
      sample: isPlayer ? `${ctx.box.get(subject)!.games} games, ${ctx.box.get(subject)!.minutes} minutes` : `${ctx.ratings.get(subject)!.games} games`,
      small: false,
      verify: `-- Ranks are in ${tag}-ranks.csv. Box-score ones can be checked against player_box_seasons (season = ${o.season}, minutes >= ${MIN_MINUTES}).`,
    });
  headlines(tag, list, [
    isPlayer ? `Players with ${MIN_MINUTES}+ minutes. Percentages need a minimum number of attempts, named with each stat.` : "Every D-I team in our ratings.",
    `Thresholds are ${nameOf(subject)}'s own figures rounded to a round number, in stats where ${isPlayer ? "he" : "it"} is in the top ${100 * TOP_SHARE}% of D-I.`,
  ]);
}

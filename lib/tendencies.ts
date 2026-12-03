/**
 * Tendencies: how a player or a team plays, as a percentile against
 * Division I. Not how well: a three-point rate of 95 is a description,
 * not a grade. The shot-quality ratings answer the other question.
 *
 * Built in the export (scripts/export-data.ts) from the season's shots,
 * box scores and the efficiency file, into data/<season>/tend.json. The
 * list of tendencies below drives the export, the block on the chart
 * pages and the Shot Explorer's columns.
 *
 * Every rate is pulled toward the Division I rate before it is ranked,
 * by an amount fitted for that statistic (see `fitK`), so that nine
 * shots can't put anyone in the 99th percentile. The page shows the raw
 * rate beside the percentile.
 *
 * What the data cannot do is said on the page, beside the number:
 *   - an assist is only ever recorded on a make, so every assisted
 *     figure is a share of makes;
 *   - there is no record of who was on the floor, so rebound, steal,
 *     block and usage rates are a team's totals prorated by his minutes;
 *   - there is no shot clock, no drive, no rebound or timeout event.
 */

import type { EfficiencyFile } from "./efficiency";

export type Group = "diet" | "creation" | "profile" | "forced";

export const GROUP_LABEL: Record<Group, string> = {
  diet: "Shot diet",
  creation: "Creation",
  profile: "Possession profile",
  forced: "What opponents are made to do",
};

/**
 * How the number varies from one shot or minute to the next, which sets
 * how hard a small sample is pulled toward the average: a share of
 * attempts (0 to 1), a count per attempt or minute, or an average.
 */
type Kind = "share" | "count" | "mean";

export type Tendency = {
  key: string;
  label: string;
  group: Group;
  /** Shown beside the number where the column is a stand-in for something. */
  note?: string;
  /** What the rate is out of, for the page: "of his shots". */
  of: string;
  kind: Kind;
  /** Fewest of `floorOf` to be ranked. */
  floor: number;
  floorOf: string;
  /** Printed as a percentage, or as a plain number with this many places. */
  pct?: boolean;
  places?: number;
  scale?: number;
};

const share = (key: string, label: string, group: Group, of: string, floor: number, floorOf: string, note?: string): Tendency => ({
  key, label, group, of, kind: "share", floor, floorOf, pct: true, places: 1, note,
});

const PRORATED = "Prorated by minutes: there is no record of who was on the floor.";
const MAKES_ONLY = "Assists are only recorded on makes.";

export const PLAYER_TENDENCIES: Tendency[] = [
  share("rim", "Rim rate", "diet", "of his shots", 50, "FGA"),
  share("paint", "Paint rate", "diet", "of his shots", 50, "FGA"),
  share("mid", "Mid-range rate", "diet", "of his shots", 50, "FGA"),
  share("three", "Three rate", "diet", "of his shots", 50, "FGA"),
  share("corner", "Corner share", "diet", "of his threes", 30, "3PA"),
  share("wing", "Wing share", "diet", "of his threes", 30, "3PA"),
  share("top", "Top-of-key share", "diet", "of his threes", 30, "3PA"),
  { key: "dist", label: "Average distance", group: "diet", of: "feet from the basket", kind: "mean", floor: 50, floorOf: "FGA", places: 1 },
  share("astd", "Assisted share", "creation", "of his makes", 20, "FGM", MAKES_ONLY),
  share("unastRim", "Unassisted rim share", "creation", "of his makes at the rim", 15, "rim FGM", MAKES_ONLY),
  { key: "ast", label: "Assist rate", group: "creation", of: "assists per 100 possessions used", kind: "count", floor: 100, floorOf: "minutes", places: 1, scale: 100 },
  { key: "pressure", label: "Rim pressure", group: "creation", of: "average of three percentiles", kind: "mean", floor: 0, floorOf: "", places: 0,
    note: "Built from rim attempt rate, free throw rate and unassisted rim finishes: a proxy, not a count of drives." },
  share("usage", "Usage", "profile", "of his team's plays while on the floor", 100, "minutes", PRORATED),
  share("tov", "Turnover rate", "profile", "of possessions used", 100, "minutes"),
  { key: "ftr", label: "Free throw rate", group: "profile", of: "FTA per 100 FGA", kind: "count", floor: 50, floorOf: "FGA", places: 1, scale: 100 },
  { key: "trips", label: "Trips to the line", group: "profile", of: "per 100 possessions used", kind: "count", floor: 50, floorOf: "FGA", places: 1, scale: 100 },
  share("oreb", "Offensive rebound rate", "profile", "of available rebounds", 100, "minutes", PRORATED),
  share("dreb", "Defensive rebound rate", "profile", "of available rebounds", 100, "minutes", PRORATED),
  share("stl", "Steal rate", "profile", "of opponent possessions", 100, "minutes", PRORATED),
  share("blk", "Block rate", "profile", "of opponent shots at the rim and in the paint", 100, "minutes", PRORATED),
  { key: "pf", label: "Foul rate", group: "profile", of: "fouls per 40 minutes", kind: "count", floor: 100, floorOf: "minutes", places: 1, scale: 40 },
];

const TEAM_FLOOR = 3;
const team = (t: Omit<Tendency, "floor" | "floorOf">): Tendency => ({ ...t, floor: TEAM_FLOOR, floorOf: "games" });
const teamShare = (key: string, label: string, group: Group, of: string, note?: string) =>
  team({ key, label, group, of, kind: "share", pct: true, places: 1, note });

export const TEAM_TENDENCIES: Tendency[] = [
  team({ key: "pace", label: "Pace", group: "profile", of: "possessions per 40 minutes", kind: "mean", places: 1 }),
  teamShare("rim", "Rim rate", "diet", "of its shots"),
  teamShare("paint", "Paint rate", "diet", "of its shots"),
  teamShare("mid", "Mid-range rate", "diet", "of its shots"),
  teamShare("three", "Three rate", "diet", "of its shots"),
  teamShare("corner", "Corner share", "diet", "of its threes"),
  team({ key: "dist", label: "Average distance", group: "diet", of: "feet from the basket", kind: "mean", places: 1 }),
  team({ key: "ftr", label: "Free throw rate", group: "profile", of: "FTA per 100 FGA", kind: "count", places: 1, scale: 100 }),
  teamShare("tov", "Turnover rate", "profile", "of possessions"),
  teamShare("oreb", "Offensive rebound rate", "profile", "of available rebounds"),
  teamShare("astd", "Assisted share", "creation", "of its makes", MAKES_ONLY),
  teamShare("top2", "Ball distribution", "creation", "of its shots taken by its top two shooters"),
  teamShare("oppRim", "Opponent rim rate", "forced", "of opponents' shots"),
  teamShare("oppThree", "Opponent three rate", "forced", "of opponents' shots"),
  teamShare("oppMid", "Opponent mid-range rate", "forced", "of opponents' shots"),
  teamShare("oppCorner", "Opponent corner share", "forced", "of opponents' threes"),
  teamShare("oppTov", "Forced turnover rate", "forced", "of opponents' possessions"),
  teamShare("drebTeam", "Defensive rebound rate", "forced", "of available rebounds"),
  team({ key: "oppFtr", label: "Opponent free throw rate", group: "forced", of: "FTA per 100 FGA", kind: "count", places: 1, scale: 100 }),
  teamShare("oppAstd", "Opponent assisted share", "forced", "of opponents' makes", MAKES_ONLY),
];

/** A tendency as printed: "34.2%", "12.6". */
export function show(t: Tendency, raw: number) {
  const v = raw * (t.pct ? 100 : (t.scale ?? 1));
  return v.toFixed(t.places ?? 1) + (t.pct ? "%" : "");
}

// ── The file ───────────────────────────────────────────────────────

/** Raw rate, percentile 0 to 100. */
export type Score = [number, number];

export type TendencyFile = {
  season: number;
  /** Division I as a whole, by tendency key: players' and teams'. */
  league: { player: Record<string, number>; team: Record<string, number> };
  /** How many were ranked on each. */
  ranked: { player: Record<string, number>; team: Record<string, number> };
  players: Record<number, { fga: number; fgm: number; minutes: number; games: number; v: Record<string, Score> }>;
  teams: Record<number, { games: number; v: Record<string, Score> }>;
  checks: TendencyChecks;
};

export type TendencyChecks = {
  /** Largest distance from 1 of rim + paint + mid + three, and of the three-point shares. */
  dietSum: number;
  threeSum: number;
  /** League turnover rate here and in the efficiency file. */
  turnoverRate: number;
  turnoverRateEff: number;
  /** Team offensive rebound rate: lowest, median, highest. Null without game box scores. */
  orebRange: [number, number, number] | null;
  /** Shots taken by Division I teams, shots taken against them, and shots in games between two of them. */
  offenseShots: number;
  forcedShots: number;
  bothShots: number;
  /** Per tendency: the largest share of ranked players on any one percentile point. */
  lumpiest: { key: string; share: number }[];
};

// ── Inputs ─────────────────────────────────────────────────────────

export type TendShot = {
  game_id: number;
  player_id: number | null;
  team_id: number;
  opponent_id: number;
  score_value: number;
  made: boolean;
  x: number | string | null;
  y: number | string | null;
  zone: string | null;
  assisted: boolean;
};

export type TendBox = {
  player_id: number;
  team_id: number;
  games: number | null;
  minutes: number | null;
  fga: number | null;
  fgm: number | null;
  fta: number | null;
  assists: number | null;
  oreb: number | null;
  dreb: number | null;
  steals: number | null;
  blocks: number | null;
  turnovers?: number | null;
  fouls: number | null;
};

export type TendGameStat = { game_id: number; team_id: number; opponent_id: number | null; oreb: number | null; dreb: number | null };

// ── Tallies ────────────────────────────────────────────────────────

type Diet = {
  /** Located attempts by area. */
  rim: number; paint: number; mid: number; corner: number; wing: number; top: number;
  located: number;
  /** Feet from the basket, summed, and squared. */
  dist: number; dist2: number;
  makes: number; assisted: number;
  rimMakes: number; rimAssisted: number;
};

const newDiet = (): Diet => ({
  rim: 0, paint: 0, mid: 0, corner: 0, wing: 0, top: 0, located: 0, dist: 0, dist2: 0,
  makes: 0, assisted: 0, rimMakes: 0, rimAssisted: 0,
});

const BASKET = { x: 5.25, y: 25 };

function addShot(d: Diet, s: TendShot) {
  if (s.made) {
    d.makes += 1;
    if (s.assisted) d.assisted += 1;
    if (s.zone === "restricted_area") {
      d.rimMakes += 1;
      if (s.assisted) d.rimAssisted += 1;
    }
  }
  if (!s.zone || s.x == null || s.y == null) return;
  d.located += 1;
  const feet = Math.hypot(Number(s.x) - BASKET.x, Number(s.y) - BASKET.y);
  d.dist += feet;
  d.dist2 += feet * feet;
  if (s.zone === "restricted_area") d.rim += 1;
  else if (s.zone === "paint_non_ra") d.paint += 1;
  else if (s.zone === "mid_range") d.mid += 1;
  else if (s.zone === "corner_3_left" || s.zone === "corner_3_right") d.corner += 1;
  else if (s.zone === "top_3") d.top += 1;
  else d.wing += 1;
}

const threes = (d: Diet) => d.corner + d.wing + d.top;

/** One player's or team's figure: the number, what it is out of, and what has to clear the floor. */
type Obs = { num: number; den: number; floor: number };

/** The shot-diet observations every row has, player or team. */
function dietObs(d: Diet, floorFga: number, floorThrees: number, floorMakes: number, floorRim: number): Record<string, Obs> {
  const t = threes(d);
  return {
    rim: { num: d.rim, den: d.located, floor: floorFga },
    paint: { num: d.paint, den: d.located, floor: floorFga },
    mid: { num: d.mid, den: d.located, floor: floorFga },
    three: { num: t, den: d.located, floor: floorFga },
    corner: { num: d.corner, den: t, floor: floorThrees },
    wing: { num: d.wing, den: t, floor: floorThrees },
    top: { num: d.top, den: t, floor: floorThrees },
    dist: { num: d.dist, den: d.located, floor: floorFga },
    astd: { num: d.assisted, den: d.makes, floor: floorMakes },
    unastRim: { num: d.rimMakes - d.rimAssisted, den: d.rimMakes, floor: floorRim },
  };
}

// ── Shrinking and ranking ──────────────────────────────────────────

/**
 * How many attempts' worth of the Division I rate to mix into everyone's
 * own: (num + k x league) / (den + k). k is the variance from one attempt
 * to the next over the variance between players' true rates, the latter
 * being what is left of the spread in observed rates once the noise a
 * sample of each size carries is taken out. A statistic players truly
 * differ on gets a small k and is barely moved; one that is mostly noise
 * at these sample sizes gets a large one.
 */
function fitK(rows: Obs[], kind: Kind, league: number, unitVar: number) {
  const within = kind === "share" ? league * (1 - league) : kind === "count" ? league : unitVar;
  let weight = 0;
  let spread = 0;
  let noise = 0;
  for (const r of rows) {
    const rate = r.num / r.den;
    weight += r.den;
    spread += r.den * (rate - league) ** 2;
    noise += within;
  }
  if (!weight || within <= 0) return 0;
  // Weighted by attempts: the spread of observed rates, less what noise alone would give.
  const between = (spread - noise) / weight;
  if (between <= 0) return weight / rows.length;
  return Math.min(within / between, (5 * weight) / rows.length);
}

/** Percentile of each value among all of them, 0 to 100, ties sharing the middle of their run. */
function percentiles(values: number[]) {
  const order = values.map((v, i) => [v, i] as const).sort((a, b) => a[0] - b[0]);
  const out = new Array<number>(values.length);
  for (let i = 0; i < order.length; ) {
    let j = i;
    while (j < order.length && order[j][0] === order[i][0]) j++;
    const pct = Math.round((100 * (i + j) / 2) / order.length);
    for (let k = i; k < j; k++) out[order[k][1]] = pct;
    i = j;
  }
  return out;
}

/**
 * Rank everyone who clears the floor on one tendency. Returns each id's
 * raw rate and percentile, the league rate, and how many were ranked.
 */
function rank(t: Tendency, all: Map<number, Record<string, Obs>>, unitVar = 0) {
  const ids: number[] = [];
  const rows: Obs[] = [];
  for (const [id, obs] of all) {
    const o = obs[t.key];
    if (!o || o.den <= 0 || o.floor < t.floor) continue;
    ids.push(id);
    rows.push(o);
  }
  const num = rows.reduce((n, r) => n + r.num, 0);
  const den = rows.reduce((n, r) => n + r.den, 0);
  const league = den ? num / den : 0;
  const k = rows.length >= 20 ? fitK(rows, t.kind, league, unitVar) : 0;
  const pct = percentiles(rows.map((r) => (r.num + k * league) / (r.den + k)));
  const scores = new Map<number, Score>();
  ids.forEach((id, i) => scores.set(id, [round(rows[i].num / rows[i].den), pct[i]]));
  return { scores, league: round(league), ranked: ids.length };
}

const round = (v: number) => Math.round(v * 1e4) / 1e4;

// ── Build ──────────────────────────────────────────────────────────

export function buildTendencies(input: {
  season: number;
  d1: Set<number>;
  shots: TendShot[];
  box: TendBox[];
  gameStats: TendGameStat[];
  eff: EfficiencyFile;
}): TendencyFile {
  const { d1, eff } = input;

  // Shots by shooter, by the team that took them and the team that allowed them.
  const byPlayer = new Map<number, Diet>();
  const offense = new Map<number, Diet>();
  const forced = new Map<number, Diet>();
  const shooters = new Map<number, Map<number, number>>();
  const teamGames = new Map<number, Set<number>>();
  /** Opponents' attempts at the rim and in the paint, for block rate. */
  const inside = new Map<number, number>();
  const everyone = newDiet();
  let offenseShots = 0;
  let forcedShots = 0;
  let bothShots = 0;
  const get = (map: Map<number, Diet>, id: number) => {
    let d = map.get(id);
    if (!d) map.set(id, (d = newDiet()));
    return d;
  };
  for (const s of input.shots) {
    const [mine, theirs] = [d1.has(s.team_id), d1.has(s.opponent_id)];
    if (mine) {
      addShot(get(offense, s.team_id), s);
      addShot(everyone, s);
      if (s.player_id != null) {
        addShot(get(byPlayer, s.player_id), s);
        let m = shooters.get(s.team_id);
        if (!m) shooters.set(s.team_id, (m = new Map()));
        m.set(s.player_id, (m.get(s.player_id) ?? 0) + 1);
      }
      let g = teamGames.get(s.team_id);
      if (!g) teamGames.set(s.team_id, (g = new Set()));
      g.add(s.game_id);
    }
    if (theirs) {
      addShot(get(forced, s.opponent_id), s);
      if (s.zone === "restricted_area" || s.zone === "paint_non_ra") inside.set(s.opponent_id, (inside.get(s.opponent_id) ?? 0) + 1);
    }
    if (mine) offenseShots += 1;
    if (theirs) forcedShots += 1;
    if (mine && theirs) bothShots += 1;
  }
  const distVar = everyone.located ? everyone.dist2 / everyone.located - (everyone.dist / everyone.located) ** 2 : 0;

  // Team totals from the box scores: minutes, and rebounds for and against.
  const teamMinutes = new Map<number, number>();
  for (const r of input.box) teamMinutes.set(r.team_id, (teamMinutes.get(r.team_id) ?? 0) + (r.minutes ?? 0));
  // Plays ended, for usage: the standard box-score count, so the rate
  // compares with other sites. (Possessions above take rebounds off for
  // a team but not for a player, which would run every usage high.)
  const plays = (r: TendBox) => (r.fga ?? 0) + 0.44 * (r.fta ?? 0) + (r.turnovers ?? 0);
  const teamPlays = new Map<number, number>();
  for (const r of input.box) teamPlays.set(r.team_id, (teamPlays.get(r.team_id) ?? 0) + plays(r));
  type Boards = { oreb: number; dreb: number; oppOreb: number; oppDreb: number };
  const boards = new Map<number, Boards>();
  const boardsOf = (id: number) => {
    let b = boards.get(id);
    if (!b) boards.set(id, (b = { oreb: 0, dreb: 0, oppOreb: 0, oppDreb: 0 }));
    return b;
  };
  for (const r of input.gameStats) {
    const [o, d] = [r.oreb ?? 0, r.dreb ?? 0];
    const mine = boardsOf(r.team_id);
    mine.oreb += o;
    mine.dreb += d;
    if (r.opponent_id != null) {
      const theirs = boardsOf(r.opponent_id);
      theirs.oppOreb += o;
      theirs.oppDreb += d;
    }
  }
  const haveGames = input.gameStats.length > 0;

  // ── Players ──
  type BoxSum = { games: number; minutes: number; fga: number; fgm: number; fta: number; ast: number; oreb: number; dreb: number; stl: number; blk: number; pf: number };
  const boxOf = new Map<number, BoxSum & { rows: TendBox[] }>();
  for (const r of input.box) {
    let b = boxOf.get(r.player_id);
    if (!b) boxOf.set(r.player_id, (b = { games: 0, minutes: 0, fga: 0, fgm: 0, fta: 0, ast: 0, oreb: 0, dreb: 0, stl: 0, blk: 0, pf: 0, rows: [] }));
    b.games += r.games ?? 0; b.minutes += r.minutes ?? 0; b.fga += r.fga ?? 0; b.fgm += r.fgm ?? 0; b.fta += r.fta ?? 0;
    b.ast += r.assists ?? 0; b.oreb += r.oreb ?? 0; b.dreb += r.dreb ?? 0; b.stl += r.steals ?? 0; b.blk += r.blocks ?? 0; b.pf += r.fouls ?? 0;
    b.rows.push(r);
  }

  const playerObs = new Map<number, Record<string, Obs>>();
  const entered = new Map<number, { fga: number; fgm: number; minutes: number; games: number }>();
  for (const id of new Set([...byPlayer.keys(), ...boxOf.keys()])) {
    const d = byPlayer.get(id) ?? newDiet();
    const b = boxOf.get(id);
    const line = eff.players[id];
    const minutes = b?.minutes ?? 0;
    const fga = b?.fga || d.located;
    // The floor to be in the table at all: 100 minutes, or 50 shots where minutes aren't known.
    if (b ? minutes < 100 : fga < 50) continue;
    entered.set(id, { fga, fgm: b?.fgm || d.makes, minutes, games: b?.games ?? 0 });

    const obs = dietObs(d, d.located, threes(d), d.makes, d.rimMakes);
    if (b && line && line.possessions > 0) {
      const used = line.possessions;
      obs.ast = { num: b.ast, den: used, floor: minutes };
      obs.tov = { num: line.to, den: used, floor: minutes };
      if (line.trips) {
        const trips = Object.values(line.trips).reduce((n, t) => n + t[0], 0);
        obs.trips = { num: trips, den: used, floor: fga };
      }
      // What his teams did while he could have been on the floor: each
      // team's total, times the share of its minutes he played.
      let ended = 0, onPlays = 0, oppPoss = 0, orebChances = 0, drebChances = 0, oppInside = 0;
      for (const r of b.rows) {
        const all = teamMinutes.get(r.team_id) ?? 0;
        if (!all) continue;
        const on = (r.minutes ?? 0) / (all / 5);
        const t = eff.teams[r.team_id];
        ended += plays(r);
        onPlays += on * (teamPlays.get(r.team_id) ?? 0);
        oppPoss += on * (t?.defense?.possessions ?? 0);
        const tb = boards.get(r.team_id);
        if (tb) {
          orebChances += on * (tb.oreb + tb.oppDreb);
          drebChances += on * (tb.dreb + tb.oppOreb);
        }
        oppInside += on * (inside.get(r.team_id) ?? 0);
      }
      if (onPlays) obs.usage = { num: ended, den: onPlays, floor: minutes };
      if (oppPoss) obs.stl = { num: b.stl, den: oppPoss, floor: minutes };
      if (haveGames && orebChances) obs.oreb = { num: b.oreb, den: orebChances, floor: minutes };
      if (haveGames && drebChances) obs.dreb = { num: b.dreb, den: drebChances, floor: minutes };
      if (oppInside) obs.blk = { num: b.blk, den: oppInside, floor: minutes };
    }
    if (b) {
      if (b.fga) obs.ftr = { num: b.fta, den: b.fga, floor: b.fga };
      if (minutes) obs.pf = { num: b.pf, den: minutes, floor: minutes };
    }
    playerObs.set(id, obs);
  }

  const file: TendencyFile = {
    season: input.season,
    league: { player: {}, team: {} },
    ranked: { player: {}, team: {} },
    players: {},
    teams: {},
    checks: {
      dietSum: 0, threeSum: 0, turnoverRate: 0, turnoverRateEff: 0, orebRange: null,
      offenseShots, forcedShots, bothShots, lumpiest: [],
    },
  };
  for (const [id, e] of entered) file.players[id] = { ...e, v: {} };

  const lumps: { key: string; share: number }[] = [];
  const lump = (key: string, scores: Map<number, Score>) => {
    if (scores.size < 200) return;
    const count = new Map<number, number>();
    for (const [, p] of scores.values()) count.set(p, (count.get(p) ?? 0) + 1);
    lumps.push({ key, share: round(Math.max(...count.values()) / scores.size) });
  };

  for (const t of PLAYER_TENDENCIES) {
    if (t.key === "pressure") continue;
    const r = rank(t, playerObs, distVar);
    if (!r.ranked) continue;
    file.league.player[t.key] = r.league;
    file.ranked.player[t.key] = r.ranked;
    for (const [id, score] of r.scores) file.players[id].v[t.key] = score;
    lump(t.key, r.scores);
  }
  // Rim pressure: the three percentiles averaged, each scaled first, so
  // no one of them outweighs the others for reasons of arithmetic.
  let pressured = 0;
  for (const p of Object.values(file.players)) {
    const parts = [p.v.rim, p.v.ftr, p.v.unastRim];
    if (parts.some((s) => !s)) continue;
    const avg = Math.round(parts.reduce((n, s) => n + s![1], 0) / 3);
    p.v.pressure = [avg, avg];
    pressured++;
  }
  if (pressured) {
    file.ranked.player.pressure = pressured;
    file.league.player.pressure = 50;
  }

  // ── Teams ──
  const teamObs = new Map<number, Record<string, Obs>>();
  for (const id of d1) {
    const games = teamGames.get(id)?.size ?? 0;
    const off = offense.get(id);
    if (!off || !games) continue;
    const line = eff.teams[id];
    const obs: Record<string, Obs> = {};
    const mine = dietObs(off, games, games, games, games);
    for (const k of ["rim", "paint", "mid", "three", "corner", "dist", "astd"]) obs[k] = mine[k];
    const top2 = [...(shooters.get(id)?.values() ?? [])].sort((a, b) => b - a).slice(0, 2).reduce((n, v) => n + v, 0);
    const taken = [...(shooters.get(id)?.values() ?? [])].reduce((n, v) => n + v, 0);
    obs.top2 = { num: top2, den: taken, floor: games };

    const def = forced.get(id);
    if (def) {
      const theirs = dietObs(def, games, games, games, games);
      obs.oppRim = theirs.rim;
      obs.oppThree = theirs.three;
      obs.oppMid = theirs.mid;
      obs.oppCorner = theirs.corner;
      obs.oppAstd = theirs.astd;
    }
    if (line) {
      const o = line.offense;
      const minutes = teamMinutes.get(id) ?? 0;
      if (o.possessions && minutes) obs.pace = { num: o.possessions * 40, den: minutes / 5, floor: games };
      if (o.fga) obs.ftr = { num: o.fta, den: o.fga, floor: games };
      if (o.possessions) obs.tov = { num: o.to, den: o.possessions, floor: games };
      const d = line.defense;
      if (d?.possessions) obs.oppTov = { num: d.to, den: d.possessions, floor: games };
      if (d?.fga) obs.oppFtr = { num: d.fta, den: d.fga, floor: games };
    }
    const tb = boards.get(id);
    if (haveGames && tb) {
      if (tb.oreb + tb.oppDreb) obs.oreb = { num: tb.oreb, den: tb.oreb + tb.oppDreb, floor: games };
      if (tb.dreb + tb.oppOreb) obs.drebTeam = { num: tb.dreb, den: tb.dreb + tb.oppOreb, floor: games };
    }
    teamObs.set(id, obs);
    file.teams[id] = { games, v: {} };
  }
  // A team's pace varies little from game to game next to its shot mix; its spread is fitted like an average's.
  for (const t of TEAM_TENDENCIES) {
    const r = rank(t, teamObs, t.key === "dist" ? distVar : 0);
    if (!r.ranked) continue;
    file.league.team[t.key] = r.league;
    file.ranked.team[t.key] = r.ranked;
    for (const [id, score] of r.scores) file.teams[id].v[t.key] = score;
    lump(`team:${t.key}`, r.scores);
  }

  // ── Checks ──
  for (const obs of playerObs.values()) {
    const o = obs.rim;
    if (o?.den) {
      const sum = (obs.rim.num + obs.paint.num + obs.mid.num + obs.three.num) / o.den;
      file.checks.dietSum = Math.max(file.checks.dietSum, Math.abs(1 - sum));
    }
    const c = obs.corner;
    if (c?.den) {
      const sum = (obs.corner.num + obs.wing.num + obs.top.num) / c.den;
      file.checks.threeSum = Math.max(file.checks.threeSum, Math.abs(1 - sum));
    }
  }
  let to = 0;
  let poss = 0;
  for (const id of teamObs.keys()) {
    const o = eff.teams[id]?.offense;
    if (!o) continue;
    to += o.to;
    poss += o.possessions;
  }
  file.checks.turnoverRate = poss ? round(to / poss) : 0;
  file.checks.turnoverRateEff = eff.league.possessions ? round(eff.league.to / eff.league.possessions) : 0;
  const orebs = [...teamObs.values()].flatMap((o) => (o.oreb ? [o.oreb.num / o.oreb.den] : [])).sort((a, b) => a - b);
  if (orebs.length) file.checks.orebRange = [round(orebs[0]), round(orebs[orebs.length >> 1]), round(orebs[orebs.length - 1])];
  file.checks.lumpiest = lumps.sort((a, b) => b.share - a.share).slice(0, 6);
  return file;
}

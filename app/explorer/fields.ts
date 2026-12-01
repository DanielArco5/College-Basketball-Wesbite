/**
 * What the Shot Explorer knows about a player, and everything it can
 * show, filter and sort by. The table, the filters and the shared link
 * are all driven from the three lists here:
 *
 *   SHOT_TYPES   the shot types the zone selector offers
 *   TEXT_FIELDS  fields filtered by picking values (multi-select)
 *   METRICS      numeric columns: each can be sorted and given a min/max
 *
 * To add a filterable field, add one entry to TEXT_FIELDS or METRICS.
 */

import { PLAYER_TENDENCIES } from "@/lib/tendencies";

/** One row of public/data/<season>/explorer.json (scripts/export-data.ts). */
export type RawPlayer = (number | string)[];

export type Player = {
  id: number;
  name: string;
  teamId: number;
  team: string;
  conf: string;
  pos: string;
  height: number;
  games: number;
  minutes: number;
  points: number;
  fga: number;
  fgm: number;
  tpa: number;
  tpm: number;
  fta: number;
  ftm: number;
  to: number;
  oreb: number;
  /** Possessions used: shots, turnovers and trips to the line. */
  poss: number;
  /** Attempts and makes for each of the eight zones, in ZONES order. */
  z: number[];
  /** Attempts, makes, points. */
  putback: [number, number, number];
  quick: [number, number, number];
  assisted: number;
  /** Whether he has a page of his own to link to. */
  page: boolean;
  /** For each of PLAYER_TENDENCIES, in order: percentile (-1 unranked), raw rate x 10,000. */
  tend: number[];
};

export function decode(r: RawPlayer, teams: Map<number, { school: string; conf: string }>): Player {
  const n = (i: number) => Number(r[i]) || 0;
  const team = teams.get(n(2));
  return {
    id: n(0),
    name: String(r[1]),
    teamId: n(2),
    team: team?.school ?? "",
    conf: team?.conf ?? "",
    pos: String(r[3] || "Unknown"),
    height: n(4),
    games: n(5),
    minutes: n(6),
    points: n(7),
    fga: n(8),
    fgm: n(9),
    tpa: n(10),
    tpm: n(11),
    fta: n(12),
    ftm: n(13),
    to: n(14),
    oreb: n(15),
    poss: n(16) / 10,
    z: r.slice(17, 33).map(Number),
    putback: [n(33), n(34), n(35)],
    quick: [n(36), n(37), n(38)],
    assisted: n(39),
    page: n(40) === 1,
    tend: r.slice(41).map(Number),
  };
}

// ── Shot types ─────────────────────────────────────────────────────

/** Zone order in a row: restricted area, paint, mid-range, corner left, corner right, wing left, wing right, top. */
const zone = (...index: number[]) => ({
  att: (p: Player) => index.reduce((n, i) => n + p.z[2 * i], 0),
  made: (p: Player) => index.reduce((n, i) => n + p.z[2 * i + 1], 0),
});

export type ShotType = {
  key: string;
  label: string;
  /** Header for the wide view. */
  short: string;
  att: (p: Player) => number;
  made: (p: Player) => number;
  points: (p: Player) => number;
  /** Least attempts to list a player by default. */
  min: number;
};

const worth = (value: number, t: { made: (p: Player) => number }) => (p: Player) => value * t.made(p);
const zoneType = (key: string, label: string, short: string, value: number, index: number[], min = 20): ShotType => {
  const t = zone(...index);
  return { key, label, short, ...t, points: worth(value, t), min };
};

export const SHOT_TYPES: ShotType[] = [
  { key: "fg", label: "All field goals", short: "FG", att: (p) => p.fga, made: (p) => p.fgm, points: (p) => 2 * p.fgm + p.tpm, min: 50 },
  { key: "two", label: "Twos", short: "2PT", att: (p) => p.fga - p.tpa, made: (p) => p.fgm - p.tpm, points: (p) => 2 * (p.fgm - p.tpm), min: 30 },
  { key: "three", label: "Threes", short: "3PT", att: (p) => p.tpa, made: (p) => p.tpm, points: (p) => 3 * p.tpm, min: 20 },
  { key: "ft", label: "Free throws", short: "FT", att: (p) => p.fta, made: (p) => p.ftm, points: (p) => p.ftm, min: 20 },
  zoneType("rim", "Restricted area", "Rim", 2, [0]),
  zoneType("paint", "Paint, outside the restricted area", "Paint", 2, [1]),
  zoneType("mid", "Mid-range", "Mid", 2, [2]),
  zoneType("c3", "Corner threes", "Corner 3", 3, [3, 4], 10),
  zoneType("ab3", "Above-the-break threes", "Above-break 3", 3, [5, 6, 7]),
  zoneType("c3l", "Corner three, left", "Left corner", 3, [3], 10),
  zoneType("c3r", "Corner three, right", "Right corner", 3, [4], 10),
  zoneType("w3l", "Wing three, left", "Left wing", 3, [5], 10),
  zoneType("w3r", "Wing three, right", "Right wing", 3, [6], 10),
  zoneType("top3", "Top-of-the-key three", "Top", 3, [7], 10),
  { key: "putback", label: "Putbacks", short: "Putback", att: (p) => p.putback[0], made: (p) => p.putback[1], points: (p) => p.putback[2], min: 10 },
  { key: "quick", label: "Quick shots", short: "Quick", att: (p) => p.quick[0], made: (p) => p.quick[1], points: (p) => p.quick[2], min: 10 },
];

export const shotType = (key: string) => SHOT_TYPES.find((t) => t.key === key) ?? SHOT_TYPES[0];

// ── Text fields: multi-select filters ──────────────────────────────

export type TextField = { key: string; label: string; get: (p: Player) => string };

export const TEXT_FIELDS: TextField[] = [
  { key: "pos", label: "Position", get: (p) => p.pos },
  { key: "conf", label: "Conference", get: (p) => p.conf },
  { key: "team", label: "Team", get: (p) => p.team },
];

// ── Numeric columns ────────────────────────────────────────────────

/**
 * A number about a player. With `den` it's a rate, num / den x scale,
 * and a group's figure is the sum of num over the sum of den (so
 * "centers shoot 64% from the line" weighs every attempt equally).
 * Without `den` it's a count, and a group's figure is the average.
 * `t` is the shot type picked in the zone selector.
 */
export type Metric = {
  key: string;
  label: string;
  title: string;
  num: (p: Player, t: ShotType) => number;
  den?: (p: Player, t: ShotType) => number;
  scale?: number;
  places: number;
  suffix?: string;
  /** Follows the shot type picked; shown first. */
  byType?: boolean;
  /** A total (attempts, makes): the group figure is the sum, not the average. */
  total?: boolean;
  /** A tendency percentile: how often, against Division I. Not a grade. */
  tendency?: boolean;
  /** Its value, when it isn't num over den: null when he isn't ranked on it. */
  get?: (p: Player) => number | null;
};

export const METRICS: Metric[] = [
  { key: "att", label: "Att", title: "Attempts of the shot type picked", num: (p, t) => t.att(p), places: 0, byType: true, total: true },
  { key: "made", label: "Made", title: "Makes of the shot type picked", num: (p, t) => t.made(p), places: 0, byType: true, total: true },
  { key: "miss", label: "Missed", title: "Misses of the shot type picked", num: (p, t) => t.att(p) - t.made(p), places: 0, byType: true, total: true },
  { key: "pct", label: "%", title: "Makes over attempts", num: (p, t) => t.made(p), den: (p, t) => t.att(p), scale: 100, places: 1, byType: true },
  { key: "pps", label: "Pts/shot", title: "Points per shot of this type. For free throws, points per attempt", num: (p, t) => t.points(p), den: (p, t) => t.att(p), places: 2, byType: true },
  { key: "share", label: "Share", title: "This shot type as a share of his field goal attempts (of FGA plus FTA for free throws)", num: (p, t) => t.att(p), den: (p, t) => (t.key === "ft" ? p.fga + p.fta : p.fga), scale: 100, places: 1, byType: true },
  { key: "fgpct", label: "FG%", title: "Field goal percentage, all shots", num: (p) => p.fgm, den: (p) => p.fga, scale: 100, places: 1 },
  { key: "tppct", label: "3P%", title: "Three-point percentage", num: (p) => p.tpm, den: (p) => p.tpa, scale: 100, places: 1 },
  { key: "ftpct", label: "FT%", title: "Free throw percentage", num: (p) => p.ftm, den: (p) => p.fta, scale: 100, places: 1 },
  { key: "ppp", label: "PPP", title: "Points per possession used: points over his shots, turnovers and trips to the line", num: (p) => p.points, den: (p) => p.poss, places: 2 },
  { key: "torate", label: "TO%", title: "Turnovers per 100 possessions used", num: (p) => p.to, den: (p) => p.poss, scale: 100, places: 1 },
  { key: "oreb40", label: "OREB/40", title: "Offensive rebounds per 40 minutes", num: (p) => p.oreb, den: (p) => p.minutes, scale: 40, places: 1 },
  { key: "astd", label: "Ast'd", title: "Share of his made field goals that were assisted", num: (p) => p.assisted, den: (p) => p.fgm, scale: 100, places: 0 },
  { key: "ppg", label: "PPG", title: "Points per game", num: (p) => p.points, den: (p) => p.games, places: 1 },
  { key: "mpg", label: "MPG", title: "Minutes per game", num: (p) => p.minutes, den: (p) => p.games, places: 1 },
  { key: "gp", label: "GP", title: "Games played", num: (p) => p.games, places: 0 },
];

/** Every tendency as a column: the percentile, so "80 or above" works as a filter. */
const TENDENCY_METRICS: Metric[] = PLAYER_TENDENCIES.map((t, i) => ({
  key: `t_${t.key}`,
  label: t.label,
  title: `${t.label}: percentile against Division I players with 100+ minutes (${t.of}). How often, not how well.${t.note ? ` ${t.note}` : ""}`,
  num: (p) => p.tend[2 * i] ?? -1,
  get: (p) => ((p.tend[2 * i] ?? -1) < 0 ? null : p.tend[2 * i]),
  places: 0,
  tendency: true,
}));
METRICS.push(...TENDENCY_METRICS);

export const metric = (key: string) => METRICS.find((m) => m.key === key);

/** A metric's value for one player; null when it has nothing to divide by. */
export function valueOf(m: Metric, p: Player, t: ShotType): number | null {
  if (m.get) return m.get(p);
  const n = m.num(p, t);
  if (!m.den) return n;
  const d = m.den(p, t);
  return d > 0 ? (n / d) * (m.scale ?? 1) : null;
}

/** The same for a group of players. */
export function groupValue(m: Metric, players: Player[], t: ShotType): number | null {
  if (!players.length) return null;
  if (!m.den) {
    const known = players.map((p) => valueOf(m, p, t)).filter((v): v is number => v !== null);
    if (!known.length) return null;
    const sum = known.reduce((s, v) => s + v, 0);
    return m.total ? sum : sum / known.length;
  }
  let n = 0;
  let d = 0;
  for (const p of players) {
    n += m.num(p, t);
    d += m.den(p, t);
  }
  return d > 0 ? (n / d) * (m.scale ?? 1) : null;
}

export function format(m: Metric, v: number | null) {
  if (v === null) return "–";
  return (m.places ? v.toFixed(m.places) : Math.round(v).toLocaleString("en-US")) + (m.suffix ?? "");
}

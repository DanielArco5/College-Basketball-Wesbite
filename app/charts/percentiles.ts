import {
  getAllBox,
  getEfficiency,
  getQuality,
  getTeamTotals,
  getTeams,
  type BoxSeason,
  type Season,
} from "@/lib/static-data";
import type { Slider, SliderSet } from "./Sliders";

/**
 * The percentile bars under a chart: where a player or a team stands in
 * Division I on each number, 1 to 99, higher always the better end. Runs
 * at build time; the page gets only the finished rows.
 *
 * A player is measured against players with real playing time, a team
 * against every team. Someone short of a minimum still gets a bar: where
 * he would stand among those who met it.
 */

/** Minutes for a player to be part of the comparison, and attempts for a shooting split. */
const MIN_MINUTES = 100;
const MIN_ATTEMPTS = 15;
const MIN_POSSESSIONS = 50;

type Stat = {
  key: string;
  label: string;
  group: string;
  /** True when a low number is the good end. */
  low?: boolean;
  show: (v: number, detail?: string) => string;
};

const one = (v: number) => v.toFixed(1);
const share = (v: number, detail?: string) => `${(100 * v).toFixed(1)}%${detail ? ` (${detail})` : ""}`;
const two = (v: number) => v.toFixed(2);
const whole = (v: number) => String(Math.round(v));

const PLAYER: Stat[] = [
  { key: "rating", label: "Shot rating", group: "Shooting", show: whole },
  { key: "quality", label: "Shot quality", group: "Shooting", show: whole },
  { key: "making", label: "Shot making", group: "Shooting", show: whole },
  { key: "ppp", label: "Points per possession", group: "Shooting", show: two },
  { key: "efg", label: "Effective FG%", group: "Shooting", show: share },
  { key: "ts", label: "True shooting %", group: "Shooting", show: share },
  { key: "two", label: "2PT%", group: "Shooting", show: share },
  { key: "three", label: "3PT%", group: "Shooting", show: share },
  { key: "ft", label: "FT%", group: "Shooting", show: share },
  { key: "pts", label: "Points", group: "Per game", show: one },
  { key: "reb", label: "Rebounds", group: "Per game", show: one },
  { key: "ast", label: "Assists", group: "Per game", show: one },
  { key: "stl", label: "Steals", group: "Per game", show: one },
  { key: "blk", label: "Blocks", group: "Per game", show: one },
  { key: "tov", label: "Turnovers", group: "Per game", low: true, show: one },
  { key: "toRate", label: "Turnover rate", group: "Per game", low: true, show: share },
  { key: "pf", label: "Fouls", group: "Per game", low: true, show: one },
];

const TEAM = (defense: boolean): Stat[] => [
  { key: "rating", label: defense ? "Shot defense rating" : "Shot rating", group: "Shot quality", show: whole },
  { key: "quality", label: defense ? "Looks allowed" : "Shot quality", group: "Shot quality", show: whole },
  { key: "making", label: defense ? "Makes allowed" : "Shot making", group: "Shot quality", show: whole },
  { key: "ppp", label: defense ? "Points per possession allowed" : "Points per possession", group: "Efficiency", low: defense, show: two },
  { key: "efg", label: defense ? "Opponent effective FG%" : "Effective FG%", group: "Efficiency", low: defense, show: share },
  { key: "three", label: defense ? "Opponent 3PT%" : "3PT%", group: "Efficiency", low: defense, show: share },
  ...(defense ? [] : [{ key: "ft", label: "FT%", group: "Efficiency", show: share }]),
  { key: "toRate", label: defense ? "Turnovers forced" : "Turnover rate", group: "Efficiency", low: !defense, show: share },
];

/** One player's or team's numbers: the value, and what to print beside it. */
type Values = Record<string, { v: number; detail?: string } | undefined>;

const cache = new Map<string, unknown>();
function once<T>(key: string, make: () => T): T {
  if (!cache.has(key)) cache.set(key, make());
  return cache.get(key) as T;
}

/** 1 to 99: the share of `pool` this value beats, ties counted half. */
function percentile(pool: number[], v: number, low: boolean) {
  if (pool.length < 20) return null;
  let below = 0;
  let equal = 0;
  for (const p of pool) {
    if (p < v) below++;
    else if (p === v) equal++;
  }
  const pct = (100 * (below + 0.5 * equal)) / pool.length;
  return Math.max(1, Math.min(99, Math.round(low ? 100 - pct : pct)));
}

function rows(stats: Stat[], mine: Values, pools: Map<string, number[]>, kind: string, season: number): Slider[] {
  return stats.flatMap((s) => {
    const m = mine[s.key];
    if (!m) return [];
    const pct = percentile(pools.get(s.key) ?? [], m.v, !!s.low);
    return pct == null ? [] : [{ label: s.label, group: s.group, value: s.show(m.v, m.detail), pct, href: `/percentiles#${kind}/${s.key}/${season}` }];
  });
}

function pools(all: { values: Values; qualifies: boolean }[], stats: Stat[]) {
  const out = new Map<string, number[]>();
  for (const s of stats) {
    out.set(
      s.key,
      all.flatMap((a) => (a.qualifies && a.values[s.key] ? [a.values[s.key]!.v] : [])),
    );
  }
  return out;
}

// ── Players ────────────────────────────────────────────────────────

type BoxSum = Record<Exclude<keyof BoxSeason, "player_id" | "team_id">, number>;

function players(s: Season) {
  return once(`players:${s}`, () => {
    const box = new Map<number, BoxSum>();
    for (const row of getAllBox(s)) {
      const sum = box.get(row.player_id) ?? ({} as BoxSum);
      for (const [k, v] of Object.entries(row)) {
        if (k === "player_id" || k === "team_id") continue;
        sum[k as keyof BoxSum] = (sum[k as keyof BoxSum] ?? 0) + ((v as number | null) ?? 0);
      }
      box.set(row.player_id, sum);
    }
    const quality = new Map((getQuality(s)?.players ?? []).map((p) => [p.player_id, p]));
    const eff = getEfficiency(s)?.players ?? {};

    const all = new Map<number, { values: Values; qualifies: boolean; games: number; starts: number; minutes: number; fga: number }>();
    for (const [id, b] of box) {
      if (!b.games) continue;
      const v: Values = {};
      const split = (key: string, made: number, att: number) => {
        if (att >= MIN_ATTEMPTS) v[key] = { v: made / att, detail: `${made}/${att}` };
      };
      for (const [key, field] of [["pts", "points"], ["reb", "rebounds"], ["ast", "assists"], ["stl", "steals"], ["blk", "blocks"], ["tov", "turnovers"], ["pf", "fouls"]] as const) {
        v[key] = { v: b[field] / b.games };
      }
      split("two", b.two_m, b.two_a);
      split("three", b.three_m, b.three_a);
      split("ft", b.ftm, b.fta);
      if (b.fga >= MIN_ATTEMPTS) {
        v.efg = { v: (b.fgm + 0.5 * b.three_m) / b.fga };
        v.ts = { v: b.points / (2 * (b.fga + 0.44 * b.fta)) };
      }
      const q = quality.get(id);
      if (q?.rank != null) {
        v.rating = { v: q.rating };
        v.quality = { v: q.qualityRating };
        v.making = { v: q.makingRating };
      }
      const e = eff[id];
      if (e && e.ppp != null && e.possessions >= MIN_POSSESSIONS) {
        v.ppp = { v: e.ppp };
        v.toRate = { v: e.to / e.possessions };
      }
      all.set(id, { values: v, qualifies: b.minutes >= MIN_MINUTES, games: b.games, starts: b.starts, minutes: b.minutes, fga: b.fga });
    }
    return { all, pools: pools([...all.values()], PLAYER) };
  });
}

export function playerSliders(s: Season, id: number): SliderSet | null {
  const { all, pools: p } = players(s);
  const me = all.get(id);
  if (!me) return null;
  const list = rows(PLAYER, me.values, p, "player", s);
  if (!list.length) return null;
  return {
    rows: list,
    head: `${me.games} games${me.starts ? ` (${me.starts} starts)` : ""} · ${(me.minutes / me.games).toFixed(1)} min per game`,
    against: `Division I players with ${MIN_MINUTES}+ minutes`,
    note: me.qualifies ? null : `He has played under ${MIN_MINUTES} minutes, so each bar is where he would stand among them.`,
  };
}

// ── Teams ──────────────────────────────────────────────────────────

function teams(s: Season, side: "offense" | "defense") {
  return once(`teams:${s}:${side}`, () => {
    const quality = new Map((getQuality(s)?.teams ?? []).map((t) => [t.team_id, t]));
    const eff = getEfficiency(s)?.teams ?? {};
    const all = new Map<number, { values: Values; qualifies: boolean }>();
    for (const t of getTeams(s)) {
      const v: Values = {};
      const q = quality.get(t.id)?.[side];
      if (q) {
        v.rating = { v: q.rating };
        v.quality = { v: q.qualityRating };
        v.making = { v: q.makingRating };
      }
      const e = eff[t.id]?.[side];
      if (e && e.ppp != null && e.possessions) {
        v.ppp = { v: e.ppp };
        v.toRate = { v: e.to / e.possessions };
        if (e.fta) v.ft = { v: e.ftm / e.fta, detail: `${e.ftm}/${e.fta}` };
      }
      const tot = getTeamTotals(s, t.id, side);
      if (tot?.attempts) {
        v.efg = { v: (tot.makes + 0.5 * tot.three_makes) / tot.attempts };
        if (tot.three_attempts) v.three = { v: tot.three_makes / tot.three_attempts, detail: `${tot.three_makes}/${tot.three_attempts}` };
      }
      if (Object.keys(v).length) all.set(t.id, { values: v, qualifies: true });
    }
    return { all, pools: pools([...all.values()], TEAM(side === "defense")) };
  });
}

export function teamSliders(s: Season, id: number, side: "offense" | "defense"): SliderSet | null {
  const { all, pools: p } = teams(s, side);
  const me = all.get(id);
  if (!me) return null;
  const list = rows(TEAM(side === "defense"), me.values, p, side === "defense" ? "defense" : "team", s);
  if (!list.length) return null;
  return { rows: list, head: null, against: `all ${all.size} Division I teams`, note: null };
}

// ── Leaderboards ───────────────────────────────────────────────────

/** How a number prints: the value times `mult`, to `places`, then `suffix`. */
export type StatFormat = { mult: number; places: number; suffix: string };

const FORMAT = new Map<Stat["show"], StatFormat>([
  [one, { mult: 1, places: 1, suffix: "" }],
  [two, { mult: 1, places: 2, suffix: "" }],
  [whole, { mult: 1, places: 0, suffix: "" }],
  [share, { mult: 100, places: 1, suffix: "%" }],
]);

export type StatColumn = {
  key: string;
  label: string;
  group: string;
  /** True when a low number is the good end. */
  low: boolean;
  format: StatFormat;
  /** Who gets a number in this column, beyond the table's own floor: "15+ attempts". */
  floor: string;
};

export type StatRow = {
  id: number;
  games: number | null;
  minutes: number | null;
  fga: number | null;
  /** For each column, in order: the number and its percentile (1 to 99), or null. */
  cells: ([number, number] | null)[];
};

const FLOOR: Record<string, string> = {
  two: `${MIN_ATTEMPTS}+ attempts`,
  three: `${MIN_ATTEMPTS}+ attempts`,
  ft: `${MIN_ATTEMPTS}+ attempts`,
  efg: `${MIN_ATTEMPTS}+ field goal attempts`,
  ts: `${MIN_ATTEMPTS}+ field goal attempts`,
  ppp: `${MIN_POSSESSIONS}+ possessions used`,
  toRate: `${MIN_POSSESSIONS}+ possessions used`,
};

function table(
  stats: Stat[],
  all: Map<number, { values: Values; qualifies: boolean; games?: number; minutes?: number; fga?: number }>,
  p: Map<string, number[]>,
  floors: Record<string, string>,
): { columns: StatColumn[]; rows: StatRow[] } {
  return {
    columns: stats.map((s) => ({
      key: s.key,
      label: s.label,
      group: s.group,
      low: !!s.low,
      format: FORMAT.get(s.show) ?? { mult: 1, places: 1, suffix: "" },
      floor: floors[s.key] ?? "",
    })),
    rows: [...all].flatMap(([id, a]) => {
      if (!a.qualifies) return [];
      const cells = stats.map((s): [number, number] | null => {
        const m = a.values[s.key];
        const pct = m && percentile(p.get(s.key) ?? [], m.v, !!s.low);
        return m && pct != null ? [m.v, pct] : null;
      });
      return cells.some(Boolean)
        ? [{ id, games: a.games ?? null, minutes: a.minutes ?? null, fga: a.fga ?? null, cells }]
        : [];
    }),
  };
}

/** Every player with enough minutes, and his number and percentile on each bar. */
export function playerTable(s: Season) {
  const { all, pools: p } = players(s);
  const shots = getQuality(s)?.minAttempts;
  const rated = shots ? `${shots}+ shots` : "";
  return table(PLAYER, all, p, { ...FLOOR, rating: rated, quality: rated, making: rated });
}

/** Every team, and its number and percentile on each bar for one side of the ball. */
export function teamTable(s: Season, side: "offense" | "defense") {
  const { all, pools: p } = teams(s, side);
  return table(TEAM(side === "defense"), all, p, {});
}

export const RANKED_MINUTES = MIN_MINUTES;

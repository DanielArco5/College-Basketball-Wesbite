/**
 * Game flow: who led, for how long and by how much, in every game
 * between two Division I teams. One row per team per game.
 *
 * Built from the field goals and free throws already in the database,
 * replayed in order. A game whose plays don't add up to its final score
 * is left out: its score at any moment can't be trusted.
 *
 * Used by the export (public/data/<season>/flow.json, for the Explorer
 * page) and by the analysis scripts (scripts/analysis/led.ts).
 */

export type FlowGame = {
  id: number;
  start_date: string;
  home_team_id: number;
  away_team_id: number;
  home_points: number | null;
  away_points: number | null;
  status: string;
};

/** A field goal or a free throw. `order` breaks ties within one second. */
export type FlowPlay = {
  game_id: number;
  team_id: number;
  period: number | null;
  seconds: number | null;
  made: boolean;
  value: number;
  order: number;
};

export type Site = "home" | "away" | "neutral";

export type FlowRow = {
  game: number;
  date: string;
  team: number;
  opp: number;
  site: Site;
  won: boolean;
  pf: number;
  pa: number;
  /** Seconds in front, behind and level. Together: `total`. */
  led: number;
  trailed: number;
  tied: number;
  total: number;
  maxLead: number;
  maxDeficit: number;
  /** Margin at halftime, and with five minutes left in regulation. */
  half: number;
  five: number;
  /** Times the lead passed from one team to the other. The same for both sides. */
  changes: number;
  oppRank: number | null;
  oppConf: string;
  /** The share of the game this team was expected to lead, or NaN without ratings. */
  expected: number;
};

const LEN = (period: number) => (period <= 2 ? 1200 : 300);
const elapsed = (period: number, seconds: number) => {
  let t = 0;
  for (let i = 1; i < period; i++) t += LEN(i);
  return t + LEN(period) - seconds;
};

export function gameFlow(input: {
  games: FlowGame[];
  plays: FlowPlay[];
  /** Division I team ids. */
  d1: Set<number>;
  /** Games on a neutral floor. */
  neutral: Set<number>;
  rating: (team: number) => number | undefined;
  rank: (team: number) => number | undefined;
  conference: (team: number) => string;
}): FlowRow[] {
  const byGame = new Map<number, FlowPlay[]>();
  for (const p of input.plays) {
    const list = byGame.get(p.game_id);
    if (list) list.push(p);
    else byGame.set(p.game_id, [p]);
  }
  const rows: FlowRow[] = [];
  for (const g of input.games) {
    if (g.status !== "final" || g.home_points == null || g.away_points == null) continue;
    if (!input.d1.has(g.home_team_id) || !input.d1.has(g.away_team_id)) continue;
    const plays = byGame.get(g.id);
    if (!plays || plays.some((p) => p.period == null || p.seconds == null)) continue;
    plays.sort((a, b) => a.period! - b.period! || b.seconds! - a.seconds! || a.order - b.order);
    const total = elapsed(Math.max(2, ...plays.map((p) => p.period!)), 0);
    let home = 0;
    let away = 0;
    let at = 0;
    let half = 0;
    let five = 0;
    let hi = 0;
    let lo = 0;
    let changes = 0;
    let last = 0; // who led last: 1 home, -1 away, 0 nobody yet
    const time = { home: 0, tied: 0, away: 0 };
    for (const p of plays) {
      if (!p.made) continue;
      const t = elapsed(p.period!, p.seconds!);
      time[home > away ? "home" : home < away ? "away" : "tied"] += t - at;
      at = t;
      if (p.team_id === g.home_team_id) home += p.value;
      else away += p.value;
      const m = home - away;
      if (t <= 1200) half = m;
      if (t <= 2100) five = m;
      hi = Math.max(hi, m);
      lo = Math.min(lo, m);
      const now = Math.sign(m);
      if (now !== 0) {
        if (last !== 0 && now !== last) changes++;
        last = now;
      }
    }
    time[home > away ? "home" : home < away ? "away" : "tied"] += total - at;
    if (home !== g.home_points || away !== g.away_points) continue;
    const n = input.neutral.has(g.id);
    const date = g.start_date;
    const side = (team: number, opp: number, isHome: boolean): FlowRow => {
      const k = isHome ? 1 : -1;
      return {
        game: g.id, date, team, opp,
        site: n ? "neutral" : isHome ? "home" : "away",
        won: isHome ? home > away : away > home,
        pf: isHome ? home : away,
        pa: isHome ? away : home,
        led: isHome ? time.home : time.away,
        trailed: isHome ? time.away : time.home,
        tied: time.tied,
        total,
        maxLead: isHome ? hi : -lo,
        maxDeficit: isHome ? -lo : hi,
        half: k * half,
        five: k * five,
        changes,
        oppRank: input.rank(opp) ?? null,
        oppConf: input.conference(opp),
        expected: NaN,
      };
    };
    rows.push(side(g.home_team_id, g.away_team_id, true), side(g.away_team_id, g.home_team_id, false));
  }

  // Expected share led: a logistic curve on the rating gap and the floor,
  // fitted to every game (a share can't pass 100%, so a straight line won't do).
  const x = (r: FlowRow) => [1, (input.rating(r.team) ?? NaN) - (input.rating(r.opp) ?? NaN), r.site === "home" ? 1 : r.site === "away" ? -1 : 0];
  const fit = rows.filter((r) => x(r).every(Number.isFinite));
  if (fit.length >= 50) {
    const beta = [0, 0, 0];
    const sig = (v: number[]) => 1 / (1 + Math.exp(-(beta[0] * v[0] + beta[1] * v[1] + beta[2] * v[2])));
    for (let step = 0; step < 30; step++) {
      const A = [0, 1, 2].map(() => [0, 0, 0]);
      const g = [0, 0, 0];
      for (const r of fit) {
        const v = x(r);
        const p = sig(v);
        for (let i = 0; i < 3; i++) {
          g[i] += v[i] * (r.led / r.total - p);
          for (let j = 0; j < 3; j++) A[i][j] += v[i] * v[j] * p * (1 - p);
        }
      }
      for (let i = 0; i < 3; i++)
        for (let k = i + 1; k < 3; k++) {
          const f = A[k][i] / A[i][i];
          for (let j = i; j < 3; j++) A[k][j] -= f * A[i][j];
          g[k] -= f * g[i];
        }
      const d = [0, 0, 0];
      for (let i = 2; i >= 0; i--) d[i] = (g[i] - [0, 1, 2].filter((j) => j > i).reduce((t, j) => t + A[i][j] * d[j], 0)) / A[i][i];
      for (let i = 0; i < 3; i++) beta[i] += d[i];
    }
    for (const r of fit) r.expected = sig(x(r));
  }
  return rows;
}

/** The columns of flow.json, in order. The file is this header and one array per row. */
export const FLOW_COLUMNS = [
  "game", "date", "team", "opp", "site", "won", "pf", "pa", "led", "trailed", "tied",
  "maxLead", "maxDeficit", "half", "five", "changes", "oppRank", "oppConf", "expected",
] as const;

const SITE_CODE: Record<Site, string> = { home: "H", away: "A", neutral: "N" };

/** Rows as compact arrays: date as YYYY-MM-DD (Eastern), site as H/A/N, expected to three places. */
export function flowFile(season: number, rows: FlowRow[]) {
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return {
    season,
    generatedAt: new Date().toISOString(),
    columns: FLOW_COLUMNS,
    rows: rows
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date) || a.game - b.game || a.team - b.team)
      .map((r) => [
        r.game, day(r.date), r.team, r.opp, SITE_CODE[r.site], r.won ? 1 : 0, r.pf, r.pa, r.led, r.trailed, r.tied,
        r.maxLead, r.maxDeficit, r.half, r.five, r.changes, r.oppRank, r.oppConf,
        Number.isFinite(r.expected) ? Math.round(r.expected * 1000) / 1000 : null,
      ]),
  };
}

/** Neutral-floor games, from the results file `npm run results` caches (ESPN's flag). */
export function neutralFrom(results: { games: { date: string; neutral: boolean; home: number | null; away: number | null }[] } | null, games: FlowGame[]): Set<number> {
  const out = new Set<number>();
  if (!results) return out;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const key = (d: string, a: number, b: number) => `${d}|${Math.min(a, b)}|${Math.max(a, b)}`;
  const flagged = new Set(results.games.filter((g) => g.neutral && g.home != null && g.away != null).map((g) => key(day(g.date), g.home!, g.away!)));
  for (const g of games) if (g.start_date && flagged.has(key(day(g.start_date), g.home_team_id, g.away_team_id))) out.add(g.id);
  return out;
}

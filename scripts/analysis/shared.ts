/**
 * What every season-long analysis shares: the exported season files, the
 * season's shots and free throws (read once from Supabase and cached),
 * the running score, the output files and the headline format.
 *
 * Read-only. No CollegeBasketballData calls: everything comes from the
 * database or from data/<season>/ (written by `npm run export-data`).
 */

import { createClient } from "@supabase/supabase-js";
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { emptyTally, shrink, type Model, type Tally } from "../../lib/shot-quality";

// ── Options ────────────────────────────────────────────────────────

const args = process.argv.slice(3);
export const flag = (name: string) => args.includes(name);
export const option = (name: string) => {
  const eq = args.find((a) => a.startsWith(`${name}=`));
  if (eq) return eq.slice(name.length + 1);
  return args.includes(name) ? args[args.indexOf(name) + 1] : undefined;
};

export type Options = { season: number; highMajorOnly: boolean; refresh: boolean };

export function options(): Options {
  const hm = option("--highMajorOnly");
  return {
    season: Number(option("--season") ?? 2027),
    highMajorOnly: flag("--all") ? false : hm === undefined ? true : hm !== "false",
    refresh: flag("--refresh"),
  };
}

// ── Exported season files ──────────────────────────────────────────

export const HIGH_MAJOR = new Set(["ACC", "Big Ten", "SEC", "Big 12", "Big East"]);

export const read = <T>(season: number, file: string): T => {
  const path = join(process.cwd(), "data", String(season), file);
  if (!existsSync(path)) throw new Error(`${path} is missing: run EXPORT_SEASON=${season} npm run export-data first.`);
  return JSON.parse(readFileSync(path, "utf8")) as T;
};

export type Team = { id: number; school: string; conference: string | null };
export type BoxSeason = {
  player_id: number; team_id: number; games: number; starts: number; minutes: number; points: number;
  oreb: number; dreb: number; rebounds: number; assists: number; steals: number; blocks: number; turnovers: number; fouls: number;
  fgm: number; fga: number; two_m: number; two_a: number; three_m: number; three_a: number; ftm: number; fta: number;
};
export type RatingRow = {
  rk: number; team_id: number; school: string; wins: number; losses: number; games: number; conference: string;
  off_eff: number; def_eff: number; three_pct: number; oreb_pct: number; to_margin: number; sos: number; wab: number;
  ranks: Record<string, number>;
};
type Vals = Record<string, [number, number] | undefined>;
export type Tend = {
  players: Record<string, { fga: number; fgm: number; minutes: number; games: number; v: Vals }>;
  teams: Record<string, { games: number; v: Vals }>;
};
export type Quality = {
  minAttempts: number;
  league: { quality: number; making: number };
  model: { beta: number[]; logLoss: number };
  teams: { team_id: number; offense: { shots: number; quality: number; making: number; total: number; rank: number }; defense: { shots: number; quality: number; making: number; total: number; rank: number }; net: number; rank: number }[];
  players: { player_id: number; name: string; team_id: number; shots: number; quality: number; making: number; total: number; rating: number; perGame: number; unassisted: number | null; added: number; rank: number | null }[];
  /** game, offense, defense, n, pts, xpts, xsq, luck */
  games: [number, number, number, number, number, number, number, number][];
};

/** One season's box lines, one row per player (a mid-season transfer's teams added up; the team is where he played most). */
export function boxByPlayer(season: number): Map<number, BoxSeason> {
  const out = new Map<number, BoxSeason>();
  const most = new Map<number, number>();
  for (const b of read<BoxSeason[]>(season, "box.json")) {
    const have = out.get(b.player_id);
    if (!have) {
      out.set(b.player_id, { ...b });
      most.set(b.player_id, b.minutes ?? 0);
      continue;
    }
    for (const k of Object.keys(b) as (keyof BoxSeason)[]) {
      if (k === "player_id" || k === "team_id") continue;
      have[k] = (have[k] ?? 0) + (b[k] ?? 0);
    }
    if ((b.minutes ?? 0) > most.get(b.player_id)!) {
      have.team_id = b.team_id;
      most.set(b.player_id, b.minutes ?? 0);
    }
  }
  return out;
}

export type Context = {
  season: number;
  teams: Map<number, Team>;
  d1: Set<number>;
  highMajor: Set<number>;
  ratings: Map<number, RatingRow>;
  /** AP rank by team id, from scripts/tweet/ap-poll.json (typed in by hand; may be a partial list). */
  ap: Map<number, number>;
  apReleased: string | null;
  names: Map<number, string>;
  box: Map<number, BoxSeason>;
  school: (teamId: number | null | undefined) => string;
  /** High-major, in our top 25, or in the AP list. */
  notable: (teamId: number) => boolean;
  /** "9-1, No. 2 in our ratings, AP No. 6" */
  teamTag: (teamId: number) => string;
  /** "18.4 points a game, 41% from three" */
  playerTag: (playerId: number) => string;
};

export function context(season: number): Context {
  const teamRows = read<Team[]>(season, "teams.json");
  const teams = new Map(teamRows.map((t) => [t.id, t]));
  const d1 = new Set(teamRows.map((t) => t.id));
  const highMajor = new Set(teamRows.filter((t) => HIGH_MAJOR.has(t.conference ?? "")).map((t) => t.id));
  let ratings = new Map<number, RatingRow>();
  try {
    ratings = new Map(read<{ formula: { rows: RatingRow[] } }>(season, "ratings.json").formula.rows.map((r) => [r.team_id, r]));
  } catch {
    // Past seasons have no ratings file.
  }
  const ap = new Map<number, number>();
  let apReleased: string | null = null;
  const pollFile = join(process.cwd(), "scripts", "tweet", "ap-poll.json");
  if (season === 2027 && existsSync(pollFile)) {
    const poll = JSON.parse(readFileSync(pollFile, "utf8")) as { released: string; top: string[] };
    apReleased = poll.released;
    poll.top.forEach((name, i) => {
      const t = teamRows.find((x) => x.school === name);
      if (t) ap.set(t.id, i + 1);
    });
  }
  const names = new Map<number, string>();
  for (const p of read<{ player_id: number; name: string }[]>(season, "rosters.json")) names.set(p.player_id, p.name);
  for (const p of read<{ id: number; name: string }[]>(season, "players.json")) names.set(p.id, p.name);
  const box = boxByPlayer(season);
  const school = (id: number | null | undefined) => (id != null ? teams.get(id)?.school : undefined) ?? "a non-D1 team";
  return {
    season, teams, d1, highMajor, ratings, ap, apReleased, names, box, school,
    notable: (id) => highMajor.has(id) || (ratings.get(id)?.rk ?? 999) <= 25 || ap.has(id),
    teamTag: (id) => {
      const r = ratings.get(id);
      const bits = [];
      if (r) bits.push(`${r.wins}-${r.losses}`, `No. ${r.rk} in our ratings`);
      if (ap.has(id)) bits.push(`AP No. ${ap.get(id)}`);
      return bits.join(", ");
    },
    playerTag: (id) => {
      const b = box.get(id);
      if (!b || !b.games) return "";
      const bits = [`${(b.points / b.games).toFixed(1)} points a game`];
      if (b.three_a >= 10) bits.push(`${b.three_m}/${b.three_a} from three (${pct(b.three_m / b.three_a)})`);
      return bits.join(", ");
    },
  };
}

export const loadModel = (season: number): Model => {
  const m = read<Quality>(season, "quality.json").model;
  return { beta: m.beta, shots: 0, iterations: 0, logLoss: m.logLoss };
};

// ── Shots and free throws ──────────────────────────────────────────

export type Shot = {
  id: number; play_id: number | null; game_id: number; team_id: number; opponent_id: number; is_home: boolean;
  player_id: number | null; period: number; seconds_remaining: number; play_type: string | null; made: boolean;
  score_value: number; assisted: boolean; assisted_by_id: number | null; x: number | null; y: number | null; zone: string | null;
};
export type FreeThrow = {
  source_play_id: string; play_id: number | null; game_id: number; team_id: number; opponent_id: number; is_home: boolean;
  player_id: number | null; period: number; seconds_remaining: number; made: boolean; shot_no: number; of_n: number; trip_id: string; trip_kind: string;
};
export type Game = { id: number; start_date: string; home_team_id: number; away_team_id: number; home_points: number | null; away_points: number | null; status: string };
export type Events = { fetchedAt: string; shots: Shot[]; fts: FreeThrow[]; games: Game[] };

const CACHE_HOURS = 6;

/** The season's field goals, free throws and games. Cached under scripts/.cache for six hours; --refresh reads again. */
export async function events(season: number, refresh = false): Promise<Events> {
  const dir = join(process.cwd(), "scripts", ".cache", "analysis");
  const file = join(dir, `events-${season}.json`);
  if (!refresh && existsSync(file) && Date.now() - statSync(file).mtimeMs < CACHE_HOURS * 3600e3) {
    return JSON.parse(readFileSync(file, "utf8")) as Events;
  }
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are needed (.env.local).");
  const db = createClient(url, key, { auth: { persistSession: false } });

  // Keyset pages: a plain offset gets slower with every page on a table this size.
  async function pages<T>(table: string, columns: string, key: keyof T & string): Promise<T[]> {
    const rows: T[] = [];
    let last: unknown = null;
    for (;;) {
      let q = db.from(table).select(columns).eq("season", season).order(key).limit(1000);
      if (last !== null) q = q.gt(key, last as never);
      let data: T[] | null = null;
      for (let attempt = 0; ; attempt++) {
        const res = await q;
        if (!res.error) {
          data = res.data as unknown as T[];
          break;
        }
        if (attempt >= 3) throw new Error(`${table}: ${res.error.message}`);
        await new Promise((r) => setTimeout(r, 5000 * (attempt + 1)));
      }
      if (!data || !data.length) break;
      rows.push(...data);
      last = data[data.length - 1][key];
      if (rows.length % 20000 < 1000) process.stderr.write(`  ${table}: ${rows.length}\r`);
      if (data.length < 1000) break;
    }
    process.stderr.write(`  ${table}: ${rows.length} rows\n`);
    return rows;
  }

  const allShots = await pages<Shot>(
    "shot_events",
    "id,play_id,game_id,team_id,opponent_id,is_home,player_id,period,seconds_remaining,play_type,made,score_value,assisted,assisted_by_id,x,y,zone",
    "id",
  );
  // Field goals only: located, or untracked (no coordinates). Some seasons' rows include free throws.
  const shots = allShots.filter((s) => s.score_value !== 1 && s.play_type !== "MadeFreeThrow" && (s.zone !== null || s.x === null));
  const fts = await pages<FreeThrow>(
    "free_throw_events",
    "source_play_id,play_id,game_id,team_id,opponent_id,is_home,player_id,period,seconds_remaining,made,shot_no,of_n,trip_id,trip_kind",
    "source_play_id",
  );
  const games = await pages<Game>("games", "id,start_date,home_team_id,away_team_id,home_points,away_points,status", "id");
  const out: Events = { fetchedAt: new Date().toISOString(), shots, fts, games };
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(out));
  return out;
}

/** A shot or a free throw in game order, with the score before it. */
export type Play = {
  kind: "fg" | "ft";
  game_id: number; team_id: number; opponent_id: number; is_home: boolean; player_id: number | null;
  period: number; seconds: number; made: boolean; value: number;
  /** The shooting team's score minus the other team's, before this play. */
  margin: number;
  shot?: Shot;
  ft?: FreeThrow;
};

export type Timeline = {
  plays: Play[];
  byGame: Map<number, Play[]>;
  /** Games whose shots and free throws add up to the final score on both sides. */
  reconciled: Set<number>;
  /** Final games with any plays at all. */
  finals: number;
};

/**
 * Every game replayed in order. All points come from field goals and
 * free throws, so the score before any play is the made ones before it.
 * A game whose plays don't add up to its final score is left out of
 * `reconciled`: its score at any moment can't be trusted.
 */
export function timeline(ev: Events): Timeline {
  const games = new Map(ev.games.map((g) => [g.id, g]));
  const byGame = new Map<number, Play[]>();
  const push = (p: Play) => {
    const list = byGame.get(p.game_id);
    if (list) list.push(p);
    else byGame.set(p.game_id, [p]);
  };
  for (const s of ev.shots)
    push({ kind: "fg", game_id: s.game_id, team_id: s.team_id, opponent_id: s.opponent_id, is_home: s.is_home, player_id: s.player_id, period: s.period, seconds: s.seconds_remaining, made: s.made, value: s.score_value === 3 ? 3 : 2, margin: 0, shot: s });
  for (const f of ev.fts)
    push({ kind: "ft", game_id: f.game_id, team_id: f.team_id, opponent_id: f.opponent_id, is_home: f.is_home, player_id: f.player_id, period: f.period, seconds: f.seconds_remaining, made: f.made, value: 1, margin: 0, ft: f });
  const reconciled = new Set<number>();
  let finals = 0;
  const order = (p: Play) => p.shot?.play_id ?? p.ft?.play_id ?? 0;
  for (const [id, list] of byGame) {
    list.sort((a, b) => a.period - b.period || b.seconds - a.seconds || order(a) - order(b));
    let home = 0;
    let away = 0;
    for (const p of list) {
      p.margin = p.is_home ? home - away : away - home;
      if (p.made) {
        if (p.is_home) home += p.value;
        else away += p.value;
      }
    }
    const g = games.get(id);
    if (g && g.status === "final" && g.home_points != null && g.away_points != null) {
      finals++;
      if (g.home_points === home && g.away_points === away) reconciled.add(id);
    }
  }
  return { plays: [...byGame.values()].flat(), byGame, reconciled, finals };
}

// ── Arithmetic ─────────────────────────────────────────────────────

export const pct = (v: number, digits = 0) => `${(100 * v).toFixed(digits)}%`;
export const round = (v: number, digits = 3) => Number(v.toFixed(digits));
export const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
export const sd = (xs: number[]) => {
  const m = mean(xs);
  return xs.length > 1 ? Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)) : 0;
};

export type Count = { n: number; sum: number; sumsq: number };
export const emptyCount = (): Count => ({ n: 0, sum: 0, sumsq: 0 });
export const add = (c: Count, x: number) => {
  c.n++;
  c.sum += x;
  c.sumsq += x * x;
};

/**
 * A percentage for every key, pulled toward the Division I average the
 * way the shot-quality ratings are (lib/shot-quality.ts shrink(): the
 * spread of true levels is what's left of the observed spread once the
 * sampling noise is taken out). Keys with 100 or more attempts keep
 * their raw figure.
 */
export function shrunk<K>(counts: Map<K, Count>): Map<K, number> {
  let n = 0;
  let sum = 0;
  let sumsq = 0;
  const tallies = new Map<K, Tally>();
  for (const [k, c] of counts) {
    if (!c.n) continue;
    n += c.n;
    sum += c.sum;
    sumsq += c.sumsq;
    tallies.set(k, { ...emptyTally(), n: c.n, pts: c.sum });
  }
  const m = n ? sum / n : 0;
  const perAttempt = n ? Math.max(0, sumsq / n - m * m) : 0;
  const { value } = shrink(tallies, (t) => t.pts / t.n, (t) => perAttempt / t.n);
  const out = new Map<K, number>();
  for (const [k, c] of counts) if (c.n) out.set(k, c.n >= 100 ? c.sum / c.n : value.get(k)!);
  return out;
}

/** How far a value sits from the rest, in standard deviations. */
export function extremity(value: number, all: number[]): number {
  const s = sd(all);
  return s > 0 ? Math.abs(value - mean(all)) / s : 0;
}

/** "D-I average 0.98, best 1.61 (Duke), worst 0.42 (Iona)" */
export function scaleLine<T>(rows: T[], value: (r: T) => number, name: (r: T) => string, show: (v: number) => string, higherIsBetter = true): string {
  if (!rows.length) return "";
  const sorted = [...rows].sort((a, b) => value(b) - value(a));
  const [top, bottom] = [sorted[0], sorted[sorted.length - 1]];
  const [best, worst] = higherIsBetter ? [top, bottom] : [bottom, top];
  return `D-I average ${show(mean(rows.map(value)))}, best ${show(value(best))} (${name(best)}), worst ${show(value(worst))} (${name(worst)}), among ${rows.length} that qualify`;
}

// ── Output ─────────────────────────────────────────────────────────

export const OUT = join(process.cwd(), "analysis-out");

type Row = Record<string, string | number | boolean | null | undefined>;

export function writeCsv(name: string, rows: Row[]): string {
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `${name}.csv`);
  if (!rows.length) {
    writeFileSync(file, "");
    return file;
  }
  const cols = Object.keys(rows[0]);
  const cell = (v: Row[string]) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  writeFileSync(file, [cols.join(","), ...rows.map((r) => cols.map((c) => cell(r[c])).join(","))].join("\n") + "\n");
  return file;
}

/** A plain table to the console. */
export function table(title: string, rows: Row[], cols: string[]) {
  console.log(`\n${title}`);
  if (!rows.length) return console.log("  (none qualify)");
  const text = rows.map((r) => cols.map((c) => (r[c] == null ? "" : String(r[c]))));
  const width = cols.map((c, i) => Math.max(c.length, ...text.map((t) => t[i].length)));
  const line = (cells: string[]) => "  " + cells.map((c, i) => (i === 0 ? c.padEnd(width[i]) : c.padStart(width[i]))).join("  ");
  console.log(line(cols));
  for (const t of text) console.log(line(t));
}

/** Top and bottom 15 of a leaderboard. `rows` come sorted best first. */
export function boards(title: string, rows: Row[], cols: string[], n = 15) {
  table(`${title}: top ${Math.min(n, rows.length)}`, rows.slice(0, n), cols);
  if (rows.length > n) table(`${title}: bottom ${Math.min(n, rows.length - n)}`, rows.slice(-Math.min(n, rows.length - n)).reverse(), cols);
}

export type Headline = {
  text: string;
  /** Standard deviations from the Division I mean; sorts the list. */
  extreme: number;
  /** A stat any fan already knows that says the same thing. */
  fan: string;
  /** D-I average, best and worst. */
  scale: string;
  /** What the number rests on, e.g. "31 shots, 44 chances". */
  sample: string;
  /** Under 40 possessions or 25 shots. */
  small: boolean;
  /** A query (or command) to check it by hand. */
  verify: string;
};

export function headlines(name: string, list: Headline[], notes: string[] = []) {
  const top = [...list].sort((a, b) => b.extreme - a.extreme).slice(0, 8);
  const lines: string[] = [`# ${name}: headline candidates`, "", `Generated ${new Date().toISOString()}.`, "", ...notes.map((n) => `- ${n}`), ""];
  console.log(`\nHeadline candidates (${top.length}), most extreme first`);
  if (!top.length) console.log("  (none)");
  top.forEach((h, i) => {
    const flagged = h.small ? "  ⚠ SMALL SAMPLE, DO NOT POST" : "";
    console.log(`\n${i + 1}. ${h.text}${flagged}`);
    console.log(`   ${h.extreme.toFixed(1)} sd from the D-I mean · sample: ${h.sample}`);
    console.log(`   Fan stat: ${h.fan || "(none)"}`);
    console.log(`   Scale: ${h.scale}`);
    lines.push(`## ${i + 1}. ${h.text}${flagged}`, "", `- ${h.extreme.toFixed(1)} sd from the D-I mean. Sample: ${h.sample}`, `- Fan stat: ${h.fan || "(none)"}`, `- Scale: ${h.scale}`, "", "Check it:", "", "```sql", h.verify.trim(), "```", "");
  });
  mkdirSync(OUT, { recursive: true });
  const file = join(OUT, `${name}-headlines.md`);
  writeFileSync(file, lines.join("\n"));
  console.log(`\nVerification queries: ${file}`);
}

// ── Helpers several analyses share ─────────────────────────────────

/** The columns every team row starts with. */
export const teamCols = (ctx: Context, id: number) => {
  const r = ctx.ratings.get(id);
  return {
    team: ctx.school(id),
    team_id: id,
    conference: ctx.teams.get(id)?.conference ?? "",
    high_major: ctx.highMajor.has(id),
    our_rank: r?.rk ?? null,
    ap_rank: ctx.ap.get(id) ?? null,
    record: r ? `${r.wins}-${r.losses}` : "",
  };
};

/** Final games between two Division I teams whose plays add up to the final score. */
export function countedGames(ctx: Context, ev: Events, tl: Timeline): Map<number, Game> {
  const out = new Map<number, Game>();
  for (const g of ev.games)
    if (tl.reconciled.has(g.id) && ctx.d1.has(g.home_team_id) && ctx.d1.has(g.away_team_id)) out.set(g.id, g);
  return out;
}

/** Games on a neutral floor, from the results file `npm run results` caches (ESPN's flag). Empty if that file is missing. */
export function neutralGames(season: number, games: Game[]): Set<number> {
  const file = join(process.cwd(), "scripts", ".cache", `results-${season}.json`);
  const out = new Set<number>();
  if (!existsSync(file)) return out;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const key = (d: string, a: number, b: number) => `${d}|${Math.min(a, b)}|${Math.max(a, b)}`;
  const flagged = new Set(
    (JSON.parse(readFileSync(file, "utf8")) as { games: { date: string; neutral: boolean; home: number | null; away: number | null }[] }).games
      .filter((g) => g.neutral && g.home != null && g.away != null)
      .map((g) => key(day(g.date), g.home!, g.away!)),
  );
  for (const g of games) if (g.start_date && flagged.has(key(day(g.start_date), g.home_team_id, g.away_team_id))) out.add(g.id);
  return out;
}

export const ordinal = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`);

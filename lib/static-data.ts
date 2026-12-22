/**
 * Reads the JSON the export script wrote. This is the only module that
 * knows where that data lives, so if the layout changes, it changes here
 * and nowhere else.
 *
 * Every function is synchronous and reads from disk. These run at BUILD
 * time only — never in a browser, never in a request. If you find
 * yourself importing this into a "use client" file, something has gone
 * wrong with the architecture.
 *
 * Results are memoised per process. A build generating 5,000 pages would
 * otherwise re-read and re-parse players.json five thousand times.
 */

import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import type { Zone } from "./court";
import type { EfficiencyFile, GameSideLine } from "./efficiency";
import type { PlayerQuality, QualityFile, TeamQuality } from "./shot-quality-build";
import { SEASONS, type Season } from "./seasons";
import type { TendencyFile } from "./tendencies";

export { FINISHED_SEASON, LIVE_SEASON, SEASONS, seasonLabel, type Season } from "./seasons";

const ROOT = join(process.cwd(), "data");

const cache = new Map<string, unknown>();

function read<T>(season: Season, file: string, fallback: T): T {
  const key = `${season}/${file}`;
  if (cache.has(key)) return cache.get(key) as T;

  const path = join(ROOT, String(season), file);
  if (!existsSync(path)) {
    // A missing file is normal for the live season early on — ratings
    // don't exist until enough games are played. Returning the fallback
    // lets the page render an honest empty state instead of failing the
    // whole build.
    cache.set(key, fallback);
    return fallback;
  }

  const value = JSON.parse(readFileSync(path, "utf8")) as T;
  cache.set(key, value);
  return value;
}

/** A lookup built once per process from one of the bulk files. */
function indexed<T>(key: string, build: () => T): T {
  if (!cache.has(key)) cache.set(key, build());
  return cache.get(key) as T;
}

function groupBy<T>(rows: T[], id: (row: T) => number) {
  const out = new Map<number, T[]>();
  for (const r of rows) {
    const list = out.get(id(r));
    if (list) list.push(r);
    else out.set(id(r), [r]);
  }
  return out;
}

// ── Types ──────────────────────────────────────────────────────────

export type Team = {
  id: number;
  school: string;
  mascot: string | null;
  conference: string | null;
  primary_color: string | null;
  alt_color?: string | null;
  color_override: string | null;
  logo_url: string | null;
};

export type PickerPlayer = {
  id: number;
  name: string;
  team: string;
  teamId: number;
  att: number;
};

/** One row of a zone-stats view, as the chart draws it. */
export type ZoneStat = {
  zone: Zone;
  attempts: number;
  makes: number;
  raw_fg_pct: number;
  fg_pct: number;
  league_fg_pct: number;
  fg_pct_vs_league: number;
  color_bucket: string;
  attempt_share?: number;
};

/** Every field goal in a season, located or not. */
export type Totals = {
  attempts: number;
  makes: number;
  three_attempts: number;
  three_makes: number;
  untracked_attempts: number;
  jumper_attempts: number;
  jumper_makes: number;
};

export type PlayerTotals = Totals & { player_id: number; player_name: string; team_id: number };
type TeamTotals = Totals & { team_id: number };

export type LeagueTotals = Pick<Totals, "attempts" | "makes" | "three_attempts" | "three_makes">;

type TotalsFile = {
  league: LeagueTotals | null;
  players: PlayerTotals[];
  teams: TeamTotals[];
  defense: TeamTotals[];
};

/** One row of player_box_seasons: a player's box-score season for one team. */
export type BoxSeason = {
  player_id: number;
  team_id: number;
  games: number | null;
  starts: number | null;
  minutes: number | null;
  points: number | null;
  rebounds: number | null;
  oreb: number | null;
  dreb: number | null;
  assists: number | null;
  steals: number | null;
  blocks: number | null;
  turnovers: number | null;
  fouls: number | null;
  fgm: number | null;
  fga: number | null;
  two_m: number | null;
  two_a: number | null;
  three_m: number | null;
  three_a: number | null;
  ftm: number | null;
  fta: number | null;
};

/** One row of player_seasons, with the player's name. */
export type RosterRow = {
  player_id: number;
  team_id: number;
  name: string;
  jersey: string | null;
  position: string | null;
};

/** A hand pick from top25_overrides. */
export type Override = { school: string; rank: number; note: string | null; created_at?: string };

/**
 * ratings.json: the newest snapshot `npm run rank` published to
 * formula_snapshots (the blended Top 25), plus the active hand picks.
 * `formula` is typed where it's used, in lib/rankings.ts.
 */
export type RatingsFile = { formula: unknown; overrides: Override[] };

export type Meta = {
  season: number;
  generatedAt: string;
  counts: {
    shots: number;
    free_throws: number;
    games: number;
    players: number;
    teams: number;
  } | null;
  teams: number;
  players: number;
  /** Counted from the shots the export read, so it moves with every shot charted. */
  charted?: { shots: number; games: number; players: number };
};

// ── Readers ────────────────────────────────────────────────────────

export const getTeams = (s: Season) => read<Team[]>(s, "teams.json", []);
export const getPlayers = (s: Season) => read<PickerPlayer[]>(s, "players.json", []);
export const getRatings = (s: Season) => read<RatingsFile | null>(s, "ratings.json", null);
export const getMeta = (s: Season) => read<Meta | null>(s, "meta.json", null);

/**
 * Every shot charted, both seasons together, for the homepage. Shots and
 * games add up; a player in both seasons counts once. A season exported
 * before `charted` existed falls back to the database's own summary.
 */
export function getCharted(): { shots: number; games: number; players: number } | null {
  let shots = 0;
  let games = 0;
  let loose = 0;
  const players = new Set<number>();
  let any = false;
  for (const s of SEASONS) {
    const meta = getMeta(s);
    const c = meta?.charted ?? meta?.counts;
    if (!c) continue;
    any = true;
    shots += c.shots;
    games += c.games;
    const ids = read<number[]>(s, "charted-players.json", []);
    if (ids.length) for (const id of ids) players.add(id);
    else loose += c.players;
  }
  return any ? { shots, games, players: players.size + loose } : null;
}

/** One game on a team's schedule, as the export wrote it. */
export type TeamGame = {
  id: number;
  date: string | null;
  opponent: string;
  /** Null when the opponent has no page (outside Division I). */
  opponentId: number | null;
  home: boolean | null;
  /** "W 78-70", or null without a final score. */
  result: string | null;
  /** Field goals made, attempted, threes made, attempted, expected points. */
  taken: [number, number, number, number, number];
  allowed: [number, number, number, number, number];
  /** From the box score: free throws made, attempted, points, possessions. Null without one. */
  box?: GameSideLine | null;
  oppBox?: GameSideLine | null;
};

/** A team's games, newest first. Empty for a season exported before they were kept. */
export const getTeamGames = (s: Season, id: number) =>
  read<Record<number, TeamGame[]>>(s, "games.json", {})[id] ?? [];

/**
 * A player's games: game id, the team he played it for, field goals
 * made, attempted, threes made, attempted, expected points, then free
 * throws made, attempted and points from the box score (-1 without one).
 */
export const getPlayerGames = (s: Season, id: number) =>
  read<Record<number, number[][]>>(s, "player-games.json", {})[id] ?? [];

/** Free throws, possessions and how they end; null for a season exported before they existed. */
export const getEfficiency = (s: Season) => read<EfficiencyFile | null>(s, "eff.json", null);

/** How each player and team plays, against Division I; null for a season exported before they existed. */
export const getTendencies = (s: Season) => read<TendencyFile | null>(s, "tend.json", null);

/** Shot-quality ratings; null for a season exported before they existed. */
export const getQuality = (s: Season) => read<QualityFile | null>(s, "quality.json", null);

export function getTeamQuality(s: Season, id: number): TeamQuality | undefined {
  return indexed(`${s}/quality:team`, () => new Map((getQuality(s)?.teams ?? []).map((t) => [t.team_id, t]))).get(
    id,
  );
}

export function getPlayerQuality(s: Season, id: number): PlayerQuality | undefined {
  return indexed(
    `${s}/quality:player`,
    () => new Map((getQuality(s)?.players ?? []).map((p) => [p.player_id, p])),
  ).get(id);
}

export const getPlayerZones = (s: Season, id: number) =>
  read<ZoneStat[]>(s, `zones/player-${id}.json`, []);

export const getTeamZones = (s: Season, id: number) =>
  read<{ offense: ZoneStat[]; defense: ZoneStat[] }>(
    s,
    `zones/team-${id}.json`,
    { offense: [], defense: [] }
  );

const totalsFile = (s: Season) =>
  read<TotalsFile>(s, "totals.json", { league: null, players: [], teams: [], defense: [] });

/** Division I as a whole, for the averages beside each figure. */
export const getLeagueTotals = (s: Season) => totalsFile(s).league;

/** Division I two-point jumpers that season, summed over every team's offense. */
export function getLeagueJumpers(s: Season): { jumper_attempts: number; jumper_makes: number } {
  return indexed(`${s}/totals:league-jumpers`, () => {
    const sum = { jumper_attempts: 0, jumper_makes: 0 };
    for (const t of totalsFile(s).teams) {
      sum.jumper_attempts += t.jumper_attempts ?? 0;
      sum.jumper_makes += t.jumper_makes ?? 0;
    }
    return sum;
  });
}

/** A player's season totals, one row per team he played for. */
export function getPlayerTotals(s: Season, id: number): PlayerTotals[] {
  return (
    indexed(`${s}/totals:player`, () => groupBy(totalsFile(s).players, (r) => r.player_id)).get(id) ?? []
  );
}

/** Everyone who took a shot for a team that season. */
export function getTeamShooters(s: Season, teamId: number): PlayerTotals[] {
  return (
    indexed(`${s}/totals:team-players`, () => groupBy(totalsFile(s).players, (r) => r.team_id)).get(teamId) ?? []
  );
}

export function getTeamTotals(s: Season, id: number, side: "offense" | "defense"): Totals | null {
  const rows = side === "defense" ? totalsFile(s).defense : totalsFile(s).teams;
  return indexed(`${s}/totals:${side}`, () => new Map(rows.map((r) => [r.team_id, r]))).get(id) ?? null;
}

const boxFile = (s: Season) => read<BoxSeason[]>(s, "box.json", []);

/** Every box-score season row, for the Division I percentiles. */
export const getAllBox = (s: Season) => boxFile(s);

export function getPlayerBox(s: Season, id: number): BoxSeason[] {
  return indexed(`${s}/box:player`, () => groupBy(boxFile(s), (r) => r.player_id)).get(id) ?? [];
}

export function getTeamBox(s: Season, teamId: number): BoxSeason[] {
  return indexed(`${s}/box:team`, () => groupBy(boxFile(s), (r) => r.team_id)).get(teamId) ?? [];
}

/** A team's listed roster. Empty for a season without roster rows. */
export function getRoster(s: Season, teamId: number): RosterRow[] {
  return (
    indexed(`${s}/rosters`, () => groupBy(read<RosterRow[]>(s, "rosters.json", []), (r) => r.team_id)).get(
      teamId,
    ) ?? []
  );
}

// ── Lookups ────────────────────────────────────────────────────────

export function getPlayer(s: Season, id: number): PickerPlayer | undefined {
  return indexed(`${s}/players:id`, () => {
    // A mid-season transfer is listed once per team; keep the bigger one.
    const out = new Map<number, PickerPlayer>();
    for (const p of getPlayers(s)) {
      if ((out.get(p.id)?.att ?? -1) < p.att) out.set(p.id, p);
    }
    return out;
  }).get(id);
}

export function getTeam(s: Season, id: number): Team | undefined {
  return indexed(`${s}/teams:id`, () => new Map(getTeams(s).map((t) => [t.id, t]))).get(id);
}

/** Every player with a page: anyone in either season's picker list. */
export function playerIds(): Set<number> {
  return indexed("player-ids", () => {
    const ids = new Set<number>();
    for (const s of SEASONS) for (const p of getPlayers(s)) ids.add(p.id);
    return ids;
  });
}

/** Every team with a page: Division I in either season. */
export function teamIds(): Set<number> {
  return indexed("team-ids", () => {
    const ids = new Set<number>();
    for (const s of SEASONS) for (const t of getTeams(s)) ids.add(t.id);
    return ids;
  });
}

/**
 * Which seasons a player actually has data for. Drives the season
 * switcher on a player page: a freshman has no 2025-26 chart, and
 * offering him one that renders empty is worse than not offering it.
 */
export function seasonsFor(playerId: number): Season[] {
  return SEASONS.filter((s) => getPlayerZones(s, playerId).length > 0);
}

/** The accent colour for a team, honouring a manual dark-theme override. */
export function accentFor(team: Team | undefined): string {
  return team?.color_override ?? team?.primary_color ?? "#6B5D4F";
}

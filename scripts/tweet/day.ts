/**
 * One day of Division I shooting, shared by the two daily posts (the
 * hottest and coldest players, the hottest and coldest teams): the day's
 * shots, the shooting lines built from them, and the two-column list
 * image both posts lead with.
 *
 * Built from the play-by-play shots (shot_events), which the hourly job
 * keeps current; the box scores only load once a day. The two agree on
 * all but a line or two a night.
 *
 * Ranked by effective field goal percentage, (FGM + 0.5 x 3PM) / FGA, so
 * 6-for-10 on threes outranks 6-for-10 on layups. Free throws aren't in
 * it. Ties go to whoever took more shots.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { BG, FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark, pct } from "./render";

export const HOT = "#F29830";
export const COLD = "#6CB4EE";
/** How many make each list. */
export const LIST = 5;

export type DayShot = {
  gameId: number;
  playerId: number | null;
  name: string;
  teamId: number;
  opponentId: number | null;
  made: boolean;
  three: boolean;
  /** Court position in feet, or null when the shot wasn't plotted. */
  x: number | null;
  y: number | null;
};

export type Team = { school: string; short: string; color: string | null; isD1: boolean };

export type Day = {
  day: string;
  gameIds: number[];
  shots: DayShot[];
  teams: Map<number, Team>;
  /** Division I FG% by zone this season, for the charts' colors. */
  d1: Map<string, number>;
};

/** A player's or a team's shooting in one game. */
export type Line = {
  /** Player id or team id. */
  id: number;
  name: string;
  gameId: number;
  teamId: number;
  opponentId: number | null;
  fgm: number;
  fga: number;
  threeM: number;
  threeA: number;
  efg: number;
};

export async function loadDay(db: SupabaseClient, season: number, day: string): Promise<Day> {
  const [gameIds, teams, d1] = await Promise.all([gamesOn(db, season, day), loadTeams(db), d1Zones(db, season)]);
  return { day, gameIds, teams, d1, shots: gameIds.length ? await dayShots(db, gameIds) : [] };
}

/** Several days at once, `from` to `to` inclusive (Eastern days), for the weekly post. */
export async function loadRange(db: SupabaseClient, season: number, from: string, to: string): Promise<Day> {
  const [teams, d1] = await Promise.all([loadTeams(db), d1Zones(db, season)]);
  const gameIds: number[] = [];
  for (let d = from; d <= to; d = nextDay(d)) gameIds.push(...(await gamesOn(db, season, d)));
  const shots: DayShot[] = [];
  // In batches: a week is several hundred games, too many ids for one request.
  for (let i = 0; i < gameIds.length; i += 100) shots.push(...(await dayShots(db, gameIds.slice(i, i + 100))));
  return { day: to, gameIds, teams, d1, shots };
}

function nextDay(day: string) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

/** Both teams Division I: a big night against a lower division isn't the same feat. */
export function d1Game(day: Day, l: { teamId: number; opponentId: number | null }) {
  return !!day.teams.get(l.teamId)?.isD1 && l.opponentId != null && !!day.teams.get(l.opponentId)?.isD1;
}

/** Shooting lines, one per player-game or team-game; with `perGame` off, one per player or team over the whole period (Division I games only). */
export function lines(day: Day, by: "player" | "team", perGame = true): Line[] {
  const out = new Map<string, Line>();
  for (const s of day.shots) {
    const id = by === "player" ? s.playerId : s.teamId;
    if (id == null) continue;
    // Over several days a line is everything he shot, whatever the game.
    if (!perGame && !d1Game(day, s)) continue;
    const key = perGame ? `${id}:${s.gameId}` : String(id);
    const l =
      out.get(key) ??
      ({
        id,
        name: by === "player" ? s.name : (day.teams.get(s.teamId)?.school ?? ""),
        gameId: s.gameId,
        teamId: s.teamId,
        opponentId: s.opponentId,
        fgm: 0,
        fga: 0,
        threeM: 0,
        threeA: 0,
        efg: 0,
      } satisfies Line);
    l.fga += 1;
    if (s.made) l.fgm += 1;
    if (s.three) l.threeA += 1;
    if (s.three && s.made) l.threeM += 1;
    out.set(key, l);
  }
  for (const l of out.values()) l.efg = (l.fgm + 0.5 * l.threeM) / l.fga;
  return [...out.values()].filter((l) => l.name);
}

export function hottest(all: Line[]) {
  return [...all].sort((a, b) => b.efg - a.efg || b.fga - a.fga || b.threeM - a.threeM).slice(0, LIST);
}

export function coldest(all: Line[]) {
  return [...all].sort((a, b) => a.efg - b.efg || b.fga - a.fga).slice(0, LIST);
}

/** "10-12 FG, 8-9 from three" */
export function lineText(l: Line) {
  return `${l.fgm}-${l.fga} FG` + (l.threeA ? `, ${l.threeM}-${l.threeA} from three` : "");
}

/** The shots behind one line, for its chart. */
export function shotsOf(day: Day, l: Line, by: "player" | "team", perGame = true) {
  return day.shots.filter(
    (s) => (by === "player" ? s.playerId : s.teamId) === l.id && (perGame ? s.gameId === l.gameId : d1Game(day, s)),
  );
}

// ── Data ───────────────────────────────────────────────────────────────

/** The season's games with shots that tipped off on `day`, Eastern time. */
async function gamesWithShots(db: SupabaseClient, season: number, day: string) {
  // A wide UTC window around the Eastern day, then the exact test.
  const from = new Date(Date.parse(`${day}T00:00:00Z`)).toISOString();
  const to = new Date(Date.parse(`${day}T00:00:00Z`) + 36 * 3_600_000).toISOString();
  const { data, error } = await db
    .from("games")
    .select("id,start_date,home_team_id,away_team_id")
    .eq("season", season)
    .eq("shots_ingested", true)
    .gte("start_date", from)
    .lt("start_date", to);
  if (error) throw new Error(error.message);
  return (data ?? []).filter((g) => easternDay(new Date(g.start_date)) === day);
}

async function gamesOn(db: SupabaseClient, season: number, day: string) {
  return (await gamesWithShots(db, season, day)).map((g) => g.id as number);
}

/** Every team that played a game with shots on `day`, Eastern time. */
export async function teamsPlayingOn(db: SupabaseClient, season: number, day: string) {
  const out = new Set<number>();
  for (const g of await gamesWithShots(db, season, day)) {
    if (g.home_team_id != null) out.add(g.home_team_id);
    if (g.away_team_id != null) out.add(g.away_team_id);
  }
  return out;
}

async function dayShots(db: SupabaseClient, gameIds: number[]) {
  const out: DayShot[] = [];
  // PostgREST returns 1,000 rows a request; a full Saturday is ~15,000.
  for (let from = 0; ; from += 1000) {
    const { data, error } = await db
      .from("shot_events")
      .select("game_id,player_id,player_name,team_id,opponent_id,made,score_value,cbbd_range,x,y")
      .in("game_id", gameIds)
      .order("id")
      .range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const s of data ?? []) {
      // Field goals only.
      if (s.team_id == null || s.score_value === 1) continue;
      out.push({
        gameId: s.game_id,
        playerId: s.player_id,
        name: s.player_name ?? "",
        teamId: s.team_id,
        opponentId: s.opponent_id,
        made: !!s.made,
        three: s.score_value === 3 || s.cbbd_range === "three_pointer",
        x: s.x == null ? null : Number(s.x),
        y: s.y == null ? null : Number(s.y),
      });
    }
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

async function d1Zones(db: SupabaseClient, season: number) {
  const { data, error } = await db.from("zone_baselines").select("zone,fg_pct").eq("season", season);
  if (error) throw new Error(error.message);
  return new Map<string, number>((data ?? []).map((z) => [z.zone as string, Number(z.fg_pct)]));
}

async function loadTeams(db: SupabaseClient) {
  const { data, error } = await db
    .from("teams")
    .select("id,school,short_display,primary_color,color_override,is_d1");
  if (error) throw new Error(error.message);
  return new Map<number, Team>(
    (data ?? []).map((t) => [
      t.id as number,
      {
        school: t.school,
        short: t.short_display ?? t.school,
        color: t.color_override ?? t.primary_color,
        isD1: !!t.is_d1,
      },
    ]),
  );
}

// ── The list image ─────────────────────────────────────────────────────

export type ListRow = { name: string; where: string; color: string | null | undefined; line: Line };

/** Two columns, hottest and coldest, five rows each. */
export function listCard(o: {
  title: string;
  subtitle: string;
  footer: string;
  hot: ListRow[];
  cold: ListRow[];
  /** The right-hand column as more of the hot list: its heading, and the rank its first row carries. */
  more?: { title: string; from: number };
}) {
  const colW = (W - 56 * 2 - 32) / 2;
  const top = 138;
  const rowH = 84;

  const column = (x: number, title: string, accent: string, rows: ListRow[], from = 1) => {
    const body = rows
      .map((r, i) => {
        const y = top + 52 + i * rowH;
        const l = r.line;
        const split = `${l.fgm}-${l.fga} FG` + (l.threeA ? `  ·  ${l.threeM}-${l.threeA} 3PT` : "");
        return `
        ${i ? `<line x1="${x + 20}" x2="${x + colW - 20}" y1="${y}" y2="${y}" stroke="${RULE}"/>` : ""}
        <text x="${x + 24}" y="${y + 50}" font-size="22" font-weight="500" fill="${MUTED}">${i + from}</text>
        <rect x="${x + 52}" y="${y + 18}" width="6" height="${rowH - 36}" rx="3" fill="${onDark(r.color)}"/>
        <text x="${x + 74}" y="${y + 39}" font-size="25" font-weight="700" fill="${FG}">${esc(clip(r.name, 21))}</text>
        <text x="${x + 74}" y="${y + 66}" font-size="17" fill="${MUTED}">${esc(clip(r.where, 34))}</text>
        <text x="${x + colW - 24}" y="${y + 39}" font-size="25" font-weight="700" fill="${accent}" text-anchor="end">${pct(l.efg, 0)}</text>
        <text x="${x + colW - 24}" y="${y + 66}" font-size="17" fill="${MUTED}" text-anchor="end">${esc(split)}</text>`;
      })
      .join("");
    return `
      <rect x="${x}" y="${top}" width="${colW}" height="${52 + LIST * rowH}" rx="14" fill="${PANEL}"/>
      <rect x="${x}" y="${top}" width="${colW}" height="52" rx="14" fill="${accent}"/>
      <rect x="${x}" y="${top + 30}" width="${colW}" height="22" fill="${accent}"/>
      <text x="${x + 24}" y="${top + 35}" font-size="22" font-weight="700" letter-spacing="2" fill="${BG}">${title}</text>
      <text x="${x + colW - 24}" y="${top + 34}" font-size="16" font-weight="700" letter-spacing="1" fill="${BG}" text-anchor="end">eFG%</text>
      ${body}`;
  };

  return frame(
    `
    <text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">${esc(o.title)}</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">${esc(o.subtitle)}</text>
    ${column(56, "HOTTEST", HOT, o.hot)}
    ${o.more ? column(56 + colW + 32, o.more.title, HOT, o.cold, o.more.from) : column(56 + colW + 32, "COLDEST", COLD, o.cold)}`,
    o.footer,
  );
}

// ── Dates ──────────────────────────────────────────────────────────────

export function easternDay(d: Date) {
  return d.toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}

/** "Saturday" for a YYYY-MM-DD. */
export function weekday(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
}

/** "Saturday, November 15" for a YYYY-MM-DD. */
export function longDate(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

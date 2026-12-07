/**
 * The nightly find: instead of posting the same kind of thing every day,
 * run detectors over last night's games, score what each turns up by how
 * unusual it is, and put forward the single most unusual one.
 *
 * Two detectors so far:
 *
 *   shot-making   a player's points on field goals against what those
 *                 same shots are worth at Division I rates (10+ shots)
 *   funnel        the share of an opponent's shots a defense allowed from
 *                 one area of the floor: the paint, mid-range or three
 *                 (40+ opponent shots)
 *
 * Every candidate is scored in standard deviations against the same thing
 * measured over the two weeks before, so a shooting night and a defense
 * are comparable on one number.
 *
 * Rules that are enforced here, not left to the caption:
 *   - a player is only ever put forward for a positive night;
 *   - nothing below its sample floor, and nothing under BAR;
 *   - never the same detector two posts running;
 *   - a team not twice in 4 days, a player not twice in 10, unless the
 *     night is past EXCEPTIONAL.
 *
 * Nothing here posts. scripts/tweet.ts writes the pick to tweet-queue/
 * for approval and posts it only when told to.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { HOOP, VIEW_H, VIEW_W, toSvg, zoneOf, type Zone } from "../../lib/court";
import { d1Game, loadDay, loadRange, longDate, type Day, type DayShot } from "./day";
import { FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark } from "./render";
import { ARC_R, CORNER_W, courtLines, zoneShapes } from "./team-chart";
import { SITE_URL } from "./x";

/** Standard deviations a find must reach to be worth a post. */
export const BAR = 2;
/** Past this, the repeat rules give way. */
export const EXCEPTIONAL = 3;
const MIN_PLAYER_SHOTS = 10;
const MIN_OPP_SHOTS = 40;
/** Days before the night that set what "normal" is. */
const BASELINE_DAYS = 14;
const TEAM_REST_DAYS = 4;
const PLAYER_REST_DAYS = 10;

export type Detector = "shot-making" | "funnel";

export type Candidate = {
  detector: Detector;
  /** Standard deviations from the Division I norm. */
  score: number;
  teamId: number;
  playerId: number | null;
  /** One line for the log. */
  label: string;
  text: string;
  /** Goes in the first reply, not the post. */
  link: string;
  alt: string;
  svg: string;
};

/** What has already gone out, newest last (tweet-queue/history.json). */
export type Posted = {
  /** The night the find is about. */
  day: string;
  detector: Detector;
  teamId: number;
  playerId: number | null;
  score: number;
  /** The day it went out, and its post id. */
  posted?: string;
  id?: string;
};

export type Find = { day: string; pick: Candidate | null; backup: Candidate | null; log: string[] };

// The three areas a defense is judged on. The rim and the rest of the paint
// are one: scorers at different arenas draw the line between a layup at
// the rim and one a step away differently, and both teams in a game
// inherit it. The corners and the arc are one as well.
const AREAS = ["paint", "mid", "three"] as const;
type Area = (typeof AREAS)[number];
const AREA_OF: Record<Zone, Area> = {
  restricted_area: "paint",
  paint_non_ra: "paint",
  mid_range: "mid",
  corner_3_left: "three",
  corner_3_right: "three",
  wing_3_left: "three",
  wing_3_right: "three",
  top_3: "three",
  above_break_3: "three",
};
const AREA_PHRASE: Record<Area, string> = {
  paint: "in the paint",
  mid: "from mid-range",
  three: "from three",
};
const AREA_SHORT: Record<Area, string> = { paint: "Paint", mid: "Mid-range", three: "Threes" };

export async function findPost(db: SupabaseClient, season: number, day: string, history: Posted[]): Promise<Find> {
  const night = await loadDay(db, season, day);
  const log: string[] = [];
  if (!night.shots.length) return { day, pick: null, backup: null, log: [`${day}: no games with shots.`] };
  const before = await loadRange(db, season, addDays(day, -BASELINE_DAYS), addDays(day, -1));
  const rates = shotRates(before, night);

  const all = [...shotMaking(night, before, rates), ...funnels(night, before)].sort((a, b) => b.score - a.score);
  log.push(`${day}: ${night.gameIds.length} games, ${all.length} candidates over the sample floors.`);

  const last = history[history.length - 1];
  const allowed: Candidate[] = [];
  for (const c of all) {
    const why = rejected(c, day, history, last);
    log.push(`  ${c.score.toFixed(2)} sd  ${c.detector.padEnd(11)} ${c.label}${why ? `  — passed over: ${why}` : ""}`);
    if (!why) allowed.push(c);
    if (log.length > 40) break;
  }
  const pick = allowed[0] ?? null;
  // The backup is a different subject, in case the first one's image is no good.
  const backup = allowed.find((c) => c !== pick && c.teamId !== pick?.teamId) ?? null;
  if (!pick) log.push(`Nothing cleared the bar of ${BAR} sd. No post.`);
  return { day, pick, backup, log };
}

function rejected(c: Candidate, day: string, history: Posted[], last: Posted | undefined) {
  if (c.score < BAR) return `under ${BAR} sd`;
  if (last && last.detector === c.detector) return `the last post was also ${c.detector}`;
  if (c.score >= EXCEPTIONAL) return "";
  for (const h of history) {
    const ago = daysBetween(h.day, day);
    if (ago < 0) continue;
    if (c.playerId != null && h.playerId === c.playerId && ago < PLAYER_REST_DAYS) return `same player ${ago} days ago`;
    if (h.teamId === c.teamId && ago < TEAM_REST_DAYS) return `same team ${ago} days ago`;
  }
  return "";
}

// ── What a shot is worth ───────────────────────────────────────────────

type Rates = { zone: Map<Zone, number>; two: number; three: number };

/** Division I make rates by zone, and by twos and threes for a shot with no location. */
function shotRates(...days: Day[]): Rates {
  const tally = new Map<string, [number, number]>();
  const add = (k: string, made: boolean) => {
    const t = tally.get(k) ?? [0, 0];
    t[0] += 1;
    if (made) t[1] += 1;
    tally.set(k, t);
  };
  for (const d of days) {
    for (const s of d.shots) {
      add(s.three ? "three" : "two", s.made);
      if (s.x != null && s.y != null) add(zoneOf(s.x, s.y), s.made);
    }
  }
  const rate = (k: string) => {
    const t = tally.get(k);
    return t && t[0] ? t[1] / t[0] : 0;
  };
  // The season's published zone rates where there are any; the fortnight's otherwise.
  const season = days[0].d1;
  const zone = new Map<Zone, number>();
  for (const k of tally.keys()) if (k !== "two" && k !== "three") zone.set(k as Zone, season.get(k) ?? rate(k));
  return { zone, two: rate("two"), three: rate("three") };
}

const value = (s: DayShot) => (s.three ? 3 : 2);

function expected(s: DayShot, r: Rates) {
  const p = s.x != null && s.y != null ? (r.zone.get(zoneOf(s.x, s.y)) ?? (s.three ? r.three : r.two)) : s.three ? r.three : r.two;
  return p * value(s);
}

// ── Detector: a shot-making night ──────────────────────────────────────

type PlayerGame = {
  playerId: number;
  name: string;
  gameId: number;
  teamId: number;
  opponentId: number;
  shots: DayShot[];
  points: number;
  expected: number;
};

function playerGames(day: Day, r: Rates): PlayerGame[] {
  const out = new Map<string, PlayerGame>();
  for (const s of day.shots) {
    if (s.playerId == null || s.opponentId == null || !s.name || !d1Game(day, s)) continue;
    const key = `${s.playerId}:${s.gameId}`;
    const g =
      out.get(key) ??
      ({ playerId: s.playerId, name: s.name, gameId: s.gameId, teamId: s.teamId, opponentId: s.opponentId, shots: [], points: 0, expected: 0 } satisfies PlayerGame);
    g.shots.push(s);
    if (s.made) g.points += value(s);
    g.expected += expected(s, r);
    out.set(key, g);
  }
  return [...out.values()].filter((g) => g.shots.length >= MIN_PLAYER_SHOTS);
}

function shotMaking(night: Day, before: Day, r: Rates): Candidate[] {
  const norm = spread(playerGames(before, r).map((g) => g.points - g.expected));
  if (!norm) return [];
  const out: Candidate[] = [];
  for (const g of playerGames(night, r)) {
    const over = g.points - g.expected;
    // Players are only ever put forward for a good night.
    if (over <= 0) continue;
    const team = night.teams.get(g.teamId)!;
    const opp = night.teams.get(g.opponentId)!;
    const made = g.shots.filter((s) => s.made).length;
    const exp = Math.round(g.expected);
    out.push({
      detector: "shot-making",
      score: (over - norm.mean) / norm.sd,
      teamId: g.teamId,
      playerId: g.playerId,
      label: `${g.name} (${team.school}) vs ${opp.school}: ${g.points} on shots worth ${g.expected.toFixed(1)}`,
      text:
        `${g.name}'s ${g.shots.length} shots against ${opp.short} were worth about ${exp} points at Division I rates.\n\n` +
        `${team.short}'s ${lastName(g.name)} scored ${g.points} on them.`,
      link: `${SITE_URL}/player/${g.playerId}/`,
      alt:
        `Shot chart of ${g.name} of ${team.school} against ${opp.school} on ${longDate(night.day)}: ` +
        `${made} of ${g.shots.length} from the field for ${g.points} points, on shots worth about ${exp} at Division I rates.`,
      svg: dotsCard(night, g, team.school, opp.school, team.color),
    });
  }
  return out;
}

// ── Detector: a defensive funnel ───────────────────────────────────────

type DefGame = { teamId: number; opponentId: number; gameId: number; n: number; count: Record<Area, number> };

/** One per defense per game: where the other team shot from. */
function defGames(day: Day): DefGame[] {
  const out = new Map<string, DefGame>();
  for (const s of day.shots) {
    // The defense is the shooter's opponent.
    if (s.opponentId == null || s.x == null || s.y == null || !d1Game(day, s)) continue;
    const key = `${s.opponentId}:${s.gameId}`;
    const g =
      out.get(key) ??
      ({ teamId: s.opponentId, opponentId: s.teamId, gameId: s.gameId, n: 0, count: { paint: 0, mid: 0, three: 0 } } satisfies DefGame);
    g.n += 1;
    g.count[AREA_OF[zoneOf(s.x, s.y)]] += 1;
    out.set(key, g);
  }
  return [...out.values()].filter((g) => g.n >= MIN_OPP_SHOTS);
}

function funnels(night: Day, before: Day): Candidate[] {
  const past = defGames(before);
  const norm = {} as Record<Area, { mean: number; sd: number }>;
  for (const a of AREAS) {
    const s = spread(past.map((g) => g.count[a] / g.n));
    if (!s) return [];
    norm[a] = s;
  }
  const out: Candidate[] = [];
  for (const g of defGames(night)) {
    const z = (a: Area) => (g.count[a] / g.n - norm[a].mean) / norm[a].sd;
    const area = [...AREAS].sort((a, b) => Math.abs(z(b)) - Math.abs(z(a)))[0];
    const team = night.teams.get(g.teamId)!;
    const opp = night.teams.get(g.opponentId)!;
    const share = Math.round((100 * g.count[area]) / g.n);
    const usual = Math.round(100 * norm[area].mean);
    out.push({
      detector: "funnel",
      score: Math.abs(z(area)),
      teamId: g.teamId,
      playerId: null,
      label: `${team.school} defense vs ${opp.school}: ${share}% of shots ${AREA_PHRASE[area]} (D1 ${usual}%)`,
      text:
        `${opp.short} took ${share}% of its shots ${AREA_PHRASE[area]} against ${team.short}: ${g.count[area]} of ${g.n}.\n\n` +
        `A typical Division I game is ${usual}%.`,
      link: `${SITE_URL}/team/${g.teamId}/defense/`,
      alt:
        `Chart of where ${opp.school} shot from against ${team.school} on ${longDate(night.day)}: ` +
        `${share}% of its shots came ${AREA_PHRASE[area]}, against a Division I norm of ${usual}%.`,
      svg: funnelCard(night, g, area, norm, team.school, opp.school),
    });
  }
  return out;
}

// ── Image: every shot as a dot ─────────────────────────────────────────

const LINE = "#16110D";
const FLOOR = "#3A2F26";
const ACCENT = "#F29830";
const SCALE = 1.5;
const X0 = 56;
const Y0 = 138;

const courtDefs = `
  <defs>
    <clipPath id="inside-arc"><circle cx="${HOOP.sx}" cy="${HOOP.sy}" r="${ARC_R}"/></clipPath>
    <clipPath id="between-corners"><rect x="${CORNER_W}" y="0" width="${VIEW_W - 2 * CORNER_W}" height="${VIEW_H}"/></clipPath>
    <clipPath id="court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath>
  </defs>`;

function dotsCard(night: Day, g: PlayerGame, school: string, opponent: string, color: string | null) {
  const tone = onDark(color);
  // Makes are filled dots and misses are Xs: told apart by shape, not by hue.
  const dots = g.shots
    .filter((s) => s.x != null && s.y != null)
    .sort((a, b) => Number(a.made) - Number(b.made))
    .map((s) => {
      const p = toSvg(s.x!, s.y!);
      const y = Math.max(8, p.sy);
      return s.made
        ? `<circle cx="${p.sx.toFixed(1)}" cy="${y.toFixed(1)}" r="7.5" fill="${FG}" stroke="${LINE}" stroke-width="1.5"/>`
        : `<path d="M ${(p.sx - 5.5).toFixed(1)} ${(y - 5.5).toFixed(1)} l 11 11 m 0 -11 l -11 11" stroke="${FG}" stroke-width="2.4" stroke-linecap="round" opacity="0.7"/>`;
    })
    .join("");
  const court = `
    <g transform="translate(${X0} ${Y0}) scale(${SCALE})">
      ${courtDefs}
      <g clip-path="url(#court)">${zoneShapes(() => FLOOR)}${courtLines(LINE)}${dots}</g>
    </g>`;

  const px = X0 + VIEW_W * SCALE + 32;
  const pw = W - 56 - px;
  const ph = VIEW_H * SCALE;
  const made = g.shots.filter((s) => s.made).length;
  const threes = g.shots.filter((s) => s.three);
  const rows: [string, string][] = [
    ["Points on field goals", String(g.points)],
    ["Worth at D1 rates", g.expected.toFixed(1)],
    ["Field goals", `${made}/${g.shots.length}`],
    ["Threes", `${threes.filter((s) => s.made).length}/${threes.length}`],
  ];
  const list = rows
    .map(([name, v], i) => {
      const y = Y0 + 186 + i * 52;
      return `
      <line x1="${px + 24}" x2="${px + pw - 24}" y1="${y - 32}" y2="${y - 32}" stroke="${RULE}"/>
      <text x="${px + 24}" y="${y}" font-size="18" fill="${MUTED}">${name}</text>
      <text x="${px + pw - 24}" y="${y}" font-size="23" font-weight="700" fill="${FG}" text-anchor="end">${v}</text>`;
    })
    .join("");
  const ky = Y0 + ph - 46;
  const panel = `
    <rect x="${px}" y="${Y0}" width="${pw}" height="${ph}" rx="14" fill="${PANEL}"/>
    <text x="${px + 24}" y="${Y0 + 34}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">POINTS ABOVE EXPECTED</text>
    <text x="${px + 24}" y="${Y0 + 104}" font-size="68" font-weight="700" fill="${ACCENT}">+${(g.points - g.expected).toFixed(1)}</text>
    ${list}
    <circle cx="${px + 34}" cy="${ky}" r="9" fill="${FG}"/>
    <text x="${px + 54}" y="${ky + 6}" font-size="17" fill="${MUTED}">Made</text>
    <path d="M ${px + 133} ${ky - 7} l 14 14 m 0 -14 l -14 14" stroke="${FG}" stroke-width="2.6" stroke-linecap="round" opacity="0.7"/>
    <text x="${px + 160}" y="${ky + 6}" font-size="17" fill="${MUTED}">Missed</text>`;

  const missing = g.shots.filter((s) => s.x == null || s.y == null).length;
  return frame(
    `
    <rect x="56" y="50" width="8" height="66" rx="4" fill="${tone}"/>
    <text x="80" y="84" font-size="40" font-weight="700" fill="${FG}">${esc(clip(g.name, 30))}</text>
    <text x="80" y="116" font-size="21" fill="${MUTED}">${esc(`${school} vs ${opponent}  ·  ${longDate(night.day)}`)}</text>
    ${court}
    ${panel}`,
    `Expected: what the same shots are worth at Division I make rates.${missing ? ` ${missing} shot${missing === 1 ? "" : "s"} had no location.` : ""}  ·  collegebasketballtalk.com`,
  );
}

// ── Image: where a defense let them shoot ──────────────────────────────

// More than usual is orange, less is blue: a pair that survives red-green
// color blindness, with the numbers printed on every area besides.
const MORE = "#F29830";
const LESS = "#6CB4EE";
const EVEN = "#8A7D70";

function shade(z: number) {
  const t = Math.max(-1, Math.min(1, z / 3));
  return blend(EVEN, t > 0 ? MORE : LESS, Math.abs(t));
}

function blend(a: string, b: string, t: number) {
  const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [rgb(a), rgb(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, "0")).join("")}`;
}

function funnelCard(
  night: Day,
  g: DefGame,
  focus: Area,
  norm: Record<Area, { mean: number; sd: number }>,
  school: string,
  opponent: string,
) {
  const share = (a: Area) => g.count[a] / g.n;
  const z = (a: Area) => (share(a) - norm[a].mean) / norm[a].sd;
  const label = (a: Area, x: number, y: number, size = 19) => `
    <text x="${x}" y="${y}" font-size="${size}" font-weight="700" fill="${LINE}" text-anchor="middle">${Math.round(100 * share(a))}%</text>
    <text x="${x}" y="${y + size * 0.85}" font-size="${size * 0.6}" font-weight="500" fill="${LINE}" text-anchor="middle">D1 ${Math.round(100 * norm[a].mean)}%</text>`;
  const court = `
    <g transform="translate(${X0} ${Y0}) scale(${SCALE})">
      ${courtDefs}
      <g clip-path="url(#court)">${zoneShapes((zone) => shade(z(AREA_OF[zone])))}${courtLines(LINE)}</g>
      ${label("three", 250, 26, 18)}
      ${label("mid", 112, 196)}
      ${label("paint", 250, 152)}
    </g>`;

  const px = X0 + VIEW_W * SCALE + 32;
  const pw = W - 56 - px;
  const ph = VIEW_H * SCALE;
  const list = AREAS.map((a, i) => {
    const y = Y0 + 226 + i * 56;
    return `
      <line x1="${px + 24}" x2="${px + pw - 24}" y1="${y - 31}" y2="${y - 31}" stroke="${RULE}"/>
      <text x="${px + 24}" y="${y}" font-size="18" font-weight="${a === focus ? 700 : 400}" fill="${a === focus ? FG : MUTED}">${AREA_SHORT[a]}</text>
      <text x="${px + pw - 110}" y="${y}" font-size="17" fill="${MUTED}" text-anchor="end">${g.count[a]} shots</text>
      <text x="${px + pw - 24}" y="${y}" font-size="22" font-weight="700" fill="${FG}" text-anchor="end">${Math.round(100 * share(a))}%</text>`;
  }).join("");
  const kx = px + 24;
  const ky = Y0 + ph - 40;
  const kw = pw - 48;
  const panel = `
    <defs><linearGradient id="share"><stop offset="0%" stop-color="${LESS}"/><stop offset="50%" stop-color="${EVEN}"/><stop offset="100%" stop-color="${MORE}"/></linearGradient></defs>
    <rect x="${px}" y="${Y0}" width="${pw}" height="${ph}" rx="14" fill="${PANEL}"/>
    <text x="${px + 24}" y="${Y0 + 34}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${esc(`SHARE ${AREA_PHRASE[focus].toUpperCase()}`)}</text>
    <text x="${px + 24}" y="${Y0 + 104}" font-size="68" font-weight="700" fill="${z(focus) > 0 ? MORE : LESS}">${Math.round(100 * share(focus))}%</text>
    <text x="${px + 24}" y="${Y0 + 136}" font-size="18" fill="${MUTED}">Division I norm: ${Math.round(100 * norm[focus].mean)}%</text>
    ${list}
    <rect x="${kx}" y="${ky}" width="${kw}" height="10" rx="5" fill="url(#share)"/>
    <text x="${kx}" y="${ky + 28}" font-size="13" fill="${MUTED}">Fewer than usual</text>
    <text x="${kx + kw}" y="${ky + 28}" font-size="13" fill="${MUTED}" text-anchor="end">More than usual</text>`;

  return frame(
    `
    <text x="56" y="40" font-size="15" font-weight="700" letter-spacing="2" fill="${MUTED}">WHERE THE OTHER TEAM SHOT</text>
    <text x="56" y="84" font-size="40" font-weight="700" fill="${FG}">${esc(clip(`${possessive(school)} defense`, 32))}</text>
    <text x="56" y="116" font-size="21" fill="${MUTED}">${esc(`vs ${opponent}  ·  ${longDate(night.day)}  ·  ${g.n} shots`)}</text>
    ${court}
    ${panel}`,
    "Share of opponent shots from each area, against the Division I norm. Where they shot, not how well.  ·  collegebasketballtalk.com",
  );
}

// ── Small things ───────────────────────────────────────────────────────

function spread(values: number[]) {
  if (values.length < 30) return null;
  const mean = values.reduce((n, v) => n + v, 0) / values.length;
  const sd = Math.sqrt(values.reduce((n, v) => n + (v - mean) ** 2, 0) / (values.length - 1));
  return sd > 0 ? { mean, sd } : null;
}

/** "Saint Mary's" stays as it is; "Kansas" becomes "Kansas'". */
function possessive(name: string) {
  return /'s$/i.test(name) ? name : /s$/i.test(name) ? `${name}'` : `${name}'s`;
}

/** "Suigo" for "Luigi Suigo"; "Fears Jr." keeps its suffix. */
function lastName(name: string) {
  const parts = name.trim().split(/\s+/);
  const suffix = /^(jr\.?|sr\.?|ii|iii|iv|v)$/i.test(parts[parts.length - 1]) && parts.length > 2 ? 2 : 1;
  return parts.slice(-suffix).join(" ");
}

function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T12:00:00Z`) - Date.parse(`${from}T12:00:00Z`)) / 86_400_000);
}

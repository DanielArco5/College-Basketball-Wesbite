/**
 * A team's shots as a heat map (gameChartCard): the court's six zones,
 * each colored by its FG% against the Division I average there, as on
 * the site's zone charts. For one game, or one week.
 *
 * A game is few shots, so the scale is wide (full color at 25 points
 * above or below average, where a season chart uses 7 to 12) and no
 * zone is striped as a small sample: every one of them is.
 */

import {
  ABOVE_BREAK,
  COLOR_RANGE_PTS,
  HOOP,
  VIEW_H,
  VIEW_W,
  chartZone,
  toSvg,
  zoneColor,
  zoneOf,
  type Zone,
} from "../../lib/court";
import type { DayShot, Line } from "./day";
import { FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark, pct } from "./render";
import { ARC_R, CORNER_W, courtLines, zoneShapes } from "./team-chart";

const LINE = "#16110D";
/** A zone nobody shot from: the court's bare surface. */
const BARE = "#3A2F26";
/** Points above or below the D1 average at which a zone is fully colored. */
const RANGE_PTS = 25;
const SCALE = 1.5;
const X0 = 56;
const Y0 = 138;

/** `diff` is a fraction: 0.10 is ten points above average. */
const heat = (diff: number) => zoneColor((diff * COLOR_RANGE_PTS.player) / RANGE_PTS, "player");

export function gameChartCard(o: {
  /** "HOTTEST SHOOTER", in the accent color. */
  tag: string;
  accent: string;
  title: string;
  subtitle: string;
  teamColor: string | null | undefined;
  line: Line;
  shots: DayShot[];
  /** Division I FG% by zone. */
  d1: Map<string, number>;
}) {
  // Tally by the eight zones, then show six: above the break is one.
  const tally = new Map<Zone, { attempts: number; makes: number }>();
  let located = 0;
  for (const s of o.shots) {
    if (s.x == null || s.y == null) continue;
    located++;
    const zone = zoneOf(s.x, s.y);
    const t = tally.get(zone) ?? { attempts: 0, makes: 0 };
    t.attempts += 1;
    if (s.made) t.makes += 1;
    tally.set(zone, t);
  }
  const zone = (z: Zone) => {
    const parts = (z === "above_break_3" ? ABOVE_BREAK : [z]).map((p) => ({
      ...(tally.get(p) ?? { attempts: 0, makes: 0 }),
      d1: o.d1.get(p) ?? 0,
    }));
    const attempts = parts.reduce((n, p) => n + p.attempts, 0);
    const makes = parts.reduce((n, p) => n + p.makes, 0);
    // Against the D1 rate from the same spots the shots came from.
    const expected = attempts ? parts.reduce((n, p) => n + p.d1 * p.attempts, 0) / attempts : 0;
    return { attempts, makes, gap: attempts ? makes / attempts - expected : 0 };
  };
  const fill = (z: Zone) => {
    const s = zone(chartZone(z));
    return s.attempts ? heat(s.gap) : BARE;
  };
  const label = (z: Zone, x: number, y: number, size = 17) => {
    const s = zone(z);
    if (!s.attempts) return "";
    return `
      <text x="${x}" y="${y}" font-size="${size}" font-weight="700" fill="${LINE}" text-anchor="middle">${pct(s.makes / s.attempts, 0)}</text>
      <text x="${x}" y="${y + size * 0.8}" font-size="${size * 0.62}" font-weight="500" fill="${LINE}" text-anchor="middle">${s.makes}/${s.attempts}</text>`;
  };
  const cornerLabel = (z: Zone, x: number, turn: number) => {
    const s = zone(z);
    if (!s.attempts) return "";
    return `<text transform="translate(${x} 271) rotate(${turn})" font-size="12" font-weight="700" fill="${LINE}" text-anchor="middle">${pct(s.makes / s.attempts, 0)}  ${s.makes}/${s.attempts}</text>`;
  };
  const rim = zone("restricted_area");

  const court = `
    <g transform="translate(${X0} ${Y0}) scale(${SCALE})">
      <defs>
        <clipPath id="inside-arc"><circle cx="${HOOP.sx}" cy="${HOOP.sy}" r="${ARC_R}"/></clipPath>
        <clipPath id="between-corners"><rect x="${CORNER_W}" y="0" width="${VIEW_W - 2 * CORNER_W}" height="${VIEW_H}"/></clipPath>
        <clipPath id="court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath>
      </defs>
      <g clip-path="url(#court)">
        ${zoneShapes(fill)}
        ${courtLines(LINE)}
      </g>
      ${label("above_break_3", 250, 24, 16)}
      ${label("mid_range", 112, 196)}
      ${label("paint_non_ra", 250, 160)}
      ${rim.attempts ? `<text x="250" y="251" font-size="13" font-weight="700" fill="${LINE}" text-anchor="middle">${rim.makes}/${rim.attempts}</text>` : ""}
      ${cornerLabel("corner_3_right", 21, -90)}
      ${cornerLabel("corner_3_left", VIEW_W - 21, 90)}
    </g>`;

  const l = o.line;
  const px = X0 + VIEW_W * SCALE + 32;
  const pw = W - 56 - px;
  const ph = VIEW_H * SCALE;
  const twoM = l.fgm - l.threeM;
  const twoA = l.fga - l.threeA;
  const stats: [string, string][] = [
    ["Field goals", `${l.fgm}-${l.fga}`],
    ["Twos", `${twoM}-${twoA}`],
    ["Threes", `${l.threeM}-${l.threeA}`],
    ["Points on field goals", `${2 * twoM + 3 * l.threeM}`],
  ];
  const rows = stats
    .map(([name, value], i) => {
      const y = Y0 + 170 + i * 52;
      return `
      <line x1="${px + 24}" x2="${px + pw - 24}" y1="${y - 32}" y2="${y - 32}" stroke="${RULE}"/>
      <text x="${px + 24}" y="${y}" font-size="18" fill="${MUTED}">${name}</text>
      <text x="${px + pw - 24}" y="${y}" font-size="23" font-weight="700" fill="${FG}" text-anchor="end">${value}</text>`;
    })
    .join("");
  const stops = Array.from({ length: 11 }, (_, i) => {
    const pts = -RANGE_PTS + (i * 2 * RANGE_PTS) / 10;
    return `<stop offset="${i * 10}%" stop-color="${heat(pts / 100)}"/>`;
  }).join("");
  const ky = Y0 + ph - 84;
  const panel = `
    <defs><linearGradient id="scale">${stops}</linearGradient></defs>
    <rect x="${px}" y="${Y0}" width="${pw}" height="${ph}" rx="14" fill="${PANEL}"/>
    <text x="${px + 24}" y="${Y0 + 32}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">EFFECTIVE FG%</text>
    <text x="${px + 24}" y="${Y0 + 84}" font-size="48" font-weight="700" fill="${o.accent}">${pct(l.efg)}</text>
    ${rows}
    <text x="${px + 24}" y="${ky}" font-size="14" fill="${MUTED}">FG% vs D1 average, by zone</text>
    <rect x="${px + 24}" y="${ky + 12}" width="${pw - 48}" height="12" rx="6" fill="url(#scale)"/>
    <text x="${px + 24}" y="${ky + 44}" font-size="13" fill="${MUTED}">−${RANGE_PTS} pts</text>
    <text x="${px + pw - 24}" y="${ky + 44}" font-size="13" fill="${MUTED}" text-anchor="end">+${RANGE_PTS} pts</text>`;

  const missing = o.shots.length - located;
  return frame(
    `
    <text x="56" y="40" font-size="15" font-weight="700" letter-spacing="2" fill="${o.accent}">${esc(o.tag)}</text>
    <text x="56" y="84" font-size="40" font-weight="700" fill="${FG}">${esc(clip(o.title, 32))}</text>
    <text x="56" y="116" font-size="21" fill="${MUTED}">${esc(o.subtitle)}</text>
    ${court}
    ${panel}`,
    "Each zone shows FG% and makes/attempts, colored against the Division I average there." +
      (missing ? ` ${missing} shot${missing === 1 ? "" : "s"} had no location.` : ""),
  );
}

// ── A player's shots, one mark each ────────────────────────────────────

const COURT_LINE = "#4A3D32";
const MISS = "#9A8B7C";
const DOT_SCALE = 1.5;
const DOT_X0 = 56;
const DOT_Y0 = 138;

/**
 * One player's shots, each where it was taken: a filled dot for a make
 * and an X for a miss. A player's game is ten or twenty shots, too few
 * for a zone's percentage to mean anything, so they are shown as shots.
 */
export function playerShotsCard(o: {
  /** "HOTTEST SHOOTER", in the accent color. */
  tag: string;
  accent: string;
  title: string;
  subtitle: string;
  teamColor: string | null | undefined;
  line: Line;
  shots: DayShot[];
}) {
  const plotted = o.shots.filter((s) => s.x != null && s.y != null);
  const dot = onDark(o.teamColor);
  const r = plotted.length > 45 ? 5 : 6.5;
  const at = (s: DayShot) => {
    // Past the drawn half court, a shot sits at the edge.
    const { sx, sy } = toSvg(s.x!, s.y!);
    return { sx: Math.min(Math.max(sx, 6), VIEW_W - 6), sy: Math.min(Math.max(sy, 6), VIEW_H - 6) };
  };
  // Misses first, so a make is never hidden under one.
  const marks = [...plotted.filter((s) => !s.made), ...plotted.filter((s) => s.made)]
    .map((s) => {
      const { sx, sy } = at(s);
      return s.made
        ? `<circle cx="${sx}" cy="${sy}" r="${r}" fill="${dot}" stroke="${PANEL}" stroke-width="1.5"/>`
        : `<path d="M ${sx - r + 1} ${sy - r + 1} L ${sx + r - 1} ${sy + r - 1} M ${sx + r - 1} ${sy - r + 1} L ${sx - r + 1} ${sy + r - 1}" stroke="${MISS}" stroke-width="2.2" stroke-linecap="round"/>`;
    })
    .join("");

  const court = `
    <g transform="translate(${DOT_X0} ${DOT_Y0}) scale(${DOT_SCALE})">
      <defs><clipPath id="shots-court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath></defs>
      <g clip-path="url(#shots-court)">
        <rect width="${VIEW_W}" height="${VIEW_H}" fill="${PANEL}"/>
        ${courtLines(COURT_LINE)}
        ${marks}
      </g>
    </g>`;

  const l = o.line;
  const px = DOT_X0 + VIEW_W * DOT_SCALE + 32;
  const pw = W - 56 - px;
  const ph = VIEW_H * DOT_SCALE;
  const twoM = l.fgm - l.threeM;
  const twoA = l.fga - l.threeA;
  const stats: [string, string][] = [
    ["Field goals", `${l.fgm}-${l.fga}`],
    ["Twos", `${twoM}-${twoA}`],
    ["Threes", `${l.threeM}-${l.threeA}`],
    ["Points on field goals", `${2 * twoM + 3 * l.threeM}`],
  ];
  const rows = stats
    .map(([label, value], i) => {
      const y = DOT_Y0 + 170 + i * 52;
      return `
      <line x1="${px + 24}" x2="${px + pw - 24}" y1="${y - 32}" y2="${y - 32}" stroke="${RULE}"/>
      <text x="${px + 24}" y="${y}" font-size="18" fill="${MUTED}">${label}</text>
      <text x="${px + pw - 24}" y="${y}" font-size="23" font-weight="700" fill="${FG}" text-anchor="end">${value}</text>`;
    })
    .join("");
  const ky = DOT_Y0 + ph - 62;
  const panel = `
    <rect x="${px}" y="${DOT_Y0}" width="${pw}" height="${ph}" rx="14" fill="${PANEL}"/>
    <text x="${px + 24}" y="${DOT_Y0 + 32}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">EFFECTIVE FG%</text>
    <text x="${px + 24}" y="${DOT_Y0 + 84}" font-size="48" font-weight="700" fill="${o.accent}">${pct(l.efg)}</text>
    ${rows}
    <circle cx="${px + 32}" cy="${ky}" r="6.5" fill="${dot}"/>
    <text x="${px + 48}" y="${ky + 5}" font-size="15" fill="${MUTED}">Made</text>
    <path d="M ${px + 26} ${ky + 22} l 12 12 m 0 -12 l -12 12" stroke="${MISS}" stroke-width="2.2" stroke-linecap="round"/>
    <text x="${px + 48}" y="${ky + 33}" font-size="15" fill="${MUTED}">Missed</text>`;

  const missing = o.shots.length - plotted.length;
  return frame(
    `
    <text x="56" y="40" font-size="15" font-weight="700" letter-spacing="2" fill="${o.accent}">${esc(o.tag)}</text>
    <text x="56" y="84" font-size="40" font-weight="700" fill="${FG}">${esc(clip(o.title, 32))}</text>
    <text x="56" y="116" font-size="21" fill="${MUTED}">${esc(o.subtitle)}</text>
    ${court}
    ${panel}`,
    "Every field goal attempt, where it was taken." +
      (missing ? ` ${missing} shot${missing === 1 ? " wasn't" : "s weren't"} plotted.` : ""),
  );
}

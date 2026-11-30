/**
 * One game's shot chart as an image: every shot where it was taken, a
 * filled dot for a make and an X for a miss, as on the site's game
 * charts. For one player's game or one team's.
 */

import { VIEW_H, VIEW_W, toSvg } from "../../lib/court";
import type { DayShot, Line } from "./day";
import { FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark, pct } from "./render";
import { courtLines } from "./team-chart";

const COURT_LINE = "#4A3D32";
const MISS = "#9A8B7C";
const SCALE = 1.5;
const X0 = 56;
const Y0 = 138;

export function gameChartCard(o: {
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
    <g transform="translate(${X0} ${Y0}) scale(${SCALE})">
      <defs><clipPath id="court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath></defs>
      <g clip-path="url(#court)">
        <rect width="${VIEW_W}" height="${VIEW_H}" fill="${PANEL}"/>
        ${courtLines(COURT_LINE)}
        ${marks}
      </g>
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
    .map(([label, value], i) => {
      const y = Y0 + 170 + i * 52;
      return `
      <line x1="${px + 24}" x2="${px + pw - 24}" y1="${y - 32}" y2="${y - 32}" stroke="${RULE}"/>
      <text x="${px + 24}" y="${y}" font-size="18" fill="${MUTED}">${label}</text>
      <text x="${px + pw - 24}" y="${y}" font-size="23" font-weight="700" fill="${FG}" text-anchor="end">${value}</text>`;
    })
    .join("");
  const ky = Y0 + ph - 62;
  const panel = `
    <rect x="${px}" y="${Y0}" width="${pw}" height="${ph}" rx="14" fill="${PANEL}"/>
    <text x="${px + 24}" y="${Y0 + 32}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">EFFECTIVE FG%</text>
    <text x="${px + 24}" y="${Y0 + 84}" font-size="48" font-weight="700" fill="${o.accent}">${pct(l.efg)}</text>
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

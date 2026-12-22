/**
 * Chart cards for the analysis tweets: one form per kind of fact, each
 * with its own colour, so two posts in a row never look the same.
 *
 *   flowCard       a game's score margin from tip to final, one stretch marked
 *   unitsCard      one dot per event, a row per player
 *   multiplesCard  a small margin chart for every game of a team's season
 *   stripCard      every team on one scale, a few named
 *   courtCard      one player's shots on the half court
 *   dumbbellCard   then and now, joined
 *   stackedCard    a whole split into parts, a row per team
 *
 * Colours are the dark steps of a categorical palette checked against
 * the card background (lightness, colour-blind separation, 3:1 contrast).
 * Text stays in the text colours; marks carry the colour.
 */

import { HOOP, VIEW_H, VIEW_W, toSvg } from "../../lib/court";
import { BG, FG, MUTED, PANEL, RULE, W, clip, esc, frame } from "../tweet/render";
import { courtLines } from "../tweet/team-chart";

export const HUE = {
  blue: "#338ced",
  orange: "#e76624",
  aqua: "#00a888",
  yellow: "#d28e05",
  magenta: "#e24d8b",
  green: "#0aac23",
  violet: "#9887ef",
  red: "#eb6263",
} as const;
const QUIET = "#6F6255";
const L = 56;
const R = W - 56;

const head = (o: { tag?: string; title: string; subtitle: string }, hue: string) =>
  `<rect x="${L}" y="26" width="44" height="6" rx="3" fill="${hue}"/>
  ${o.tag ? `<text x="${L + 56}" y="34" font-size="15" font-weight="700" letter-spacing="2" fill="${MUTED}">${esc(o.tag)}</text>` : ""}
  <text x="${L}" y="80" font-size="40" font-weight="700" fill="${FG}">${esc(clip(o.title, 46))}</text>
  <text x="${L}" y="114" font-size="21" fill="${MUTED}">${esc(o.subtitle)}</text>`;

/** A swatch and a word, for a legend row. Returns the SVG and its width. */
const key = (x: number, y: number, hue: string, label: string, ring = false) =>
  `<circle cx="${x + 7}" cy="${y - 6}" r="7" fill="${ring ? "none" : hue}" ${ring ? `stroke="${hue}" stroke-width="2.5"` : ""}/>
  <text x="${x + 22}" y="${y}" font-size="17" fill="${MUTED}">${esc(label)}</text>`;

// ── A game's margin, tip to final ──────────────────────────────────

export type Flow = { t: number; margin: number }[];

/** A stepped path through the score changes, in plot pixels. */
function stepPath(flow: Flow, total: number, x: (t: number) => number, y: (m: number) => number) {
  let d = `M ${x(0).toFixed(1)} ${y(0).toFixed(1)}`;
  for (const p of flow) d += ` H ${x(p.t).toFixed(1)} V ${y(p.margin).toFixed(1)}`;
  return `${d} H ${x(total).toFixed(1)}`;
}

export function flowCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  team: string;
  opponent: string;
  /** The margin after every score, from the team's side. */
  flow: Flow;
  /** Game length in seconds. */
  total: number;
  /** The stretch to mark, in seconds from the tip, and its label. */
  mark: { from: number; to: number; label: string };
  finalLabel: string;
  footer: string;
}) {
  const x0 = L + 70;
  const x1 = R - 150;
  const y0 = 176;
  const y1 = 590;
  const mid = (y0 + y1) / 2;
  const peak = Math.max(10, ...o.flow.map((p) => Math.abs(p.margin)));
  const top = Math.ceil((peak + 2) / 5) * 5;
  const x = (t: number) => x0 + ((x1 - x0) * t) / o.total;
  const y = (m: number) => mid - ((y1 - y0) / 2) * (m / top);
  const path = stepPath(o.flow, o.total, x, y);
  const area = `${path} V ${y(0).toFixed(1)} H ${x0} Z`;
  const low = o.flow.reduce((a, p) => (p.margin < a.margin ? p : a), o.flow[0]);
  const end = o.flow[o.flow.length - 1];
  const ticks = [];
  for (let v = 10; v < top + 1; v += 10) ticks.push(v, -v);
  const halves = o.total > 2400 ? [1200, 2400] : [1200];
  const mx0 = x(o.mark.from);
  const mx1 = x(o.mark.to);
  return frame(
    `${head(o, HUE.blue)}
    <defs>
      <clipPath id="flow-up"><rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${mid - y0}"/></clipPath>
      <clipPath id="flow-down"><rect x="${x0}" y="${mid}" width="${x1 - x0}" height="${y1 - mid}"/></clipPath>
    </defs>
    ${ticks.map((v) => `<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="${RULE}"/><text x="${x0 - 12}" y="${y(v) + 5}" font-size="15" fill="${MUTED}" text-anchor="end">${Math.abs(v)}</text>`).join("")}
    ${halves.map((h) => `<line x1="${x(h)}" x2="${x(h)}" y1="${y0}" y2="${y1}" stroke="${RULE}"/>`).join("")}
    <rect x="${mx0.toFixed(1)}" y="${y0}" width="${(mx1 - mx0).toFixed(1)}" height="${y1 - y0}" fill="${HUE.yellow}" opacity="0.16"/>
    <line x1="${mx0.toFixed(1)}" x2="${mx1.toFixed(1)}" y1="${y0}" y2="${y0}" stroke="${HUE.yellow}" stroke-width="4"/>
    <path d="${area}" fill="${HUE.blue}" opacity="0.32" clip-path="url(#flow-up)"/>
    <path d="${area}" fill="${HUE.orange}" opacity="0.32" clip-path="url(#flow-down)"/>
    <line x1="${x0}" x2="${x1}" y1="${mid}" y2="${mid}" stroke="${MUTED}" stroke-width="1.5"/>
    <path d="${path}" fill="none" stroke="${FG}" stroke-width="2.5" stroke-linejoin="round"/>
    <text x="${((mx0 + mx1) / 2).toFixed(1)}" y="${y0 - 12}" font-size="22" font-weight="700" fill="${FG}" text-anchor="middle">${esc(o.mark.label)}</text>
    <circle cx="${x(low.t).toFixed(1)}" cy="${y(low.margin).toFixed(1)}" r="7" fill="${HUE.orange}" stroke="${BG}" stroke-width="2"/>
    <text x="${(x(low.t) - 14).toFixed(1)}" y="${(y(low.margin) + 6).toFixed(1)}" font-size="19" font-weight="700" fill="${FG}" text-anchor="end">Down ${-low.margin}</text>
    <circle cx="${x(o.total).toFixed(1)}" cy="${y(end.margin).toFixed(1)}" r="7" fill="${end.margin > 0 ? HUE.blue : HUE.orange}" stroke="${BG}" stroke-width="2"/>
    <text x="${x1 + 16}" y="${(y(end.margin) + 6).toFixed(1)}" font-size="19" font-weight="700" fill="${FG}">${esc(o.finalLabel)}</text>
    <text x="${x0 + 12}" y="${y0 + 22}" font-size="17" font-weight="700" fill="${FG}">${esc(o.team)} ahead</text>
    <rect x="${x0 + 12}" y="${y0 + 30}" width="34" height="5" rx="2.5" fill="${HUE.blue}"/>
    <text x="${x0 + 12}" y="${y1 - 22}" font-size="17" font-weight="700" fill="${FG}">${esc(o.opponent)} ahead</text>
    <rect x="${x0 + 12}" y="${y1 - 14}" width="34" height="5" rx="2.5" fill="${HUE.orange}"/>
    <text x="${x0}" y="${y1 + 24}" font-size="15" fill="${MUTED}">Tip</text>
    ${halves.map((h, i) => `<text x="${x(h)}" y="${y1 + 24}" font-size="15" fill="${MUTED}" text-anchor="middle">${i === 0 ? "Half" : "OT"}</text>`).join("")}
    <text x="${x1}" y="${y1 + 24}" font-size="15" fill="${MUTED}" text-anchor="end">Final</text>
    <text x="${x0 - 12}" y="${mid + 5}" font-size="15" fill="${MUTED}" text-anchor="end">Tied</text>`,
    o.footer,
  );
}

// ── One dot per event ──────────────────────────────────────────────

export function unitsCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  rows: { label: string; sub: string; full: number; part: number; lead?: boolean }[];
  fullLabel: string;
  partLabel: string;
  footer: string;
}) {
  const hue = HUE.magenta;
  const rowH = Math.min(58, Math.floor(430 / o.rows.length));
  const top = 186 + (430 - rowH * o.rows.length) / 2;
  const x0 = 500;
  const most = Math.max(...o.rows.map((r) => r.full + r.part));
  const step = Math.min(54, (R - 90 - x0) / Math.max(most, 1));
  const r = Math.min(17, Math.max(step / 2 - 5, step * 0.4), rowH / 2 - 6);
  const rows = o.rows.map((row, i) => {
    const cy = top + i * rowH + rowH / 2;
    const dots = [];
    for (let k = 0; k < row.full + row.part; k++) {
      const cx = x0 + r + k * step;
      dots.push(k < row.full ? `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${hue}"/>` : `<circle cx="${cx}" cy="${cy}" r="${r - 1.5}" fill="none" stroke="${hue}" stroke-width="3" opacity="0.75"/>`);
    }
    return `${i ? `<line x1="${L}" x2="${R}" y1="${cy - rowH / 2}" y2="${cy - rowH / 2}" stroke="${RULE}"/>` : ""}
      <text x="${L}" y="${cy + 8}" font-size="${row.lead ? 24 : 21}" font-weight="${row.lead ? 700 : 500}" fill="${FG}">${esc(clip(row.label, 24))}</text>
      <text x="${x0 - 22}" y="${cy + 6}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(row.sub)}</text>
      ${dots.join("")}
      <text x="${R}" y="${cy + 9}" font-size="${row.lead ? 28 : 22}" font-weight="700" fill="${FG}" text-anchor="end">${row.full}</text>`;
  });
  return frame(
    `${head(o, hue)}
    ${key(L, 160, hue, o.fullLabel)}
    ${o.partLabel ? key(L + 60 + o.fullLabel.length * 9, 160, hue, o.partLabel, true) : ""}
    ${rows.join("\n")}`,
    o.footer,
  );
}

// ── A season of games ──────────────────────────────────────────────

export function multiplesCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  games: { opponent: string; result: string; flow: Flow; total: number; mark: boolean }[];
  markLabel: string;
  /** A moment to rule off in every game, in seconds from the tip, and its name. */
  split?: { at: number; label: string };
  footer: string;
}) {
  const hue = HUE.aqua;
  const count = o.games.length;
  const cols = count <= 8 ? 4 : count <= 10 ? 5 : count <= 12 ? 6 : 7;
  const rows = Math.ceil(count / cols);
  const gap = 12;
  const top = 176;
  const cw = (R - L - gap * (cols - 1)) / cols;
  const ch = (612 - top - gap * (rows - 1)) / rows;
  const margins = o.games.flatMap((g) => g.flow.map((p) => p.margin));
  const hiM = Math.max(10, ...margins);
  const loM = Math.min(-10, ...margins);
  const cells = o.games.map((g, i) => {
    const cx = L + (i % cols) * (cw + gap);
    const cy = top + Math.floor(i / cols) * (ch + gap);
    const px0 = cx + 12;
    const px1 = cx + cw - 12;
    const py0 = cy + 52;
    const py1 = cy + ch - 12;
    const y = (m: number) => py0 + ((py1 - py0) * (hiM - m)) / (hiM - loM);
    const mid = y(0);
    const x = (t: number) => px0 + ((px1 - px0) * t) / g.total;
    const path = stepPath(g.flow, g.total, x, y);
    const area = `${path} V ${y(0).toFixed(1)} H ${px0} Z`;
    return `<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="10" fill="${PANEL}" ${g.mark ? `stroke="${hue}" stroke-width="2.5"` : ""}/>
      <defs>
        <clipPath id="m-up-${i}"><rect x="${px0}" y="${py0}" width="${px1 - px0}" height="${mid - py0}"/></clipPath>
        <clipPath id="m-down-${i}"><rect x="${px0}" y="${mid}" width="${px1 - px0}" height="${py1 - mid}"/></clipPath>
      </defs>
      <text x="${cx + 12}" y="${cy + 24}" font-size="16" font-weight="700" fill="${FG}">${esc(clip(g.opponent, Math.floor(cw / 10.5)))}</text>
      <text x="${cx + 12}" y="${cy + 43}" font-size="14" fill="${MUTED}">${esc(g.result)}</text>
      <path d="${area}" fill="${hue}" opacity="${g.mark ? 0.6 : 0.3}" clip-path="url(#m-up-${i})"/>
      <path d="${area}" fill="${HUE.red}" opacity="0.5" clip-path="url(#m-down-${i})"/>
      <line x1="${px0}" x2="${px1}" y1="${mid}" y2="${mid}" stroke="${MUTED}" stroke-width="1"/>
      ${o.split ? `<line x1="${x(o.split.at).toFixed(1)}" x2="${x(o.split.at).toFixed(1)}" y1="${py0}" y2="${py1}" stroke="${FG}" stroke-width="1.5" stroke-dasharray="3 4" opacity="0.7"/>` : ""}
      <path d="${path}" fill="none" stroke="${FG}" stroke-width="1.5" stroke-linejoin="round" opacity="0.9"/>`;
  });
  return frame(
    `${head(o, hue)}
    <rect x="${L}" y="143" width="18" height="14" rx="3" fill="${hue}" opacity="0.6"/>
    <text x="${L + 26}" y="156" font-size="17" fill="${MUTED}">Ahead</text>
    <rect x="${L + 100}" y="143" width="18" height="14" rx="3" fill="${HUE.red}" opacity="0.5"/>
    <text x="${L + 126}" y="156" font-size="17" fill="${MUTED}">Behind</text>
    <rect x="${L + 210}" y="143" width="18" height="14" rx="3" fill="none" stroke="${hue}" stroke-width="2.5"/>
    <text x="${L + 236}" y="156" font-size="17" fill="${MUTED}">${esc(o.markLabel)}</text>
    ${o.split ? `<line x1="${L + 262 + o.markLabel.length * 9}" x2="${L + 262 + o.markLabel.length * 9}" y1="141" y2="159" stroke="${FG}" stroke-width="1.5" stroke-dasharray="3 4" opacity="0.7"/><text x="${L + 274 + o.markLabel.length * 9}" y="156" font-size="17" fill="${MUTED}">${esc(o.split.label)}</text>` : ""}
    ${cells.join("\n")}`,
    o.footer,
  );
}

// ── Every team on one scale ────────────────────────────────────────

export function stripCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  points: { label: string; value: number }[];
  /** How many from the top to name. */
  name: number;
  reference: { value: number; label: string };
  show: (v: number) => string;
  /** The gap between axis labels, in the data's units (default 0.1 or 0.2). */
  step?: number;
  footer: string;
}) {
  const hue = HUE.yellow;
  const x0 = L + 20;
  const x1 = R - 30;
  const base = 500;
  const values = o.points.map((p) => p.value);
  const lo = Math.min(...values, o.reference.value);
  const hi = Math.max(...values);
  const pad = (hi - lo) * 0.06;
  const x = (v: number) => x0 + ((x1 - x0) * (v - (lo - pad))) / (hi + pad - (lo - pad));
  const r = 14;
  // Dots pile up from the baseline where they would overlap.
  const sorted = [...o.points].sort((a, b) => a.value - b.value);
  const placed: { px: number; py: number; p: (typeof sorted)[number] }[] = [];
  for (const p of sorted) {
    const px = x(p.value);
    let level = 0;
    while (placed.some((q) => Math.abs(q.px - px) < 2 * r + 2 && q.py === base - level * (2 * r + 2))) level++;
    placed.push({ px, py: base - level * (2 * r + 2), p });
  }
  const named = new Set([...o.points].sort((a, b) => b.value - a.value).slice(0, o.name).map((p) => p.label));
  const best = [...o.points].sort((a, b) => b.value - a.value)[0];
  const ticks: number[] = [];
  const stepSize = o.step ?? (hi - lo > 0.6 ? 0.2 : 0.1);
  for (let v = Math.ceil((lo - pad) / stepSize) * stepSize; v <= hi + pad; v += stepSize) ticks.push(+v.toFixed(2));
  const labels = placed.filter((q) => named.has(q.p.label)).sort((a, b) => b.p.value - a.p.value);
  const rx = x(o.reference.value);
  return frame(
    `${head(o, hue)}
    <line x1="${x0}" x2="${x1}" y1="${base + r + 8}" y2="${base + r + 8}" stroke="${RULE}"/>
    ${ticks.map((v) => `<text x="${x(v).toFixed(1)}" y="${base + r + 34}" font-size="16" fill="${MUTED}" text-anchor="middle">${o.show(v)}</text>`).join("")}
    <line x1="${rx.toFixed(1)}" x2="${rx.toFixed(1)}" y1="176" y2="${base + r + 8}" stroke="${MUTED}" stroke-width="1.5"/>
    <text x="${(rx > (x0 + x1) / 2 ? rx - 10 : rx + 10).toFixed(1)}" y="192" font-size="17" fill="${MUTED}" text-anchor="${rx > (x0 + x1) / 2 ? "end" : "start"}">${esc(o.reference.label)} ${o.show(o.reference.value)}</text>
    ${placed.map((q) => `<circle cx="${q.px.toFixed(1)}" cy="${q.py}" r="${r}" fill="${q.p === best ? hue : named.has(q.p.label) ? "#8a7a69" : QUIET}" stroke="${BG}" stroke-width="2"/>`).join("")}
    ${labels.map((q, i) => {
      const ly = 236 + i * 40;
      const lead = q.p === best;
      return `<line x1="${q.px.toFixed(1)}" x2="${q.px.toFixed(1)}" y1="${ly + 8}" y2="${q.py - r - 3}" stroke="${lead ? hue : QUIET}" stroke-width="1.5"/>
        <text x="${(q.px - 8).toFixed(1)}" y="${ly}" font-size="${lead ? 30 : 20}" font-weight="${lead ? 700 : 500}" fill="${FG}" text-anchor="end" stroke="${BG}" stroke-width="6" paint-order="stroke" stroke-linejoin="round">${esc(q.p.label)} ${o.show(q.p.value)}</text>`;
    }).join("")}
    <text x="${x0}" y="${base + r + 70}" font-size="17" fill="${MUTED}">Each dot is a team. ${o.points.length} teams shown.</text>`,
    o.footer,
  );
}

// ── One player's shots ─────────────────────────────────────────────

export function courtCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  shots: { x: number; y: number; made: boolean }[];
  big: string;
  bigLabel: string;
  rows: [string, string][];
  hue?: string;
  footer: string;
}) {
  const hue = o.hue ?? HUE.green;
  const k = 1.34;
  const cw = VIEW_W * k;
  const px = 600;
  // Shots from the same spot are moved just far enough apart for each to show.
  const spots: { sx: number; sy: number }[] = [];
  const dots = o.shots.map((s) => {
    const at = toSvg(Math.min(s.x, 31), s.y);
    let { sx, sy } = at;
    for (let k = 1; spots.some((q) => Math.hypot(q.sx - sx, q.sy - sy) < 15) && k < 80; k++) {
      const a = k * 2.4;
      const d = 5 + 3.2 * Math.sqrt(k) * 2;
      sx = at.sx + d * Math.cos(a);
      sy = Math.min(VIEW_H - 10, at.sy + d * Math.sin(a));
    }
    spots.push({ sx, sy });
    return s.made
      ? `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="8.5" fill="${hue}" stroke="${BG}" stroke-width="2"/>`
      : `<circle cx="${sx.toFixed(1)}" cy="${sy.toFixed(1)}" r="7" fill="none" stroke="${MUTED}" stroke-width="2.5"/>`;
  });
  return frame(
    `${head(o, hue)}
    <g transform="translate(${L}, 160) scale(${k})">
      <defs><clipPath id="one-court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath></defs>
      <g clip-path="url(#one-court)">
        <rect width="${VIEW_W}" height="${VIEW_H}" fill="${PANEL}"/>
        ${courtLines("#5A4B3E")}
        <circle cx="${HOOP.sx}" cy="${HOOP.sy}" r="3" fill="#5A4B3E"/>
        ${dots.join("")}
      </g>
    </g>
    <rect x="${L + cw + 28}" y="160" width="${R - L - cw - 28}" height="${VIEW_H * k}" rx="14" fill="${PANEL}"/>
    <text x="${px + 180}" y="204" font-size="15" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${esc(o.bigLabel.toUpperCase())}</text>
    <text x="${px + 176}" y="316" font-size="112" font-weight="700" fill="${FG}">${esc(o.big)}</text>
    <rect x="${px + 180}" y="334" width="64" height="6" rx="3" fill="${hue}"/>
    ${o.rows.map(([a, b], i) => {
      const y = 388 + i * 44;
      return `<line x1="${px + 180}" x2="${R - 28}" y1="${y - 30}" y2="${y - 30}" stroke="${RULE}"/>
        <text x="${px + 180}" y="${y}" font-size="20" fill="${FG}">${esc(a)}</text>
        <text x="${R - 28}" y="${y}" font-size="22" font-weight="700" fill="${FG}" text-anchor="end">${esc(b)}</text>`;
    }).join("")}`,
    o.footer,
  );
}

// ── Then and now ───────────────────────────────────────────────────

export function dumbbellCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  rows: { label: string; sub?: string; from: number; to: number; lead?: boolean }[];
  fromLabel: string;
  toLabel: string;
  show: (v: number) => string;
  /** The gap between grid lines, in the data's units (default 0.1, for shares). */
  step?: number;
  footer: string;
}) {
  const hue = HUE.violet;
  const step = o.step ?? 0.1;
  const rowH = Math.min(56, Math.floor(400 / o.rows.length));
  const top = 190;
  const x0 = 400;
  const x1 = R - 80;
  const all = o.rows.flatMap((r) => [r.from, r.to]);
  const lo = Math.floor(Math.min(...all) / step + 1e-9) * step;
  const hi = Math.ceil(Math.max(...all) / step - 1e-9) * step;
  const x = (v: number) => x0 + ((x1 - x0) * (v - lo)) / (hi - lo);
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += step) ticks.push(+v.toFixed(2));
  const bottom = top + rowH * o.rows.length;
  const rows = o.rows.map((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    const a = x(r.from);
    const b = x(r.to);
    return `<text x="${L}" y="${cy + 7}" font-size="${r.lead ? 25 : 21}" font-weight="${r.lead ? 700 : 500}" fill="${FG}">${esc(clip(r.label, 20))}</text>
      ${r.sub ? `<text x="${x0 - 30}" y="${cy + 6}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(r.sub)}</text>` : ""}
      <line x1="${a.toFixed(1)}" x2="${b.toFixed(1)}" y1="${cy}" y2="${cy}" stroke="${hue}" stroke-width="${r.lead ? 7 : 5}" opacity="${r.lead ? 0.75 : 0.4}" stroke-linecap="round"/>
      <circle cx="${a.toFixed(1)}" cy="${cy}" r="9" fill="${QUIET}" stroke="${BG}" stroke-width="2"/>
      <circle cx="${b.toFixed(1)}" cy="${cy}" r="${r.lead ? 13 : 10}" fill="${hue}" stroke="${BG}" stroke-width="2"/>
      <text x="${(b + 20).toFixed(1)}" y="${cy + 7}" font-size="${r.lead ? 24 : 19}" font-weight="700" fill="${FG}">${o.show(r.to)}</text>
      ${r.lead ? `<text x="${(a - 18).toFixed(1)}" y="${cy + 6}" font-size="19" fill="${MUTED}" text-anchor="end">${o.show(r.from)}</text>` : ""}`;
  });
  return frame(
    `${head(o, hue)}
    ${key(x0, 160, QUIET, o.fromLabel)}
    ${key(x0 + 50 + o.fromLabel.length * 9, 160, hue, o.toLabel)}
    ${ticks.map((v) => `<line x1="${x(v).toFixed(1)}" x2="${x(v).toFixed(1)}" y1="${top - 6}" y2="${bottom + 6}" stroke="${RULE}"/><text x="${x(v).toFixed(1)}" y="${bottom + 30}" font-size="16" fill="${MUTED}" text-anchor="middle">${o.show(v)}</text>`).join("")}
    ${rows.join("\n")}`,
    o.footer,
  );
}

// ── A whole in parts ───────────────────────────────────────────────

export function stackedCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  rows: { label: string; sub?: string; parts: [number, number, number]; lead?: boolean }[];
  partLabels: [string, string, string];
  show: (v: number) => string;
  footer: string;
}) {
  const hues = [HUE.blue, QUIET, HUE.red];
  const rowH = Math.min(56, Math.floor(430 / o.rows.length));
  const top = 186;
  const x0 = 430;
  const x1 = R - 96;
  const gap = 2;
  const rows = o.rows.map((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    const h = Math.min(24, rowH - 22) + (r.lead ? 6 : 0);
    let at = x0;
    const sum = r.parts[0] + r.parts[1] + r.parts[2];
    const segs = r.parts.map((p, k) => {
      const w = ((x1 - x0) * p) / sum;
      const s = w > gap ? `<rect x="${at.toFixed(1)}" y="${cy - h / 2}" width="${(w - gap).toFixed(1)}" height="${h}" rx="3" fill="${hues[k]}" opacity="${r.lead || k !== 0 ? 1 : 0.78}"/>` : "";
      at += w;
      return s;
    });
    return `<text x="${L}" y="${cy + 7}" font-size="${r.lead ? 25 : 21}" font-weight="${r.lead ? 700 : 500}" fill="${FG}">${esc(clip(r.label, 18))}</text>
      ${r.sub ? `<text x="${x0 - 22}" y="${cy + 6}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(r.sub)}</text>` : ""}
      ${segs.join("")}
      <text x="${R}" y="${cy + 8}" font-size="${r.lead ? 27 : 21}" font-weight="700" fill="${FG}" text-anchor="end">${o.show(r.parts[0] / sum)}</text>`;
  });
  let kx = x0;
  const keys = o.partLabels.map((label, k) => {
    const s = `<rect x="${kx}" y="146" width="18" height="14" rx="3" fill="${hues[k]}"/><text x="${kx + 26}" y="159" font-size="17" fill="${MUTED}">${esc(label)}</text>`;
    kx += 60 + label.length * 9;
    return s;
  });
  return frame(
    `${head(o, HUE.blue)}
    ${keys.join("")}
    <text x="${R}" y="159" font-size="15" font-weight="700" letter-spacing="1.5" fill="${MUTED}" text-anchor="end">${esc(o.partLabels[0].toUpperCase())}</text>
    ${rows.join("\n")}`,
    o.footer,
  );
}

// ── A player's season, game by game ────────────────────────────────

/** One column per game, one of them marked: a night against the rest of a season. */
export function columnsCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  games: { label: string; value: number; lead?: boolean }[];
  reference?: { value: number; label: string };
  show?: (v: number) => string;
  /** A line under the column labels, naming what they are. */
  xLabel?: string;
  footer: string;
}) {
  const hue = HUE.orange;
  const y0 = 190;
  const y1 = 560;
  const top = Math.max(...o.games.map((g) => g.value), 1);
  const y = (v: number) => y1 - ((y1 - y0) * v) / top;
  const slot = (R - L) / o.games.length;
  const w = Math.min(64, slot - 12);
  const cols = o.games.map((g, i) => {
    const cx = L + slot * i + slot / 2;
    const h = Math.max(2, y1 - y(g.value));
    return `<path d="M ${cx - w / 2} ${y1} V ${y1 - h + Math.min(4, h)} q 0 -${Math.min(4, h)} ${Math.min(4, h)} -${Math.min(4, h)} H ${cx + w / 2 - Math.min(4, h)} q ${Math.min(4, h)} 0 ${Math.min(4, h)} ${Math.min(4, h)} V ${y1} Z" fill="${g.lead ? hue : QUIET}"/>
      <text x="${cx}" y="${y1 - h - 10}" font-size="${g.lead ? 30 : 19}" font-weight="700" fill="${g.lead ? FG : MUTED}" text-anchor="middle">${o.show ? o.show(g.value) : g.value}</text>
      <text x="${cx}" y="${y1 + 24}" font-size="${slot < 70 ? 12 : 14}" font-weight="${g.lead ? 700 : 400}" fill="${g.lead ? FG : MUTED}" text-anchor="middle">${esc(clip(g.label, Math.max(5, Math.floor(slot / 10))))}</text>`;
  });
  const ref = o.reference
    ? `<line x1="${L}" x2="${R}" y1="${y(o.reference.value).toFixed(1)}" y2="${y(o.reference.value).toFixed(1)}" stroke="${MUTED}" stroke-width="1.5" stroke-dasharray="5 6"/>
       ${o.reference.label ? `<text x="${L}" y="${(y(o.reference.value) - 9).toFixed(1)}" font-size="16" font-weight="700" fill="${FG}" stroke="${BG}" stroke-width="5" paint-order="stroke">${esc(o.reference.label)}</text>` : ""}`
    : "";
  return frame(
    `${head(o, hue)}
    <line x1="${L}" x2="${R}" y1="${y1}" y2="${y1}" stroke="${RULE}"/>
    ${cols.join("\n")}
    ${o.xLabel ? `<text x="${(L + R) / 2}" y="${y1 + 50}" font-size="16" fill="${MUTED}" text-anchor="middle">${esc(o.xLabel)}</text>` : ""}
    ${ref}`,
    o.footer,
  );
}

// ── Season-long forms ──────────────────────────────────────────────

const mix = (a: string, b: string, t: number) => {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * Math.max(0, Math.min(1, t))).toString(16).padStart(2, "0")).join("")}`;
};

/** A row of cells per player or team, one cell a game, lit when the game met the mark. */
export function cellsCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  rows: { label: string; sub: string; cells: { text: string; on: boolean }[]; total: string; lead?: boolean }[];
  onLabel: string;
  offLabel: string;
  totalLabel: string;
  footer: string;
}) {
  const hue = HUE.yellow;
  const rowH = Math.min(70, Math.floor(430 / o.rows.length));
  const top = 186 + (430 - rowH * o.rows.length) / 2;
  const x0 = 400;
  const x1 = R - 110;
  const most = Math.max(...o.rows.map((r) => r.cells.length));
  const step = Math.min(58, (x1 - x0) / most);
  const h = Math.min(44, rowH - 14);
  const rows = o.rows.map((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    const cells = r.cells.map((c, k) => {
      const x = x0 + k * step;
      return `<rect x="${x.toFixed(1)}" y="${cy - h / 2}" width="${(step - 4).toFixed(1)}" height="${h}" rx="5" fill="${c.on ? hue : PANEL}" ${c.on ? (r.lead ? "" : `opacity="0.72"`) : `stroke="${RULE}"`}/>
        <text x="${(x + (step - 4) / 2).toFixed(1)}" y="${cy + 6}" font-size="${step < 44 ? 15 : 18}" font-weight="700" fill="${c.on ? BG : MUTED}" text-anchor="middle">${esc(c.text)}</text>`;
    });
    return `<text x="${L}" y="${cy + 1}" font-size="${r.lead ? 24 : 20}" font-weight="${r.lead ? 700 : 500}" fill="${FG}">${esc(clip(r.label, 24))}</text>
      <text x="${L}" y="${cy + 21}" font-size="14" fill="${MUTED}">${esc(r.sub)}</text>
      ${cells.join("")}
      <text x="${R}" y="${cy + 9}" font-size="${r.lead ? 30 : 22}" font-weight="700" fill="${FG}" text-anchor="end">${esc(r.total)}</text>`;
  });
  return frame(
    `${head(o, hue)}
    <rect x="${x0}" y="146" width="18" height="14" rx="3" fill="${hue}"/><text x="${x0 + 26}" y="159" font-size="17" fill="${MUTED}">${esc(o.onLabel)}</text>
    <rect x="${x0 + 60 + o.onLabel.length * 9}" y="146" width="18" height="14" rx="3" fill="${PANEL}" stroke="${RULE}"/><text x="${x0 + 86 + o.onLabel.length * 9}" y="159" font-size="17" fill="${MUTED}">${esc(o.offLabel)}</text>
    <text x="${R}" y="159" font-size="15" font-weight="700" letter-spacing="1.5" fill="${MUTED}" text-anchor="end">${esc(o.totalLabel.toUpperCase())}</text>
    ${rows.join("\n")}`,
    o.footer,
  );
}

/** Many thin columns, each split in two: a quantity across the minutes of a game. */
export function minutesCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  /** One per column: the two parts, bottom first. */
  columns: [number, number][];
  partLabels: [string, string];
  /** Columns to label with their total, by index. */
  name: number[];
  /** Labels under the axis: column index (may be fractional) and text. */
  axis: { at: number; label: string }[];
  note?: string;
  footer: string;
}) {
  const hues = [HUE.blue, HUE.orange];
  const x0 = L + 44;
  const y0 = 196;
  const y1 = 566;
  const totals = o.columns.map((c) => c[0] + c[1]);
  const top = Math.ceil(Math.max(...totals));
  const y = (v: number) => y1 - ((y1 - y0) * v) / top;
  const slot = (R - x0) / o.columns.length;
  const w = slot - 4;
  const cols = o.columns.map((c, i) => {
    const x = x0 + i * slot + 2;
    const named = o.name.includes(i);
    return `<rect x="${x.toFixed(1)}" y="${y(c[0]).toFixed(1)}" width="${w.toFixed(1)}" height="${(y1 - y(c[0])).toFixed(1)}" fill="${hues[0]}" opacity="${named ? 1 : 0.6}"/>
      <rect x="${x.toFixed(1)}" y="${y(c[0] + c[1]).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(0, y(c[0]) - y(c[0] + c[1]) - 2).toFixed(1)}" rx="2" fill="${hues[1]}" opacity="${named ? 1 : 0.7}"/>
      ${named ? `<text x="${(x + w / 2).toFixed(1)}" y="${(y(c[0] + c[1]) - 10).toFixed(1)}" font-size="24" font-weight="700" fill="${FG}" text-anchor="${i > o.columns.length - 3 ? "end" : "middle"}" ${i > o.columns.length - 3 ? `dx="${(w / 2).toFixed(1)}"` : ""}>${totals[i].toFixed(2)}</text>` : ""}`;
  });
  const ticks = [];
  for (let v = 1; v <= top; v++) ticks.push(v);
  return frame(
    `${head(o, hues[0])}
    <rect x="${x0}" y="146" width="18" height="14" rx="3" fill="${hues[0]}"/><text x="${x0 + 26}" y="159" font-size="17" fill="${MUTED}">${esc(o.partLabels[0])}</text>
    <rect x="${x0 + 60 + o.partLabels[0].length * 9}" y="146" width="18" height="14" rx="3" fill="${hues[1]}"/><text x="${x0 + 86 + o.partLabels[0].length * 9}" y="159" font-size="17" fill="${MUTED}">${esc(o.partLabels[1])}</text>
    ${ticks.map((v) => `<line x1="${x0}" x2="${R}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${RULE}"/><text x="${x0 - 12}" y="${(y(v) + 5).toFixed(1)}" font-size="15" fill="${MUTED}" text-anchor="end">${v}</text>`).join("")}
    ${cols.join("\n")}
    <line x1="${x0}" x2="${R}" y1="${y1}" y2="${y1}" stroke="${MUTED}" stroke-width="1.5"/>
    ${o.axis.map((a) => `<text x="${(x0 + a.at * slot).toFixed(1)}" y="${y1 + 26}" font-size="15" fill="${MUTED}" text-anchor="${a.at <= 0 ? "start" : a.at >= o.columns.length ? "end" : "middle"}">${esc(a.label)}</text>`).join("")}
    ${o.note ? `<text x="${x0 + 14}" y="${y0 + 36}" font-size="19" fill="${FG}">${esc(o.note)}</text>` : ""}`,
    o.footer,
  );
}

/** One series picked out against the rest: a trend across a season's games. */
export function lineCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  /** y per game, in order. The lead series is drawn in colour with its end values named. */
  series: { label: string; values: number[]; lead?: boolean }[];
  reference?: { value: number; label: string };
  show: (v: number) => string;
  xLabel: string;
  leadLabel: string;
  restLabel: string;
  footer: string;
}) {
  const hue = HUE.magenta;
  const x0 = L + 64;
  const x1 = R - 150;
  const y0 = 186;
  const y1 = 566;
  const all = o.series.flatMap((s) => s.values);
  const span = Math.max(...all) - Math.min(...all);
  const unit = span > 0.5 ? 5 : 0.05;
  const lo = Math.floor(Math.min(...all) / unit) * unit;
  const hi = Math.ceil(Math.max(...all) / unit) * unit;
  const n = Math.max(...o.series.map((s) => s.values.length));
  const x = (i: number) => x0 + ((x1 - x0) * i) / (n - 1);
  const y = (v: number) => y1 - ((y1 - y0) * (v - lo)) / (hi - lo);
  const path = (v: number[]) => v.map((p, i) => `${i ? "L" : "M"} ${x(i).toFixed(1)} ${y(p).toFixed(1)}`).join(" ");
  const ticks: number[] = [];
  for (let v = lo; v <= hi + 1e-9; v += unit * (Math.round((hi - lo) / unit) > 8 ? 2 : 1)) ticks.push(+v.toFixed(3));
  const lead = o.series.find((s) => s.lead)!;
  const last = lead.values.length - 1;
  return frame(
    `${head(o, hue)}
    <line x1="${x0}" x2="${x0 + 34}" y1="153" y2="153" stroke="${hue}" stroke-width="4" stroke-linecap="round"/><text x="${x0 + 44}" y="159" font-size="17" fill="${MUTED}">${esc(o.leadLabel)}</text>
    <line x1="${x0 + 70 + o.leadLabel.length * 9}" x2="${x0 + 104 + o.leadLabel.length * 9}" y1="153" y2="153" stroke="${QUIET}" stroke-width="2"/><text x="${x0 + 114 + o.leadLabel.length * 9}" y="159" font-size="17" fill="${MUTED}">${esc(o.restLabel)}</text>
    ${ticks.map((v) => `<line x1="${x0}" x2="${x1}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${RULE}"/><text x="${x0 - 12}" y="${(y(v) + 5).toFixed(1)}" font-size="15" fill="${MUTED}" text-anchor="end">${o.show(v)}</text>`).join("")}
    ${o.series.filter((s) => !s.lead).map((s) => `<path d="${path(s.values)}" fill="none" stroke="${QUIET}" stroke-width="1.5" opacity="0.5" stroke-linejoin="round"/>`).join("")}
    ${o.reference ? `<line x1="${x0}" x2="${x1}" y1="${y(o.reference.value).toFixed(1)}" y2="${y(o.reference.value).toFixed(1)}" stroke="${FG}" stroke-width="1.5" stroke-dasharray="5 6"/><text x="${x1 + 12}" y="${(y(o.reference.value) + 5).toFixed(1)}" font-size="15" fill="${MUTED}">${esc(o.reference.label)}</text>` : ""}
    <path d="${path(lead.values)}" fill="none" stroke="${hue}" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/>
    ${lead.values.map((v, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(v).toFixed(1)}" r="${i === 0 || i === last ? 8 : 5}" fill="${hue}" stroke="${BG}" stroke-width="2"/>`).join("")}
    <text x="${(x(0) + 4).toFixed(1)}" y="${(y(lead.values[0]) + (lead.values[0] < lead.values[last] ? 32 : -18)).toFixed(1)}" font-size="22" font-weight="700" fill="${FG}">${o.show(lead.values[0])}</text>
    <text x="${(x(last) + 16).toFixed(1)}" y="${(y(lead.values[last]) + 2).toFixed(1)}" font-size="28" font-weight="700" fill="${FG}">${o.show(lead.values[last])}</text>
    <text x="${(x(last) + 16).toFixed(1)}" y="${(y(lead.values[last]) + 24).toFixed(1)}" font-size="16" fill="${MUTED}">${esc(lead.label)}</text>
    <text x="${x0}" y="${y1 + 26}" font-size="15" fill="${MUTED}">${esc(o.xLabel)} 1</text>
    <text x="${x1}" y="${y1 + 26}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(o.xLabel)} ${n}</text>`,
    o.footer,
  );
}

/** Two columns joined by a line per team: where each stood before and after. */
export function slopeCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  rows: { label: string; from: number; to: number; lead?: boolean; name?: boolean }[];
  fromLabel: string;
  toLabel: string;
  show: (v: number) => string;
  footer: string;
}) {
  const up = HUE.aqua;
  const down = HUE.red;
  const xa = 190;
  const xb = 660;
  const y0 = 196;
  const y1 = 590;
  const all = o.rows.flatMap((r) => [r.from, r.to]);
  const lo = Math.floor(Math.min(...all) / 5) * 5;
  const hi = Math.ceil(Math.max(...all) / 5) * 5;
  const y = (v: number) => y1 - ((y1 - y0) * (v - lo)) / (hi - lo);
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 5) ticks.push(v);
  // Named rows get a label on the right, nudged apart so they never overlap.
  const named = o.rows.filter((r) => r.lead || r.name).sort((a, b) => b.to - a.to).map((r) => ({ r, ly: y(r.to) }));
  for (let i = 1; i < named.length; i++) if (named[i].ly - named[i - 1].ly < 34) named[i].ly = named[i - 1].ly + 34;
  const lines = [...o.rows].sort((a, b) => Number(!!a.lead || !!a.name) - Number(!!b.lead || !!b.name)).map((r) => {
    const strong = r.lead || r.name;
    const c = r.to >= r.from ? up : down;
    return `<line x1="${xa}" x2="${xb}" y1="${y(r.from).toFixed(1)}" y2="${y(r.to).toFixed(1)}" stroke="${strong ? c : QUIET}" stroke-width="${r.lead ? 5 : strong ? 3 : 1.2}" opacity="${strong ? 1 : 0.45}" stroke-linecap="round"/>
      ${strong ? `<circle cx="${xa}" cy="${y(r.from).toFixed(1)}" r="${r.lead ? 8 : 6}" fill="${c}" stroke="${BG}" stroke-width="2"/><circle cx="${xb}" cy="${y(r.to).toFixed(1)}" r="${r.lead ? 8 : 6}" fill="${c}" stroke="${BG}" stroke-width="2"/>` : ""}`;
  });
  const labels = named.map(({ r, ly }) => `<line x1="${xb + 10}" x2="${xb + 30}" y1="${y(r.to).toFixed(1)}" y2="${(ly).toFixed(1)}" stroke="${RULE}"/>
    <text x="${xb + 38}" y="${(ly + 7).toFixed(1)}" font-size="${r.lead ? 24 : 19}" font-weight="${r.lead ? 700 : 500}" fill="${FG}">${esc(r.label)}</text>
    <text x="${R}" y="${(ly + 7).toFixed(1)}" font-size="${r.lead ? 22 : 17}" font-weight="${r.lead ? 700 : 400}" fill="${r.lead ? FG : MUTED}" text-anchor="end">${o.show(r.from)} → ${o.show(r.to)}</text>`);
  return frame(
    `${head(o, up)}
    ${key(L, 160, up, "Better after halftime")}
    ${key(L + 250, 160, down, "Worse after halftime")}
    ${ticks.map((v) => `<line x1="${xa - 40}" x2="${xb + 4}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}" stroke="${v === 0 ? MUTED : RULE}" ${v === 0 ? `stroke-width="1.5"` : ""}/><text x="${xa - 52}" y="${(y(v) + 5).toFixed(1)}" font-size="15" fill="${MUTED}" text-anchor="end">${o.show(v)}</text>`).join("")}
    <text x="${xa}" y="${y0 - 16}" font-size="17" font-weight="700" fill="${FG}" text-anchor="middle">${esc(o.fromLabel)}</text>
    <text x="${xb}" y="${y0 - 16}" font-size="17" font-weight="700" fill="${FG}" text-anchor="middle">${esc(o.toLabel)}</text>
    <line x1="${xa}" x2="${xa}" y1="${y0}" y2="${y1}" stroke="${RULE}"/><line x1="${xb}" x2="${xb}" y1="${y0}" y2="${y1}" stroke="${RULE}"/>
    ${lines.join("\n")}
    ${labels.join("\n")}`,
    o.footer,
  );
}

/** A grid of values, blue above zero and orange below, grey at level. */
export function heatCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  columns: string[];
  /** A heading over a run of columns, e.g. the two halves. */
  groups: { label: string; span: number }[];
  rows: { label: string; sub?: string; values: number[] }[];
  /** The cell to ring: row and column. */
  mark: [number, number];
  show: (v: number) => string;
  footer: string;
}) {
  const x0 = 290;
  const y0 = 200;
  const rowH = Math.min(46, Math.floor(400 / o.rows.length));
  const colW = (R - x0) / o.columns.length;
  const peak = Math.max(...o.rows.flatMap((r) => r.values.map(Math.abs)));
  const fill = (v: number) => mix("#3A332D", v >= 0 ? HUE.blue : HUE.orange, Math.abs(v) / peak);
  let gx = x0;
  const groups = o.groups.map((g) => {
    const s = `<text x="${(gx + (g.span * colW) / 2).toFixed(1)}" y="${y0 - 40}" font-size="16" font-weight="700" letter-spacing="1.5" fill="${MUTED}" text-anchor="middle">${esc(g.label.toUpperCase())}</text>
      <line x1="${(gx + 4).toFixed(1)}" x2="${(gx + g.span * colW - 6).toFixed(1)}" y1="${y0 - 32}" y2="${y0 - 32}" stroke="${RULE}"/>`;
    gx += g.span * colW;
    return s;
  });
  const rows = o.rows.map((r, i) => {
    const yy = y0 + i * rowH;
    return `<text x="${L}" y="${yy + rowH / 2 + 6}" font-size="20" font-weight="${i === o.mark[0] ? 700 : 500}" fill="${FG}">${esc(clip(r.label, 16))}</text>
      ${r.sub ? `<text x="${x0 - 14}" y="${yy + rowH / 2 + 5}" font-size="14" fill="${MUTED}" text-anchor="end">${esc(r.sub)}</text>` : ""}
      ${r.values.map((v, k) => `<rect x="${(x0 + k * colW).toFixed(1)}" y="${yy}" width="${(colW - 2).toFixed(1)}" height="${rowH - 2}" rx="4" fill="${fill(v)}"/>
        <text x="${(x0 + k * colW + (colW - 2) / 2).toFixed(1)}" y="${yy + rowH / 2 + 5}" font-size="16" font-weight="${Math.abs(v) / peak > 0.6 ? 700 : 500}" fill="${Math.abs(v) / peak > 0.55 ? BG : FG}" text-anchor="middle">${o.show(v)}</text>`).join("")}`;
  });
  const [mr, mc] = o.mark;
  return frame(
    `${head(o, HUE.blue)}
    <rect x="${L}" y="146" width="18" height="14" rx="3" fill="${HUE.blue}"/><text x="${L + 26}" y="159" font-size="17" fill="${MUTED}">Outscores opponents</text>
    <rect x="${L + 220}" y="146" width="18" height="14" rx="3" fill="${HUE.orange}"/><text x="${L + 246}" y="159" font-size="17" fill="${MUTED}">Outscored</text>
    ${groups.join("")}
    ${o.columns.map((c, k) => `<text x="${(x0 + k * colW + (colW - 2) / 2).toFixed(1)}" y="${y0 - 10}" font-size="14" fill="${MUTED}" text-anchor="middle">${esc(c)}</text>`).join("")}
    ${rows.join("\n")}
    <rect x="${(x0 + mc * colW - 2).toFixed(1)}" y="${y0 + mr * rowH - 2}" width="${(colW + 2).toFixed(1)}" height="${rowH + 2}" rx="6" fill="none" stroke="${FG}" stroke-width="3"/>`,
    o.footer,
  );
}


// ── The five formats ───────────────────────────────────────────────

/** One tile a game: the opponent, one big number, the result, and a bar for the number's size. */
export function tilesCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  tiles: { top: string; big: string; sub: string; value: number; on: boolean }[];
  onLabel: string;
  offLabel?: string;
  footer: string;
}) {
  const hue = HUE.green;
  const count = o.tiles.length;
  const cols = count <= 8 ? 4 : count <= 10 ? 5 : count <= 12 ? 6 : 7;
  const rows = Math.ceil(count / cols);
  const gap = 12;
  const top = 176;
  const cw = (R - L - gap * (cols - 1)) / cols;
  const ch = (612 - top - gap * (rows - 1)) / rows;
  const most = Math.max(...o.tiles.map((t) => Math.abs(t.value)), 1);
  const cells = o.tiles.map((t, i) => {
    const cx = L + (i % cols) * (cw + gap);
    const cy = top + Math.floor(i / cols) * (ch + gap);
    const bw = ((cw - 28) * Math.abs(t.value)) / most;
    return `<rect x="${cx}" y="${cy}" width="${cw}" height="${ch}" rx="12" fill="${t.on ? mix(PANEL, hue, 0.16 + (0.3 * Math.abs(t.value)) / most) : PANEL}"/>
      <text x="${cx + 14}" y="${cy + 28}" font-size="17" font-weight="700" fill="${FG}">${esc(clip(t.top, Math.floor(cw / 10.5)))}</text>
      <text x="${cx + 14}" y="${cy + ch / 2 + 26}" font-size="${Math.min(64, ch * 0.34)}" font-weight="700" fill="${FG}">${esc(t.big)}</text>
      <text x="${cx + 14}" y="${cy + ch - 30}" font-size="14" fill="${t.on ? FG : MUTED}" opacity="0.85">${esc(t.sub)}</text>
      <rect x="${cx + 14}" y="${cy + ch - 20}" width="${cw - 28}" height="6" rx="3" fill="${BG}" opacity="0.45"/>
      <rect x="${cx + 14}" y="${cy + ch - 20}" width="${Math.max(6, bw).toFixed(1)}" height="6" rx="3" fill="${t.on ? hue : QUIET}"/>`;
  });
  return frame(
    `${head(o, hue)}
    <rect x="${L}" y="143" width="18" height="14" rx="3" fill="${mix(PANEL, hue, 0.4)}"/>
    <text x="${L + 26}" y="156" font-size="17" fill="${MUTED}">${esc(o.onLabel)}</text>
    ${o.offLabel ? `<rect x="${L + 60 + o.onLabel.length * 9}" y="143" width="18" height="14" rx="3" fill="${PANEL}" stroke="${RULE}"/><text x="${L + 86 + o.onLabel.length * 9}" y="156" font-size="17" fill="${MUTED}">${esc(o.offLabel)}</text>` : ""}
    ${cells.join("\n")}`,
    o.footer,
  );
}

/** Ranked horizontal bars, one team picked out, with the Division I average ruled across. */
export function barsCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  rows: { label: string; sub?: string; value: number; lead?: boolean }[];
  reference?: { value: number; label: string };
  show: (v: number) => string;
  /** Where the axis starts (default 0). */
  from?: number;
  hue?: string;
  footer: string;
}) {
  const hue = o.hue ?? HUE.blue;
  const rowH = Math.min(50, Math.floor(424 / o.rows.length));
  const top = 180;
  const x0 = 450;
  const x1 = R - 110;
  const lo = o.from ?? 0;
  const hi = Math.max(...o.rows.map((r) => r.value));
  const x = (v: number) => x0 + ((x1 - x0) * (v - lo)) / (hi - lo);
  const bottom = top + rowH * o.rows.length;
  const rows = o.rows.map((r, i) => {
    const cy = top + i * rowH + rowH / 2;
    const h = Math.min(26, rowH - 14) + (r.lead ? 6 : 0);
    const w = Math.max(4, x(r.value) - x0);
    return `<text x="${L}" y="${cy + 7}" font-size="${r.lead ? 25 : 20}" font-weight="${r.lead ? 700 : 500}" fill="${r.lead ? FG : MUTED}">${i + 1}. ${esc(clip(r.label, 17))}</text>
      ${r.sub ? `<text x="${x0 - 16}" y="${cy + 5}" font-size="14" fill="${MUTED}" text-anchor="end">${esc(r.sub)}</text>` : ""}
      <path d="M ${x0} ${cy - h / 2} H ${x0 + w - 4} q 4 0 4 4 V ${cy + h / 2 - 4} q 0 4 -4 4 H ${x0} Z" fill="${r.lead ? hue : QUIET}"/>
      <text x="${(x0 + w + 12).toFixed(1)}" y="${cy + 8}" font-size="${r.lead ? 28 : 20}" font-weight="700" fill="${r.lead ? FG : MUTED}">${o.show(r.value)}</text>`;
  });
  const ref = o.reference
    ? `<line x1="${x(o.reference.value).toFixed(1)}" x2="${x(o.reference.value).toFixed(1)}" y1="${top - 4}" y2="${bottom + 6}" stroke="${FG}" stroke-width="1.5" stroke-dasharray="4 5"/>
       <text x="${x(o.reference.value).toFixed(1)}" y="${bottom + 26}" font-size="15" font-weight="700" fill="${FG}" text-anchor="middle">${esc(o.reference.label)} ${o.show(o.reference.value)}</text>`
    : "";
  return frame(`${head(o, hue)}\n${rows.join("\n")}\n${ref}`, o.footer);
}

// ── Every game on one plot ─────────────────────────────────────────

/** Each game's margin as its own line on one plot, with a level to clear and each game's peak marked. */
export function overlayCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  games: { label: string; flow: Flow; total: number }[];
  /** The margin every game is measured against. */
  level: { value: number; label: string };
  /** How many peaks to name, highest and lowest. */
  footer: string;
  hue?: string;
}) {
  const hue = o.hue ?? HUE.green;
  const x0 = L + 64;
  const x1 = R - 190;
  const y0 = 170;
  const y1 = 590;
  const all = o.games.flatMap((g) => g.flow.map((p) => p.margin));
  const hi = Math.ceil((Math.max(...all) + 2) / 10) * 10;
  const lo = Math.floor((Math.min(...all, 0) - 2) / 10) * 10;
  const x = (t: number) => x0 + ((x1 - x0) * Math.min(t, 2400)) / 2400;
  const y = (m: number) => y1 - ((y1 - y0) * (m - lo)) / (hi - lo);
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 10) ticks.push(v);
  const peaks = o.games.map((g) => ({ g, p: g.flow.reduce((a, q) => (q.margin > a.margin ? q : a), g.flow[0]) })).sort((a, b) => b.p.margin - a.p.margin);
  // Peak names go down the right edge in order, joined to their dots.
  const slot = (y1 - y0 - 10) / Math.max(peaks.length, 1);
  return frame(
    `${head(o, hue)}
    <rect x="${x0}" y="${y(hi)}" width="${x1 - x0}" height="${y(o.level.value) - y(hi)}" fill="${hue}" opacity="0.09"/>
    ${ticks.map((v) => `<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="${v === 0 ? MUTED : RULE}" stroke-width="${v === 0 ? 1.5 : 1}"/><text x="${x0 - 12}" y="${y(v) + 5}" font-size="15" fill="${MUTED}" text-anchor="end">${v === 0 ? "Tied" : v > 0 ? `+${v}` : `−${-v}`}</text>`).join("")}
    <line x1="${x(1200)}" x2="${x(1200)}" y1="${y0}" y2="${y1}" stroke="${RULE}"/>
    ${o.games.map((g) => `<path d="${stepPath(g.flow.filter((p) => p.t <= 2400), 2400, x, y)}" fill="none" stroke="${hue}" stroke-width="2" stroke-linejoin="round" opacity="0.62"/>`).join("")}
    <line x1="${x0}" x2="${x1}" y1="${y(o.level.value)}" y2="${y(o.level.value)}" stroke="${FG}" stroke-width="2" stroke-dasharray="7 6"/>
    <text x="${x0 + 10}" y="${y(o.level.value) - 9}" font-size="17" font-weight="700" fill="${FG}" paint-order="stroke" stroke="${BG}" stroke-width="5">${esc(o.level.label)}</text>
    ${peaks.map(({ g, p }, i) => {
      const ly = y0 + 16 + i * slot;
      const px = x(p.t);
      const py = y(p.margin);
      return `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="6" fill="${FG}" stroke="${BG}" stroke-width="2"/>
        <text x="${x1 + 20}" y="${ly}" font-size="16" fill="${FG}"><tspan font-weight="700">+${p.margin}</tspan> ${esc(clip(g.label, 15))}</text>`;
    }).join("")}
    <text x="${x0}" y="${y1 + 24}" font-size="15" fill="${MUTED}">Tip</text>
    <text x="${x(1200)}" y="${y1 + 24}" font-size="15" fill="${MUTED}" text-anchor="middle">Half</text>
    <text x="${x1}" y="${y1 + 24}" font-size="15" fill="${MUTED}" text-anchor="end">Final</text>
    <text x="${x1 + 20}" y="${y0 - 8}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">BIGGEST LEAD</text>`,
    o.footer,
  );
}

// ── Two measures, every team ───────────────────────────────────────

export function scatterCard(o: {
  tag?: string;
  title: string;
  subtitle: string;
  points: { label: string; x: number; y: number; lead?: boolean; name?: boolean }[];
  xLabel: string;
  yLabel: string;
  /** Averages to rule off on each axis. */
  cross: { x: number; y: number; label: string };
  show: (v: number) => string;
  footer: string;
  hue?: string;
}) {
  const hue = o.hue ?? HUE.red;
  const x0 = L + 70;
  const x1 = R - 30;
  const y0 = 150;
  const y1 = 568;
  const xs = o.points.map((p) => p.x);
  const ys = o.points.map((p) => p.y);
  const pad = (a: number, b: number) => (b - a) * 0.07;
  const xl = Math.min(...xs) - pad(Math.min(...xs), Math.max(...xs));
  const xh = Math.max(...xs) + pad(Math.min(...xs), Math.max(...xs));
  const yl = Math.min(...ys) - pad(Math.min(...ys), Math.max(...ys));
  const yh = Math.max(...ys) + pad(Math.min(...ys), Math.max(...ys));
  const x = (v: number) => x0 + ((x1 - x0) * (v - xl)) / (xh - xl);
  const y = (v: number) => y1 - ((y1 - y0) * (v - yl)) / (yh - yl);
  const ticks = (a: number, b: number) => {
    const step = b - a > 0.5 ? 0.2 : b - a > 0.25 ? 0.1 : 0.05;
    const out: number[] = [];
    for (let v = Math.ceil(a / step) * step; v <= b + 1e-9; v += step) out.push(Number(v.toFixed(4)));
    return out;
  };
  const named = o.points.filter((p) => p.name || p.lead);
  const placed: { x: number; y: number; w: number }[] = [];
  const labels = named.sort((a, b) => Number(b.lead ?? false) - Number(a.lead ?? false)).map((p) => {
    const size = p.lead ? 24 : 17;
    const w = p.label.length * size * 0.6;
    const px = x(p.x);
    const py = y(p.y);
    // Try left of the dot first (the lead sits at the right edge), then other sides.
    const gap = p.lead ? 26 : 14;
    const tries = [
      { x: px - gap - w, y: py + 6 }, { x: px + gap, y: py + 6 }, { x: px - w / 2, y: py - gap - 4 }, { x: px - w / 2, y: py + gap + 16 },
      { x: px - gap - w, y: py - 16 }, { x: px + gap, y: py - 16 }, { x: px - gap - w, y: py + 28 }, { x: px + gap, y: py + 28 },
      { x: px - gap - w - 30, y: py - 34 }, { x: px - gap - w - 30, y: py + 44 }, { x: px + gap + 20, y: py + 44 }, { x: px - w - 60, y: py + 6 },
    ];
    // A label keeps clear of other labels and of every named dot but its own.
    const dots = named.filter((q) => q !== p).map((q) => ({ x: x(q.x), y: y(q.y) }));
    const fits = (t: { x: number; y: number }) =>
      t.x >= x0 + 4 && t.x + w <= x1 + 26 && t.y - size >= y0 - 6 && t.y <= y1 - 4 &&
      !placed.some((q) => t.x < q.x + q.w + 6 && q.x < t.x + w + 6 && Math.abs(t.y - q.y) < 24) &&
      !dots.some((d) => d.x > t.x - 10 && d.x < t.x + w + 10 && d.y > t.y - size - 6 && d.y < t.y + 10);
    const at = tries.find(fits);
    if (!at) return "";
    placed.push({ ...at, w });
    return `<line x1="${x(p.x).toFixed(1)}" y1="${y(p.y).toFixed(1)}" x2="${(at.x + w / 2 < px ? at.x + w + 3 : at.x - 3).toFixed(1)}" y2="${(at.y - size / 3).toFixed(1)}" stroke="${MUTED}" stroke-width="1"/>
      <text x="${at.x.toFixed(1)}" y="${at.y.toFixed(1)}" font-size="${size}" font-weight="${p.lead ? 700 : 500}" fill="${FG}" paint-order="stroke" stroke="${BG}" stroke-width="5">${esc(p.label)}</text>`;
  });
  return frame(
    `${head(o, hue)}
    ${ticks(xl, xh).map((v) => `<line x1="${x(v)}" x2="${x(v)}" y1="${y0}" y2="${y1}" stroke="${RULE}"/><text x="${x(v)}" y="${y1 + 22}" font-size="15" fill="${MUTED}" text-anchor="middle">${o.show(v)}</text>`).join("")}
    ${ticks(yl, yh).map((v) => `<line x1="${x0}" x2="${x1}" y1="${y(v)}" y2="${y(v)}" stroke="${RULE}"/><text x="${x0 - 10}" y="${y(v) + 5}" font-size="15" fill="${MUTED}" text-anchor="end">${o.show(v)}</text>`).join("")}
    <line x1="${x(o.cross.x)}" x2="${x(o.cross.x)}" y1="${y0}" y2="${y1}" stroke="${MUTED}" stroke-dasharray="5 5"/>
    <line x1="${x0}" x2="${x1}" y1="${y(o.cross.y)}" y2="${y(o.cross.y)}" stroke="${MUTED}" stroke-dasharray="5 5"/>
    <text x="${x(o.cross.x) + 8}" y="${y0 + 16}" font-size="15" fill="${MUTED}">${esc(o.cross.label)}</text>
    ${o.points.filter((p) => !p.lead && !p.name).map((p) => `<circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="5.5" fill="${QUIET}" opacity="0.75"/>`).join("")}
    ${o.points.filter((p) => p.name && !p.lead).map((p) => `<circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="7" fill="#A89A8A" stroke="${BG}" stroke-width="2"/>`).join("")}
    ${o.points.filter((p) => p.lead).map((p) => `<circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="20" fill="${hue}" opacity="0.22"/><circle cx="${x(p.x).toFixed(1)}" cy="${y(p.y).toFixed(1)}" r="10" fill="${hue}" stroke="${BG}" stroke-width="2"/>`).join("")}
    ${labels.join("")}
    <text x="${(x0 + x1) / 2}" y="${y1 + 48}" font-size="17" font-weight="700" fill="${FG}" text-anchor="middle">${esc(o.xLabel)} →</text>
    <text transform="translate(${L + 8}, ${(y0 + y1) / 2}) rotate(-90)" font-size="17" font-weight="700" fill="${FG}" text-anchor="middle">${esc(o.yLabel)} →</text>`,
    o.footer,
  );
}

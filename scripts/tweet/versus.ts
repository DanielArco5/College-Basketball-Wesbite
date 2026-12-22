/**
 * The Verdict: two teams in the day's biggest game or storyline, side by
 * side, and a pick.
 *
 * One 16:9 image, not two: X crops a pair of images to tall halves in
 * the timeline, which cut the charts and the team names off. Here both
 * charts, both names and both numbers sit inside one frame.
 *
 * Each team gets its season shot chart (zones colored by FG% against
 * the Division I average from the same spots) and two numbers, 0 to 100
 * with 50 the Division I average: Looks, the quality of the shots it
 * takes, and Makes, its scoring beyond what those shots are worth.
 *
 * By hand only: which two teams, and when, is a call about the day's
 * news. Everything is read from the export (data/<season>/), so run it
 * after `npm run export-data`.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  ABOVE_BREAK,
  HOOP,
  LOW_SAMPLE_SHOTS,
  VIEW_H,
  VIEW_W,
  chartZone,
  zoneColor,
  type Zone,
} from "../../lib/court";
import { BG, FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark, pct } from "./render";
import { ARC_R, CORNER_W, courtLines, zoneShapes } from "./team-chart";
import { SITE_URL } from "./x";

const LINE = "#16110D";
const PICK = "#F29A30";
const GAP = 88;
const COURT_Y = 166;

type ZoneRow = { zone: Zone; attempts: number; makes: number; league_fg_pct: number };
type Side = {
  id: number;
  school: string;
  color: string | null;
  record: string;
  wins: number;
  losses: number;
  rk: number;
  looks: number;
  makes: number;
  zones: Map<Zone, ZoneRow>;
  shots: number;
  /** Possessions a game and shot shares, each with its Division I rank (1 = most). */
  tend?: Record<string, [number, number]>;
};

export type VersusPost = { text: string; svgs: string[]; summary: string; slug: string };

export function versusPost(
  season: number,
  o: { a: string; b: string; pick?: string; status?: string; caption?: string; detail?: boolean },
): VersusPost | { skip: string } {
  const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), "data", String(season), f), "utf8"));
  const rated = read("ratings.json").formula.rows as {
    team_id: number; school: string; wins: number; losses: number; rk: number; color?: string | null;
  }[];
  const quality = read("quality.json").teams as {
    team_id: number;
    offense: { qualityRating: number; makingRating: number };
  }[];
  const asOf = new Date(read("meta.json").generatedAt as string).toLocaleDateString("en-US", {
    month: "long", day: "numeric", timeZone: "America/New_York",
  });

  // --detail: pace and shot mix under each chart, in place of Looks and Makes, and no pick.
  const tendTeams = o.detail ? (read("tend.json").teams as Record<string, { v: Record<string, [number, number] | undefined> }>) : null;
  const ranked = (id: number) => {
    const out: Record<string, [number, number]> = {};
    for (const k of ["pace", "rim", "mid", "three", "oppRim", "oppMid", "oppThree"]) {
      const mine = tendTeams![id]?.v[k]?.[0];
      if (mine == null) continue;
      out[k] = [mine, 1 + Object.values(tendTeams!).filter((t) => (t.v[k]?.[0] ?? -1) > mine).length];
    }
    return out;
  };
  const side = (name: string): Side | string => {
    const r = rated.find((t) => t.school.toLowerCase() === name.toLowerCase());
    if (!r) return `no rated team named "${name}"`;
    const q = quality.find((t) => t.team_id === r.team_id)?.offense;
    if (!q) return `${r.school} has no shot-quality rating yet`;
    const rows = read(`zones/team-${r.team_id}.json`).offense as ZoneRow[];
    return {
      id: r.team_id,
      school: r.school,
      color: r.color ?? null,
      record: `${r.wins}-${r.losses}`,
      wins: r.wins,
      losses: r.losses,
      rk: r.rk,
      looks: Math.round(q.qualityRating),
      makes: Math.round(q.makingRating),
      zones: new Map(rows.map((z) => [z.zone, z])),
      shots: rows.reduce((n, z) => n + z.attempts, 0),
      tend: tendTeams ? ranked(r.team_id) : undefined,
    };
  };
  const a = side(o.a);
  const b = side(o.b);
  if (typeof a === "string") return { skip: a };
  if (typeof b === "string") return { skip: b };
  if (a.id === b.id) return { skip: "that's the same team twice" };

  // The pick: the one named, else the higher of the two in our ratings.
  // --pick none: a preview that ends on a question marks neither side.
  let pick: Side | null = a.rk <= b.rk ? a : b;
  if (o.pick?.toLowerCase() === "none" || o.detail) pick = null;
  else if (o.pick) {
    const named = [a, b].find((s) => s.school.toLowerCase() === o.pick!.toLowerCase());
    if (!named) return { skip: `--pick must be ${a.school} or ${b.school}` };
    pick = named;
  }

  // What the two share. Said only when it's true; otherwise it has to be given.
  const status =
    o.status ??
    (a.losses === 0 && b.losses === 0 && Math.min(a.wins, b.wins) >= 5
      ? "unbeaten"
      : Math.max(a.rk, b.rk) <= 10
        ? "in our top 10"
        : Math.max(a.rk, b.rk) <= 25
          ? "in our top 25"
          : null);
  if (!status && !o.caption) {
    return { skip: `${a.school} and ${b.school} aren't both unbeaten or both in our top 25: say what they share with --status "..."` };
  }

  const numbers = (s: Side) => `${s.school}: ${s.looks} on looks, ${s.makes} on makes.`;
  // A caption written for the occasion replaces the plain one; the link still goes in a reply.
  const text = o.caption ? `${o.caption}\n\n${SITE_URL}/shot-lab/` : [
    `${a.school} (${a.record}) and ${b.school} (${b.record}) are both ${status}, and getting there differently.`,
    "",
    numbers(a),
    numbers(b),
    "",
    `We'd take ${(pick ?? a).school}.`,
    "",
    `${SITE_URL}/shot-lab/`,
  ].join("\n");

  return {
    text,
    svgs: [card(a, b, pick, asOf)],
    slug: `${a.school}-${b.school}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    summary: [a, b]
      .map((s) => `${s.school}: ${s.record}, No. ${s.rk} in our ratings, looks ${s.looks}, makes ${s.makes}, ${s.shots} located shots`)
      .concat(`pick: ${pick ? pick.school : "none"}${o.pick ? "" : " (the higher in our ratings; --pick to change)"}`)
      .join("\n"),
  };
}

const TEAMS = 365;
const nth = (n: number) => (n % 100 >= 11 && n % 100 <= 13 ? `${n}th` : `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`);
const place = (rank: number) => (rank <= TEAMS / 2 ? `${nth(rank)} most` : `${nth(TEAMS + 1 - rank)} fewest`);

/** Two rows of three: what the offense takes, and what the defense allows. */
function detailPanel(s: Side, x: number, y: number, h: number) {
  const t = s.tend!;
  const row = (ry: number, tag: string, keys: [string, string][]) => `
    <text x="${x + 20}" y="${ry + 24}" font-size="12" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${tag}</text>
    ${keys.map(([k, label], i) => {
      const cx = x + 96 + i * 136;
      const v = t[k];
      return v ? `<text x="${cx}" y="${ry + 27}" font-size="24" font-weight="700" fill="${FG}">${Math.round(100 * v[0])}%</text>
        <text x="${cx + 56}" y="${ry + 18}" font-size="12" fill="${MUTED}">${label}</text>
        <text x="${cx + 56}" y="${ry + 33}" font-size="12" fill="${MUTED}">${place(v[1])}</text>` : "";
    }).join("")}`;
  return `<rect x="${x}" y="${y}" width="${VIEW_W}" height="${h}" rx="14" fill="${PANEL}"/>
    ${row(y + 12, "TAKES", [["rim", "at the rim"], ["mid", "mid-range"], ["three", "from three"]])}
    <line x1="${x + 20}" x2="${x + VIEW_W - 20}" y1="${y + h / 2}" y2="${y + h / 2}" stroke="${RULE}"/>
    ${row(y + h / 2 + 8, "ALLOWS", [["oppRim", "at the rim"], ["oppMid", "mid-range"], ["oppThree", "from three"]])}`;
}

function card(a: Side, b: Side, pick: Side | null, asOf: string) {
  const defs = `
    <defs>
      <pattern id="low" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="7" stroke="#14100D" stroke-opacity="0.6" stroke-width="2"/>
      </pattern>
      <clipPath id="inside-arc"><circle cx="${HOOP.sx}" cy="${HOOP.sy}" r="${ARC_R}"/></clipPath>
      <clipPath id="between-corners"><rect x="${CORNER_W}" y="0" width="${VIEW_W - 2 * CORNER_W}" height="${VIEW_H}"/></clipPath>
      <clipPath id="court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath>
    </defs>`;
  const body = `
    <text x="56" y="62" font-size="15" font-weight="700" letter-spacing="2.5" fill="${PICK}">${pick ? "THE VERDICT" : "TONIGHT"}</text>
    <text x="56" y="106" font-size="38" font-weight="700" fill="${FG}">${esc(clip(`${a.school} vs ${b.school}`, 44))}</text>
    ${defs}
    ${half(a, 56, "a", pick?.id === a.id)}
    ${half(b, 56 + VIEW_W + GAP, "b", pick?.id === b.id)}
    <text x="${W / 2}" y="${COURT_Y + VIEW_H / 2 + 8}" font-size="22" font-weight="700" fill="${MUTED}" text-anchor="middle">vs</text>`;
  if (a.tend)
    return frame(body, `Charts: offense, FG% by zone against the D1 average. Takes and allows: share of shots, with its rank among ${TEAMS} D1 teams. Through ${asOf}.`);
  return frame(
    body,
    `Offense, through ${asOf}. Zones: FG% against the D1 average. Looks and Makes: 0 to 100, 50 is average. Striped: under ${LOW_SAMPLE_SHOTS} shots.`,
  );
}

/** One team's half of the image: name, chart, two numbers. */
function half(s: Side, x: number, key: string, picked: boolean) {
  const zone = (z: Zone) => {
    const parts = (z === "above_break_3" ? ABOVE_BREAK : [z]).map((p) => s.zones.get(p)).filter((p) => !!p);
    const attempts = parts.reduce((n, p) => n + p.attempts, 0);
    const makes = parts.reduce((n, p) => n + p.makes, 0);
    // Against the D1 rate from the same spots the team shot from.
    const expected = attempts ? parts.reduce((n, p) => n + p.league_fg_pct * p.attempts, 0) / attempts : 0;
    return { attempts, makes, gap: attempts ? makes / attempts - expected : 0 };
  };
  const fill = (z: Zone) => zoneColor(zone(chartZone(z)).gap, "team");
  const low = (z: Zone) => zone(chartZone(z)).attempts < LOW_SAMPLE_SHOTS;
  const label = (z: Zone, lx: number, ly: number, size = 22) => {
    const t = zone(z);
    if (!t.attempts) return "";
    return `
      <text x="${lx}" y="${ly}" font-size="${size}" font-weight="700" fill="${LINE}" text-anchor="middle">${pct(t.makes / t.attempts, 0)}</text>
      <text x="${lx}" y="${ly + size * 0.8}" font-size="${size * 0.62}" font-weight="500" fill="${LINE}" text-anchor="middle">${t.makes}/${t.attempts}</text>`;
  };
  const corner = (z: Zone, lx: number, turn: number) => {
    const t = zone(z);
    if (!t.attempts) return "";
    return `<text transform="translate(${lx} 271) rotate(${turn})" font-size="14" font-weight="700" fill="${LINE}" text-anchor="middle">${pct(t.makes / t.attempts, 0)}  ${t.makes}/${t.attempts}</text>`;
  };
  const rim = zone("restricted_area");
  const accent = onDark(s.color);
  const statY = COURT_Y + VIEW_H + 14;
  const statH = 112;
  const stat = (sx: number, name: string, value: number, note: string) => `
    <text x="${sx}" y="${statY + 30}" font-size="14" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${name}</text>
    <text x="${sx}" y="${statY + 82}" font-size="50" font-weight="700" fill="${FG}">${value}</text>
    <text x="${sx + 78}" y="${statY + 64}" font-size="14" fill="${MUTED}">${note}</text>
    <text x="${sx + 78}" y="${statY + 82}" font-size="14" fill="${MUTED}">out of 100</text>`;
  const nameW = picked ? 17 : 24;
  return `
    <rect x="${x}" y="${COURT_Y - 34}" width="6" height="24" rx="3" fill="${accent}"/>
    <text x="${x + 18}" y="${COURT_Y - 14}" font-size="26" font-weight="700" fill="${FG}">${esc(clip(s.school, nameW))}</text>
    <text x="${x + VIEW_W}" y="${COURT_Y - 14}" font-size="17" fill="${MUTED}" text-anchor="end">${s.tend?.pace ? `${s.record}  ·  ${s.tend.pace[0].toFixed(1)} possessions a game` : `${s.record}  ·  No. ${s.rk} in our ratings`}</text>
    <g transform="translate(${x} ${COURT_Y})">
      <defs><mask id="low-${key}">${zoneShapes((z) => (low(z) ? "#fff" : "#000"))}</mask></defs>
      <g clip-path="url(#court)">
        ${zoneShapes(fill)}
        <rect width="${VIEW_W}" height="${VIEW_H}" fill="url(#low)" mask="url(#low-${key})"/>
        ${courtLines(LINE)}
      </g>
      ${label("above_break_3", 250, 26, 21)}
      ${label("mid_range", 112, 194)}
      ${label("paint_non_ra", 250, 158)}
      <text x="250" y="252" font-size="18" font-weight="700" fill="${LINE}" text-anchor="middle">${rim.attempts ? pct(rim.makes / rim.attempts, 0) : ""}</text>
      ${corner("corner_3_right", 21, -90)}
      ${corner("corner_3_left", VIEW_W - 21, 90)}
    </g>
    ${s.tend ? detailPanel(s, x, statY, statH) : `<rect x="${x}" y="${statY}" width="${VIEW_W}" height="${statH}" rx="14" fill="${PANEL}" ${picked ? `stroke="${PICK}" stroke-width="2"` : ""}/>
    ${stat(x + 24, "LOOKS", s.looks, "shot quality,")}
    <line x1="${x + VIEW_W / 2}" x2="${x + VIEW_W / 2}" y1="${statY + 18}" y2="${statY + statH - 18}" stroke="${RULE}"/>
    ${stat(x + VIEW_W / 2 + 24, "MAKES", s.makes, "shot making,")}`}
    ${
      picked
        ? `<rect x="${x + VIEW_W - 104}" y="${statY - 13}" width="92" height="26" rx="13" fill="${PICK}"/>
           <text x="${x + VIEW_W - 58}" y="${statY + 5}" font-size="13" font-weight="700" letter-spacing="1.5" fill="${BG}" text-anchor="middle">OUR PICK</text>`
        : ""
    }`;
}

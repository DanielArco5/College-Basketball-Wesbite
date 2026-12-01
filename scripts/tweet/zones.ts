/**
 * The week's hottest shooter from every zone (or one day's): of the Division I players
 * with enough attempts from a spot, whoever made the highest share.
 * Ties go to more attempts.
 *
 * Five zones: the site's six, with the two corners as one (a day rarely
 * gives one player enough from a single corner). Shots without a
 * recorded location belong to no zone and aren't counted.
 *
 * Two images: the five leaders as a list, and the same five on the court
 * as a heat map in the site's zone-chart colors.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { COLOR_RANGE_PTS, HOOP, VIEW_H, VIEW_W, chartZone, zoneColor, zoneOf, type Zone } from "../../lib/court";
import { HOT, d1Game, loadDay, loadRange, longDate, weekday, type Day } from "./day";
import { FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark, pct } from "./render";
import { ARC_R, CORNER_W, courtLines, zoneShapes } from "./team-chart";
import { SITE_URL, xLength } from "./x";

const AREAS = ["rim", "paint", "mid", "corner", "above"] as const;
type Area = (typeof AREAS)[number];

const AREA: Record<Area, { label: string; short: string; min: number; weekMin: number }> = {
  rim: { label: "At the rim", short: "Rim", min: 6, weekMin: 15 },
  paint: { label: "Paint", short: "Paint", min: 5, weekMin: 12 },
  mid: { label: "Mid-range", short: "Mid-range", min: 4, weekMin: 8 },
  corner: { label: "Corner three", short: "Corner 3", min: 3, weekMin: 6 },
  above: { label: "Above-the-break three", short: "Above the break", min: 5, weekMin: 12 },
};

function areaOf(x: number, y: number): Area {
  const zone = chartZone(zoneOf(x, y));
  if (zone === "restricted_area") return "rim";
  if (zone === "paint_non_ra") return "paint";
  if (zone === "mid_range") return "mid";
  if (zone === "corner_3_left" || zone === "corner_3_right") return "corner";
  return "above";
}

type Leader = { area: Area; name: string; teamId: number; opponentId: number | null; games: number; made: number; att: number; /** Makes the D1 average would give from the same spots. */ exp: number };

export type ZonesPost = { text: string; svgs: string[]; summary: string };

/** The post for one day, or for the seven days ending on it with `week`. */
export async function zonesPost(
  db: SupabaseClient,
  season: number,
  day: string,
  week = false,
): Promise<ZonesPost | { skip: string }> {
  const from = new Date(Date.parse(`${day}T12:00:00Z`) - 6 * 86_400_000).toISOString().slice(0, 10);
  const data = week ? await loadRange(db, season, from, day) : await loadDay(db, season, day);
  if (!data.gameIds.length) return { skip: `no games with shots on ${day}` };

  const tallies = new Map<string, Leader & { seen: Set<number> }>();
  for (const s of data.shots) {
    if (s.playerId == null || !s.name || s.x == null || s.y == null || !d1Game(data, s)) continue;
    const area = areaOf(s.x, s.y);
    const key = `${area}:${s.playerId}`;
    let t = tallies.get(key);
    if (!t) {
      t = { area, name: s.name, teamId: s.teamId, opponentId: s.opponentId, games: 0, made: 0, att: 0, exp: 0, seen: new Set() };
      tallies.set(key, t);
    }
    t.att += 1;
    t.exp += data.d1.get(zoneOf(s.x, s.y)) ?? 0;
    if (s.made) t.made += 1;
    t.seen.add(s.gameId);
  }
  const leaders: Leader[] = [];
  for (const area of AREAS) {
    const min = week ? AREA[area].weekMin : AREA[area].min;
    const best = [...tallies.values()]
      .filter((t) => t.area === area && t.att >= min)
      .sort((a, b) => b.made / b.att - a.made / a.att || b.att - a.att || a.name.localeCompare(b.name))[0];
    if (best) leaders.push({ ...best, games: best.seen.size });
  }
  if (leaders.length < 3) return { skip: `too few players with enough shots from any one zone on ${day}` };

  const short = (id: number | null) => (id == null ? "" : (data.teams.get(id)?.short ?? ""));
  const shortDay = (d: string) =>
    new Date(`${d}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  const when = week ? "The week's" : `${weekday(day)}'s`;
  const lines = (withTeam: boolean) =>
    leaders.map((l) => `${AREA[l.area].short}: ${l.name}${withTeam ? ` (${short(l.teamId)})` : ""} ${l.made}-${l.att}`);
  const text = (withTeam: boolean) =>
    [
      `${when} hottest shooter from every zone in D1${week ? ` (${shortDay(from)} to ${shortDay(day)})` : ""}`,
      "",
      ...lines(withTeam),
      "",
      SITE_URL,
    ].join("\n");

  return {
    // Team names go first if the post runs long.
    text: xLength(text(true)) <= 280 ? text(true) : text(false),
    svgs: [listCard(data, leaders, day, week, short), courtCard(data, leaders, day, week, short)],
    summary: [
      `${week ? `${from} to ${day}` : day}: ${data.gameIds.length} games`,
      ...leaders.map(
        (l) => `  ${AREA[l.area].label.padEnd(22)} ${pct(l.made / l.att, 0).padStart(4)}  ${l.name} (${short(l.teamId)}) ${l.made}-${l.att}`,
      ),
    ].join("\n"),
  };
}

const span = (day: string, week: boolean) => (week ? `Week ending ${longDate(day)}` : longDate(day));

function listCard(data: Day, leaders: Leader[], day: string, week: boolean, short: (id: number | null) => string) {
  const top = 138;
  const rowH = 88;
  const x = 56;
  const w = W - 112;
  const rows = leaders
    .map((l, i) => {
      const y = top + i * rowH;
      const where = week
        ? `${short(l.teamId)}  ·  ${l.games} game${l.games === 1 ? "" : "s"}`
        : [short(l.teamId), short(l.opponentId) ? `vs ${short(l.opponentId)}` : ""].filter(Boolean).join("  ·  ");
      return `
      ${i ? `<line x1="${x + 20}" x2="${x + w - 20}" y1="${y}" y2="${y}" stroke="${RULE}"/>` : ""}
      <text x="${x + 28}" y="${y + 38}" font-size="15" font-weight="700" letter-spacing="1.5" fill="${HOT}">${esc(AREA[l.area].label.toUpperCase())}</text>
      <text x="${x + 28}" y="${y + 68}" font-size="15" fill="${MUTED}">minimum ${week ? AREA[l.area].weekMin : AREA[l.area].min} attempts</text>
      <rect x="${x + 330}" y="${y + 20}" width="6" height="${rowH - 40}" rx="3" fill="${onDark(data.teams.get(l.teamId)?.color)}"/>
      <text x="${x + 352}" y="${y + 42}" font-size="27" font-weight="700" fill="${FG}">${esc(clip(l.name, 26))}</text>
      <text x="${x + 352}" y="${y + 69}" font-size="17" fill="${MUTED}">${esc(clip(where, 44))}</text>
      <text x="${x + w - 28}" y="${y + 42}" font-size="27" font-weight="700" fill="${HOT}" text-anchor="end">${pct(l.made / l.att, 0)}</text>
      <text x="${x + w - 28}" y="${y + 69}" font-size="17" fill="${MUTED}" text-anchor="end">${l.made}-${l.att}</text>`;
    })
    .join("");
  return frame(
    `
    <text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">Hottest shooter from every zone</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">${esc(span(day, week))}  ·  ${data.gameIds.length} games</text>
    <rect x="${x}" y="${top}" width="${w}" height="${leaders.length * rowH}" rx="14" fill="${PANEL}"/>
    ${rows}`,
    "Best FG% from each zone among players with enough attempts there. Games between Division I teams.",
  );
}

/** Points above or below the D1 average at which a zone is fully colored. Twice the other
 *  post charts' scale: a zone's leader is always far above average, and at 25 all five would be the same green. */
const RANGE_PTS = 50;
/** `diff` is a fraction: 0.10 is ten points above average. On the site's zone-chart colors. */
const heat = (diff: number) => zoneColor((diff * COLOR_RANGE_PTS.player) / RANGE_PTS, "player");
/** Width of bold Geist, per character, as a share of the font size. */
const CHAR_W = 0.6;
/** The largest font size, up to `max`, at which `text` fits in `width`. */
const fit = (text: string, width: number, max: number) => Math.min(max, width / (CHAR_W * Math.max(text.length, 1)));

/**
 * The same leaders as a heat map: each zone colored by its leader's FG%
 * against the D1 average there, with his name sized to fit inside it,
 * on both sides of the court where the zone has two.
 */
function courtCard(data: Day, leaders: Leader[], day: string, week: boolean, short: (id: number | null) => string) {
  const LINE = "#16110D";
  const SCALE = 1.5;
  const x0 = 56;
  const y0 = 138;
  const by = new Map(leaders.map((l) => [l.area, l]));
  const gap = (l: Leader) => l.made / l.att - l.exp / l.att;
  const fill = (z: Zone) => {
    const zone = chartZone(z);
    const area: Area =
      zone === "restricted_area" ? "rim" : zone === "paint_non_ra" ? "paint" : zone === "mid_range" ? "mid" : zone.startsWith("corner") ? "corner" : "above";
    const l = by.get(area);
    return l ? heat(gap(l)) : "#3A2F26";
  };
  const last = (name: string) => name.split(" ").slice(1).join(" ") || name;
  /** Name over his line, centered at x, in a space `width` wide. The full name where it fits. */
  const label = (area: Area, x: number, y: number, width: number, max: number, min = 13) => {
    const l = by.get(area);
    if (!l) return "";
    const name = fit(l.name, width, max) >= min ? l.name : last(l.name);
    const size = fit(name, width, max);
    const stat = `${pct(l.made / l.att, 0)} · ${l.made}/${l.att}`;
    const small = Math.min(size * 0.78, fit(stat, width, max) * 0.9);
    return `
      <text x="${x}" y="${y}" font-size="${size}" font-weight="700" fill="${LINE}" text-anchor="middle">${esc(name)}</text>
      <text x="${x}" y="${y + small * 1.25}" font-size="${small}" font-weight="500" fill="${LINE}" text-anchor="middle">${esc(stat)}</text>`;
  };
  /** A corner is 33 wide and 99 long: two lines, turned to run along it. */
  const cornerLabel = (x: number, turn: number) => {
    const l = by.get("corner");
    if (!l) return "";
    const name = last(l.name);
    const size = fit(name, 90, 12);
    return `
      <g transform="translate(${x} 270.5) rotate(${turn})">
        <text y="-2" font-size="${size}" font-weight="700" fill="${LINE}" text-anchor="middle">${esc(name)}</text>
        <text y="10" font-size="9.5" font-weight="500" fill="${LINE}" text-anchor="middle">${pct(l.made / l.att, 0)} · ${l.made}/${l.att}</text>
      </g>`;
  };

  // Right-hand panel: the five, and the color key.
  const px = x0 + VIEW_W * SCALE + 32;
  const pw = W - 56 - px;
  const ph = VIEW_H * SCALE;
  const rowH = 72;
  // One size for all five names: the longest one's.
  const nameSize = Math.min(...leaders.map((l) => fit(l.name, pw - 160, 20)));
  const rows = leaders
    .map((l, i) => {
      const y = y0 + 20 + i * rowH;
      const g = Math.round(100 * gap(l));
      return `
      ${i ? `<line x1="${px + 24}" x2="${px + pw - 24}" y1="${y}" y2="${y}" stroke="${RULE}"/>` : ""}
      <rect x="${px + 24}" y="${y + 16}" width="14" height="14" rx="3" fill="${heat(gap(l))}"/>
      <text x="${px + 48}" y="${y + 28}" font-size="13" font-weight="700" letter-spacing="1.2" fill="${MUTED}">${esc(AREA[l.area].short.toUpperCase())}</text>
      <text x="${px + 24}" y="${y + 56}" font-size="${nameSize}" font-weight="700" fill="${FG}">${esc(l.name)}</text>
      <text x="${px + pw - 24}" y="${y + 30}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(clip(short(l.teamId), 16))}</text>
      <text x="${px + pw - 24}" y="${y + 56}" font-size="19" font-weight="700" fill="${FG}" text-anchor="end">${g >= 0 ? "+" : "−"}${Math.abs(g)} pts</text>`;
    })
    .join("");
  const stops = Array.from({ length: 11 }, (_, i) => {
    const pts = -RANGE_PTS + (i * 2 * RANGE_PTS) / 10;
    return `<stop offset="${i * 10}%" stop-color="${heat(pts / 100)}"/>`;
  }).join("");
  const ky = y0 + ph - 76;
  const panel = `
    <defs><linearGradient id="scale">${stops}</linearGradient></defs>
    <rect x="${px}" y="${y0}" width="${pw}" height="${ph}" rx="14" fill="${PANEL}"/>
    ${rows}
    <text x="${px + 24}" y="${ky}" font-size="14" fill="${MUTED}">FG% vs D1 average, by zone</text>
    <rect x="${px + 24}" y="${ky + 12}" width="${pw - 48}" height="12" rx="6" fill="url(#scale)"/>
    <text x="${px + 24}" y="${ky + 44}" font-size="13" fill="${MUTED}">−${RANGE_PTS} pts</text>
    <text x="${px + pw - 24}" y="${ky + 44}" font-size="13" fill="${MUTED}" text-anchor="end">+${RANGE_PTS} pts</text>`;

  return frame(
    `
    <text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">Hottest shooter from every zone</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">${esc(span(day, week))}  ·  who made the most of each spot</text>
    <g transform="translate(${x0} ${y0}) scale(${SCALE})">
      <defs>
        <clipPath id="inside-arc"><circle cx="${HOOP.sx}" cy="${HOOP.sy}" r="${ARC_R}"/></clipPath>
        <clipPath id="between-corners"><rect x="${CORNER_W}" y="0" width="${VIEW_W - 2 * CORNER_W}" height="${VIEW_H}"/></clipPath>
        <clipPath id="court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath>
      </defs>
      <g clip-path="url(#court)">
        ${zoneShapes(fill)}
        ${courtLines(LINE)}
      </g>
      ${label("above", 250, 24, 300, 17)}
      ${label("mid", 112, 196, 128, 15, 11)}
      ${label("mid", VIEW_W - 112, 196, 128, 15, 11)}
      ${label("paint", 250, 158, 108, 14, 11)}
      ${label("rim", 250, 247, 66, 11, 99)}
      ${cornerLabel(17, -90)}
      ${cornerLabel(VIEW_W - 17, 90)}
    </g>
    ${panel}`,
    "Each zone names its hottest shooter, colored by his FG% there against the Division I average. Corners count as one zone.",
  );
}

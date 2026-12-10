/**
 * One game, both teams, every shot: two half courts side by side in one
 * 16:9 image. A make is a dot carrying the points it was worth, a miss a
 * small X. Under each court, where the team's points came from: at the
 * rim, other twos, threes, free throws.
 *
 * With `lastMinutes` it is only the end of the game: the shots and
 * points from that many minutes of game time before the final buzzer.
 *
 * By hand only: `npm run tweet -- duel --a "Utah State" --b "BYU"`.
 * Reads shot_events and free_throw_events; the newest game between the
 * two this season.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { VIEW_H, VIEW_W, toSvg } from "../../lib/court";
import { BG, FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark } from "./render";
import { courtLines } from "./team-chart";
import { SITE_URL } from "./x";

const ACCENT = "#F29A30";
const COURT_LINE = "#4A3D32";
const MISS = "#9A8B7C";
const GAP = 88;
const COURT_Y = 166;

type Shot = { made: boolean; points: number; kind: "rim" | "two" | "three"; x: number | null; y: number | null; period: number; left: number };
type Tally = { made: number; tried: number; points: number };
type Side = {
  id: number;
  school: string;
  short: string;
  color: string | null;
  /** Final score. */
  final: number;
  shots: Shot[];
  rim: Tally;
  two: Tally;
  three: Tally;
  ft: Tally;
  points: number;
  turnovers?: number;
};

export type DuelPost = { text: string; svgs: string[]; summary: string; slug: string };

export async function duelPost(
  db: SupabaseClient,
  season: number,
  o: { a: string; b: string; lastMinutes?: number; tag?: string; where?: string;
    /** Turnovers in the same span, for --a then --b: the shot data has none, so they are given. */
    turnovers?: [number, number] },
): Promise<DuelPost | { skip: string }> {
  const { data: teams, error } = await db.from("teams").select("id,school,short_display,primary_color,color_override");
  if (error) throw new Error(error.message);
  const find = (name: string) =>
    (teams ?? []).find((t) => t.school.toLowerCase() === name.toLowerCase() || (t.short_display ?? "").toLowerCase() === name.toLowerCase());
  const [ta, tb] = [find(o.a), find(o.b)];
  if (!ta) return { skip: `no team named "${o.a}"` };
  if (!tb) return { skip: `no team named "${o.b}"` };

  const newest = await db
    .from("shot_events")
    .select("game_id")
    .eq("season", season)
    .eq("team_id", ta.id)
    .eq("opponent_id", tb.id)
    .order("id", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (newest.error) throw new Error(newest.error.message);
  if (!newest.data) return { skip: `${ta.school} and ${tb.school} haven't played this season` };
  const gameId = newest.data.game_id as number;

  const [shots, fts] = await Promise.all([
    db.from("shot_events").select("team_id,period,seconds_remaining,made,score_value,cbbd_range,x,y").eq("game_id", gameId).order("id"),
    db.from("free_throw_events").select("team_id,period,seconds_remaining,made").eq("game_id", gameId),
  ]);
  if (shots.error) throw new Error(shots.error.message);
  if (fts.error) throw new Error(fts.error.message);

  // The last period played is where "the end of the game" is counted from.
  const lastPeriod = Math.max(...(shots.data ?? []).map((s) => s.period as number));
  const window = o.lastMinutes ? o.lastMinutes * 60 : null;
  const inWindow = (r: { period: number; seconds_remaining: number }) =>
    window == null || (r.period === lastPeriod && r.seconds_remaining <= window);

  const side = (t: NonNullable<typeof ta>): Side => {
    const mine = (shots.data ?? []).filter((s) => s.team_id === t.id && s.score_value !== 1);
    const myFts = (fts.data ?? []).filter((f) => f.team_id === t.id);
    const final = mine.filter((s) => s.made).reduce((n, s) => n + (s.score_value as number), 0) + myFts.filter((f) => f.made).length;
    const list: Shot[] = mine.filter(inWindow).map((s) => {
      const three = s.score_value === 3 || s.cbbd_range === "three_pointer";
      return {
        made: !!s.made,
        points: three ? 3 : 2,
        kind: three ? "three" : s.cbbd_range === "rim" ? "rim" : "two",
        x: s.x == null ? null : Number(s.x),
        y: s.y == null ? null : Number(s.y),
        period: s.period,
        left: s.seconds_remaining,
      };
    });
    const tally = (kind: Shot["kind"]): Tally => {
      const k = list.filter((s) => s.kind === kind);
      return { made: k.filter((s) => s.made).length, tried: k.length, points: k.filter((s) => s.made).reduce((n, s) => n + s.points, 0) };
    };
    const f = myFts.filter(inWindow);
    const ft = { made: f.filter((x) => x.made).length, tried: f.length, points: f.filter((x) => x.made).length };
    const [rim, two, three] = [tally("rim"), tally("two"), tally("three")];
    return {
      id: t.id,
      school: t.school,
      short: t.short_display ?? t.school,
      color: t.color_override ?? t.primary_color,
      final,
      shots: list,
      rim, two, three, ft,
      points: rim.points + two.points + three.points + ft.points,
    };
  };
  const a = side(ta);
  const b = side(tb);
  if (o.turnovers) [a.turnovers, b.turnovers] = o.turnovers;
  // Winner on the left.
  const [w, l] = a.final >= b.final ? [a, b] : [b, a];
  const score = `${w.school} ${w.final}, ${l.school} ${l.final}`;
  const fg = (s: Side) => `${s.rim.made + s.two.made + s.three.made}/${s.rim.tried + s.two.tried + s.three.tried}`;
  const span = o.lastMinutes ? `the final ${o.lastMinutes}:00` : "the game";
  const from = (s: Side) => `${s.school}: ${s.rim.points} at the rim, ${s.two.points} on other twos, ${s.three.points} on threes, ${s.ft.points} at the line.`;

  return {
    text: [
      o.lastMinutes ? `${score}. The final ${o.lastMinutes}:00: ${w.school} ${w.points}, ${l.school} ${l.points}.` : `${score}.`,
      "",
      from(w),
      from(l),
      "",
      SITE_URL,
    ].join("\n"),
    svgs: [card(w, l, { tag: o.tag ?? (o.lastMinutes ? `THE FINAL ${o.lastMinutes} MINUTES` : "EVERY SHOT"), score, lastMinutes: o.lastMinutes, where: o.where })],
    slug: `${w.school}-${l.school}${o.lastMinutes ? `-last-${o.lastMinutes}` : ""}`.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
    summary: [w, l]
      .map(
        (s) =>
          `${s.school} ${s.final}: in ${span} ${s.points} points, ${fg(s)} FG, rim ${s.rim.made}/${s.rim.tried} (${s.rim.points}), other twos ${s.two.made}/${s.two.tried} (${s.two.points}), threes ${s.three.made}/${s.three.tried} (${s.three.points}), FT ${s.ft.made}/${s.ft.tried}`,
      )
      .join("\n"),
  };
}

function card(w: Side, l: Side, o: { tag: string; score: string; lastMinutes?: number; where?: string }) {
  const body = `
    <text x="56" y="62" font-size="15" font-weight="700" letter-spacing="2.5" fill="${ACCENT}">${esc(o.tag)}</text>
    <text x="56" y="106" font-size="38" font-weight="700" fill="${FG}">${esc(clip(o.score, 44))}</text>
    <defs><clipPath id="duel-court"><rect width="${VIEW_W}" height="${VIEW_H}" rx="6"/></clipPath></defs>
    ${half(w, 56, o.lastMinutes)}
    ${half(l, 56 + VIEW_W + GAP, o.lastMinutes)}`;
  return frame(
    body,
    `Every field goal attempt${o.lastMinutes ? ` in the last ${o.lastMinutes} minutes` : ""}. A dot is a make, with its points; an X is a miss.${o.where ? ` ${o.where}` : ""}`,
  );
}

function half(s: Side, x: number, lastMinutes?: number) {
  const color = bright(s.color);
  const plotted = s.shots.filter((q) => q.x != null && q.y != null);
  const r = plotted.length > 30 ? 8 : 11;
  const at = (q: Shot) => {
    const { sx, sy } = toSvg(q.x!, q.y!);
    return { sx: Math.min(Math.max(sx, r + 1), VIEW_W - r - 1), sy: Math.min(Math.max(sy, r + 1), VIEW_H - r - 1) };
  };
  // Two makes from the same spot (a layup and a dunk, both logged at the
  // rim) would draw as one dot and the chart would seem a make short, so
  // a make that would cover another is moved just beside it. Only on a
  // sparse chart (the end of a game): on a full game's it would push a
  // crowd of layups far from where they were taken.
  const placed: { sx: number; sy: number }[] = [];
  const spot = new Map<Shot, { sx: number; sy: number }>();
  for (const q of plotted.length > 30 ? [] : plotted.filter((m) => m.made)) {
    const home = at(q);
    let p = home;
    const clear = (c: { sx: number; sy: number }) => placed.every((o) => Math.hypot(o.sx - c.sx, o.sy - c.sy) >= r * 1.7);
    for (let ring = 1; !clear(p) && ring <= 3; ring++) {
      for (let k = 0; k < 8 && !clear(p); k++) {
        const angle = (k * Math.PI) / 4;
        p = { sx: home.sx + Math.cos(angle) * ring * r * 1.8, sy: home.sy - Math.sin(angle) * ring * r * 1.8 };
      }
    }
    placed.push(p);
    spot.set(q, p);
  }
  // Misses first, so a make is never hidden under one.
  const marks = [...plotted.filter((q) => !q.made), ...plotted.filter((q) => q.made)]
    .map((q) => {
      const { sx, sy } = spot.get(q) ?? at(q);
      const k = r * 0.55;
      return q.made
        ? `<circle cx="${sx}" cy="${sy}" r="${r}" fill="${q.points === 3 ? ACCENT : color}" stroke="${PANEL}" stroke-width="1.5"/>
           <text x="${sx}" y="${sy + r * 0.42}" font-size="${r * 1.25}" font-weight="700" fill="${BG}" text-anchor="middle">${q.points}</text>`
        : `<path d="M ${sx - k} ${sy - k} L ${sx + k} ${sy + k} M ${sx + k} ${sy - k} L ${sx - k} ${sy + k}" stroke="${MISS}" stroke-width="2" stroke-linecap="round"/>`;
    })
    .join("");
  const statY = COURT_Y + VIEW_H + 14;
  const statH = 112;
  const colW = VIEW_W / 4;
  const cols: [string, Tally][] = [["AT THE RIM", s.rim], ["OTHER TWOS", s.two], ["THREES", s.three], ["FREE THROWS", s.ft]];
  const stats = cols
    .map(([name, t], i) => {
      const cx = x + i * colW;
      return `
      ${i ? `<line x1="${cx}" x2="${cx}" y1="${statY + 18}" y2="${statY + statH - 18}" stroke="${RULE}"/>` : ""}
      <text x="${cx + 18}" y="${statY + 28}" font-size="12" font-weight="700" letter-spacing="1.2" fill="${MUTED}">${name}</text>
      <text x="${cx + 18}" y="${statY + 72}" font-size="38" font-weight="700" fill="${FG}">${t.points}</text>
      <text x="${cx + 18}" y="${statY + 95}" font-size="14" fill="${MUTED}">points  ·  ${t.made}/${t.tried}</text>`;
    })
    .join("");
  return `
    <rect x="${x}" y="${COURT_Y - 34}" width="6" height="24" rx="3" fill="${color}"/>
    <text x="${x + 18}" y="${COURT_Y - 14}" font-size="26" font-weight="700" fill="${FG}">${esc(clip(s.school, 20))}</text>
    <text x="${x + VIEW_W}" y="${COURT_Y - 14}" font-size="17" fill="${MUTED}" text-anchor="end">${s.points} points${
      s.turnovers != null ? `  ·  ${s.turnovers} turnover${s.turnovers === 1 ? "" : "s"}` : lastMinutes ? ` in the final ${lastMinutes}:00` : ""
    }</text>
    <g transform="translate(${x} ${COURT_Y})">
      <g clip-path="url(#duel-court)">
        <rect width="${VIEW_W}" height="${VIEW_H}" fill="${PANEL}"/>
        ${courtLines(COURT_LINE)}
        ${marks}
      </g>
    </g>
    <rect x="${x}" y="${statY}" width="${VIEW_W}" height="${statH}" rx="14" fill="${PANEL}"/>
    ${stats}`;
}

/** A team color light enough for a small dot with dark figures on it. */
function bright(hex: string | null) {
  const c = onDark(hex);
  const m = /^#([0-9a-f]{6})$/i.exec(c);
  if (!m) return c;
  const rgb = [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  const luma = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  if (luma >= 0.42) return c;
  const lift = (0.42 - luma) / (1 - luma);
  return "#" + rgb.map((v) => Math.round(v + (255 - v) * lift).toString(16).padStart(2, "0")).join("");
}

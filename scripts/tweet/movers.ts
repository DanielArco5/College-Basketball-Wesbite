/**
 * The week's biggest movers in our rankings: the five teams that climbed
 * the most places and the five that fell the most.
 *
 * Read from formula_snapshots, the ranking `npm run rank` publishes each
 * day: today's against the one from a week earlier. Only teams that are,
 * or were, inside the top 75 count; forty places of movement at No. 300
 * is noise.
 *
 * The method behind the ranking changed on November 29, 2026, so no
 * comparison reaches back past the first full day of the new one: a jump
 * across that date is the formula moving, not the team.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { BG, FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark } from "./render";
import { SITE_URL } from "./x";

const LIST = 5;
/** A team counts if its better rank of the two is this or higher. */
const WITHIN = 75;
/** Fewest places to call it a move. */
const MIN_MOVE = 4;
/** First day ranked entirely by the current method. */
const METHOD_SINCE = "2026-11-30";
/** Fewest days between the two rankings. */
const MIN_DAYS = 3;

const UP = "#4DCF6E";
const DOWN = "#EF5A50";

type Row = { team_id: number; school: string; rk: number; color?: string | null; wins?: number; losses?: number };
type Snapshot = { day: string; data: { rows?: Row[] } };
type Mover = { school: string; color: string | null; record: string; from: number; to: number; move: number };

export type MoversPost = { text: string; svgs: string[]; summary: string };

/** The post for the week ending `day` (YYYY-MM-DD), or why there isn't one. */
export async function moversPost(
  db: SupabaseClient,
  season: number,
  day: string,
): Promise<MoversPost | { skip: string; later?: boolean }> {
  const weekAgo = addDays(day, -7);
  const earliest = weekAgo > METHOD_SINCE ? weekAgo : METHOD_SINCE;
  const now = await snapshot(db, season, (q) => q.lte("day", day).order("day", { ascending: false }));
  // The ranking from a week back, or the first one after it.
  const then = await snapshot(db, season, (q) => q.gte("day", earliest).order("day", { ascending: true }));
  if (!now?.data.rows?.length || !then?.data.rows?.length) return { skip: "no rankings to compare" };
  const days = Math.round((Date.parse(now.day) - Date.parse(then.day)) / 86_400_000);
  if (days < MIN_DAYS) {
    // Not a week without a post: one that isn't ready yet. Try again tomorrow.
    return {
      skip: `the rankings to compare are only ${days} day${days === 1 ? "" : "s"} apart (${then.day} and ${now.day})`,
      later: true,
    };
  }

  const before = new Map(then.data.rows.map((r) => [r.team_id, r.rk]));
  const movers: Mover[] = [];
  for (const r of now.data.rows) {
    const from = before.get(r.team_id);
    if (from == null || Math.min(from, r.rk) > WITHIN) continue;
    movers.push({
      school: r.school,
      color: r.color ?? null,
      record: r.wins != null && r.losses != null ? `${r.wins}-${r.losses}` : "",
      from,
      to: r.rk,
      move: from - r.rk,
    });
  }
  const up = movers.filter((m) => m.move >= MIN_MOVE).sort((a, b) => b.move - a.move || a.to - b.to).slice(0, LIST);
  const down = movers.filter((m) => m.move <= -MIN_MOVE).sort((a, b) => a.move - b.move || a.to - b.to).slice(0, LIST);
  if (!up.length || !down.length) return { skip: `nobody inside the top ${WITHIN} moved ${MIN_MOVE} or more places` };

  const line = (m: Mover) => `${m.school}: No. ${m.from} to No. ${m.to}`;
  const span = `${shortDay(then.day)} to ${shortDay(now.day)}`;
  return {
    text: [
      "Biggest movers in our rankings this week",
      "",
      `📈 ${line(up[0])}`,
      `📉 ${line(down[0])}`,
      "",
      `${SITE_URL}/rankings/`,
    ].join("\n"),
    svgs: [card(span, up, down)],
    summary: [
      `${then.day} to ${now.day} (${days} days), ${movers.length} teams in or near the top ${WITHIN}`,
      ...up.map((m) => `  up   +${m.move}  ${line(m)}`),
      ...down.map((m) => `  down ${m.move}  ${line(m)}`),
    ].join("\n"),
  };
}

async function snapshot(
  db: SupabaseClient,
  season: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  pick: (q: any) => any,
): Promise<Snapshot | null> {
  const { data, error } = await pick(db.from("formula_snapshots").select("day,data").eq("season", season))
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as Snapshot | null;
}

function card(span: string, up: Mover[], down: Mover[]) {
  const colW = (W - 56 * 2 - 32) / 2;
  const top = 138;
  const rowH = 84;
  const column = (x: number, title: string, accent: string, rows: Mover[]) => {
    const body = rows
      .map((m, i) => {
        const y = top + 52 + i * rowH;
        return `
        ${i ? `<line x1="${x + 20}" x2="${x + colW - 20}" y1="${y}" y2="${y}" stroke="${RULE}"/>` : ""}
        <rect x="${x + 24}" y="${y + 18}" width="6" height="${rowH - 36}" rx="3" fill="${onDark(m.color)}"/>
        <text x="${x + 46}" y="${y + 39}" font-size="25" font-weight="700" fill="${FG}">${esc(clip(m.school, 22))}</text>
        <text x="${x + 46}" y="${y + 66}" font-size="17" fill="${MUTED}">No. ${m.from} to No. ${m.to}${m.record ? `  ·  ${m.record}` : ""}</text>
        <text x="${x + colW - 24}" y="${y + 52}" font-size="34" font-weight="700" fill="${accent}" text-anchor="end">${m.move > 0 ? "+" : "−"}${Math.abs(m.move)}</text>`;
      })
      .join("");
    return `
      <rect x="${x}" y="${top}" width="${colW}" height="${52 + LIST * rowH}" rx="14" fill="${PANEL}"/>
      <rect x="${x}" y="${top}" width="${colW}" height="52" rx="14" fill="${accent}"/>
      <rect x="${x}" y="${top + 30}" width="${colW}" height="22" fill="${accent}"/>
      <text x="${x + 24}" y="${top + 35}" font-size="22" font-weight="700" letter-spacing="2" fill="${BG}">${title}</text>
      <text x="${x + colW - 24}" y="${top + 34}" font-size="16" font-weight="700" letter-spacing="1" fill="${BG}" text-anchor="end">PLACES</text>
      ${body}`;
  };
  return frame(
    `
    <text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">Biggest movers in our rankings</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">${esc(span)}  ·  teams in or near the top ${WITHIN}</text>
    ${column(56, "RISING", UP, up)}
    ${column(56 + colW + 32, "FALLING", DOWN, down)}`,
    "Our ranking of all Division I teams, from results, shot quality, rebounding, turnovers and rosters.",
  );
}

function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function shortDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

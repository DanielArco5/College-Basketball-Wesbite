/**
 * The weekly ratings graphic: our top 25, the same day every week, under
 * the same all-caps title ("OUR RATINGS THROUGH 6 WEEKS").
 *
 * Read from formula_snapshots, the ranking `npm run rank` publishes each
 * day. Each team carries its record and how many places it moved against
 * the ranking from a week earlier.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { FG, MUTED, PANEL, W, clip, esc, frame, onDark } from "./render";
import { SITE_URL } from "./x";

/** The Monday each season's first games were played. */
const SEASON_START: Record<number, string> = { 2027: "2026-11-02" };
/** First day ranked entirely by the current method (see movers.ts). */
const METHOD_SINCE = "2026-11-30";

const UP = "#4DCF6E";
const DOWN = "#EF5A50";
const COLS = 5;
const ROWS = 5;

type Row = { team_id: number; school: string; rk: number; color?: string | null; wins?: number; losses?: number };
type Snapshot = { day: string; data: { rows?: Row[] } };

export type RatingsPost = { text: string; svgs: string[]; summary: string };

/** The post for the ranking as of `day` (YYYY-MM-DD), or why there isn't one. */
export async function ratingsPost(db: SupabaseClient, season: number, day: string): Promise<RatingsPost | { skip: string }> {
  const start = SEASON_START[season];
  if (!start) return { skip: `no start date for the ${season} season` };
  const weeks = Math.floor((Date.parse(day) - Date.parse(start)) / (7 * 86_400_000));
  if (weeks < 1) return { skip: "the season isn't a week old" };

  const now = await snapshot(db, season, (q) => q.lte("day", day).order("day", { ascending: false }));
  if (!now?.data.rows?.length) return { skip: "no rankings published" };
  if (Date.parse(day) - Date.parse(now.day) > 2 * 86_400_000) return { skip: `the newest ranking is from ${now.day}: too old to post` };
  const weekAgo = addDays(now.day, -7);
  const then = await snapshot(db, season, (q) =>
    q.gte("day", weekAgo > METHOD_SINCE ? weekAgo : METHOD_SINCE).lt("day", now.day).order("day", { ascending: true }),
  );
  const before = new Map((then?.data.rows ?? []).map((r) => [r.team_id, r.rk]));

  const top = [...now.data.rows].sort((a, b) => a.rk - b.rk).slice(0, COLS * ROWS);
  if (top.length < COLS * ROWS) return { skip: `only ${top.length} teams ranked` };
  const record = (r: Row) => (r.wins != null && r.losses != null ? `${r.wins}-${r.losses}` : "");
  const move = (r: Row) => (before.has(r.team_id) ? before.get(r.team_id)! - r.rk : 0);
  const moved = top.filter((r) => before.has(r.team_id));
  const up = [...moved].sort((a, b) => move(b) - move(a))[0] as Row | undefined;
  const down = [...moved].sort((a, b) => move(a) - move(b))[0] as Row | undefined;
  const title = `OUR RATINGS THROUGH ${weeks} WEEK${weeks === 1 ? "" : "S"}`;

  return {
    // The first line is the hook: a new No. 1 if there is one, else the
    // week's biggest climb. Then the biggest fall, then the series name.
    text: [
      top[0] && before.has(top[0].team_id) && move(top[0]) > 0
        ? `There's a new No. 1 in our ratings: ${top[0].school}. 👀`
        : up && move(up) > 0
          ? `${up.school} jumped ${move(up)} spots in our ratings this week. 👀`
          : `${top[0].school} is still No. 1 in our ratings. 👀`,
      "",
      ...(up && move(up) > 0 ? [`Biggest climb: ${up.school}, up ${move(up)} to No. ${up.rk}.`] : []),
      ...(down && move(down) < 0 ? [`Biggest fall: ${down.school}, down ${-move(down)} to No. ${down.rk}.`] : []),
      "",
      `${title}, full top 25 ⬇️`,
      "",
      `${SITE_URL}/rankings/`,
    ].join("\n"),
    svgs: [card(title, now.day, then?.day ?? null, top, record, move)],
    summary: [
      `ranking of ${now.day}${then ? `, movement against ${then.day}` : ", no earlier ranking to compare"}`,
      ...top.map((r) => `  ${String(r.rk).padStart(2)}  ${r.school} ${record(r)}${move(r) ? `  (${move(r) > 0 ? "+" : ""}${move(r)})` : ""}`),
    ].join("\n"),
  };
}

function card(title: string, day: string, since: string | null, top: Row[], record: (r: Row) => string, move: (r: Row) => number) {
  const gap = 12;
  const colW = (W - 56 * 2 - gap * (COLS - 1)) / COLS;
  const y0 = 132;
  const cellH = 88;
  const cells = top
    .map((r, i) => {
      // Down the columns: 1 to 5, 6 to 10, and so on.
      const x = 56 + Math.floor(i / ROWS) * (colW + gap);
      const y = y0 + (i % ROWS) * (cellH + gap);
      const m = move(r);
      return `
      <rect x="${x}" y="${y}" width="${colW}" height="${cellH}" rx="12" fill="${PANEL}"/>
      <rect x="${x}" y="${y + 14}" width="5" height="${cellH - 28}" rx="2.5" fill="${onDark(r.color)}"/>
      <text x="${x + 20}" y="${y + 30}" font-size="18" font-weight="700" fill="${MUTED}">${r.rk}</text>
      ${m ? `<text x="${x + colW - 14}" y="${y + 30}" font-size="16" font-weight="700" fill="${m > 0 ? UP : DOWN}" text-anchor="end">${m > 0 ? "+" : "−"}${Math.abs(m)}</text>` : ""}
      <text x="${x + 20}" y="${y + 57}" font-size="21" font-weight="700" fill="${FG}">${esc(clip(r.school, 15))}</text>
      <text x="${x + 20}" y="${y + 77}" font-size="15" fill="${MUTED}">${record(r)}</text>`;
    })
    .join("");
  return frame(
    `
    <text x="56" y="68" font-size="40" font-weight="700" letter-spacing="1" fill="${FG}">${esc(title)}</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">Our top 25 of all Division I teams  ·  ${esc(longDay(day))}</text>
    ${cells}`,
    `From results, shot quality, rebounding, turnovers and rosters.${since ? ` Green and red: places moved since ${shortDay(since)}.` : ""}`,
  );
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

function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

function shortDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function longDay(day: string) {
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
}

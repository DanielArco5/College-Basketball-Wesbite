/**
 * The two daily posts, each a named series with the same graphic every
 * day and a short caption that leads with the finding:
 *
 *   THE HOT HAND   the day's ten hottest shooters in Division I. Only
 *                  the hot: the account never posts a bad night about a
 *                  player by name.
 *   HOT & COLD     the five hottest and five coldest shooting teams.
 *
 * The first image is the list; then a game shot chart from
 * scripts/tweet/game-chart.ts: for players, of the one the post leads
 * with (the best-known name of the ten); for teams, of the hottest and
 * the coldest. Only the players post goes out on its own; the teams post
 * is by hand. How
 * the lists are built and ranked is in scripts/tweet/day.ts.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import {
  COLD,
  HOT,
  LIST,
  coldest,
  d1Game,
  hottest,
  lineText,
  lines,
  listCard,
  loadDay,
  loadRange,
  longDate,
  shotsOf,
  weekday,
  type Day,
  type Line,
} from "./day";
import { gameChartCard, playerShotsCard } from "./game-chart";
import { pct } from "./render";
import { SITE_URL } from "./x";

/** Fewest field goal attempts for a player to make either list. */
export const MIN_SHOTS = 10;
/** And for a team: a full game is 50 to 70. */
export const MIN_TEAM_SHOTS = 40;

export type DayPost = { text: string; svgs: string[]; summary: string };

/**
 * The players post for `day` (YYYY-MM-DD, Eastern), or a reason there
 * isn't one: no games, or too few players with enough shots.
 */
export async function shootersPost(db: SupabaseClient, season: number, day: string) {
  return build(await loadDay(db, season, day), "player", await standing(db, season));
}

/** The conferences whose teams a casual fan knows by name. */
const HIGH_MAJOR = new Set(["ACC", "Big 12", "Big East", "Big Ten", "SEC"]);
type Standing = Map<number, { rk: number; conference: string }>;

/**
 * Where each team stands in our newest ranking, to pick which of the
 * night's ten the post leads with. A post still goes out without it.
 */
async function standing(db: SupabaseClient, season: number): Promise<Standing> {
  const { data, error } = await db
    .from("formula_snapshots")
    .select("data")
    .eq("season", season)
    .order("day", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) console.warn(`shooters: couldn't read the rankings (${error.message}); leading with the hottest.`);
  const rows = ((data?.data as { rows?: { team_id: number; rk: number; conference?: string }[] } | undefined)?.rows ?? []);
  return new Map(rows.map((r) => [r.team_id, { rk: r.rk, conference: r.conference ?? "" }]));
}

/** The teams post for `day`. */
export async function teamsPost(db: SupabaseClient, season: number, day: string) {
  return build(await loadDay(db, season, day), "team");
}

/** Fewest field goal attempts over a week to make the weekly list, and fewest games. */
export const MIN_WEEK_SHOTS = 30;
const MIN_WEEK_GAMES = 2;

const shortDay = (day: string) =>
  new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/**
 * The shooter of the week: everyone's field goals in Division I games
 * from `from` to `to`, hottest and coldest five, and the hottest one's
 * shot chart for the week.
 */
export async function weekPost(db: SupabaseClient, season: number, from: string, to: string): Promise<DayPost | { skip: string }> {
  const week = await loadRange(db, season, from, to);
  if (!week.gameIds.length) return { skip: `no games with shots from ${from} to ${to}` };
  const games = new Map<number, Set<number>>();
  for (const s of week.shots) {
    if (s.playerId == null) continue;
    let mine = games.get(s.playerId);
    if (!mine) games.set(s.playerId, (mine = new Set()));
    mine.add(s.gameId);
  }
  const all = lines(week, "player", false).filter(
    (l) => l.fga >= MIN_WEEK_SHOTS && (games.get(l.id)?.size ?? 0) >= MIN_WEEK_GAMES && week.teams.get(l.teamId)?.isD1,
  );
  if (all.length < 2 * LIST) return { skip: `only ${all.length} D1 players took ${MIN_WEEK_SHOTS}+ shots that week` };

  const hot = hottest(all);
  const cold = coldest(all);
  const span = `${shortDay(from)} to ${shortDay(to)}`;
  const short = (id: number) => week.teams.get(id)?.short ?? "";
  const played = (l: Line) => `${games.get(l.id)?.size ?? 0} games`;
  const row = (l: Line) => ({
    name: l.name,
    where: `${short(l.teamId)}  ·  ${played(l)}`,
    color: week.teams.get(l.teamId)?.color,
    line: l,
  });
  const best = hot[0];
  return {
    text: [
      `Hottest shooter of the week in D1: ${best.name} (${short(best.teamId)})`,
      "",
      `🔥 ${lineText(best)} over ${played(best)}, ${pct(best.efg)} effective FG%`,
      "",
      `${span}, min. ${MIN_WEEK_SHOTS} shots. His shot chart for the week attached.`,
      "",
      SITE_URL,
    ].join("\n"),
    svgs: [
      listCard({
        title: "Shooters of the week",
        subtitle: `${span}  ·  ${week.gameIds.length} games  ·  minimum ${MIN_WEEK_SHOTS} shots`,
        footer: "eFG% counts a made three as 1.5 makes. Field goals only, games between Division I teams.",
        hot: hot.map(row),
        cold: cold.map(row),
      }),
      playerShotsCard({
        tag: "HOTTEST SHOOTER OF THE WEEK",
        accent: HOT,
        title: best.name,
        subtitle: [short(best.teamId), span, played(best)].join("  ·  "),
        teamColor: week.teams.get(best.teamId)?.color,
        line: best,
        shots: shotsOf(week, best, "player", false),
      }),
    ],
    summary: [
      `${from} to ${to}: ${week.gameIds.length} games, ${all.length} players with ${MIN_WEEK_SHOTS}+ shots`,
      ...hot.map((l, i) => `  hot ${i + 1}  ${pct(l.efg).padStart(6)}  ${l.name} (${short(l.teamId)}): ${lineText(l)}, ${played(l)}`),
      ...cold.map((l, i) => `  cold ${i + 1} ${pct(l.efg).padStart(6)}  ${l.name} (${short(l.teamId)}): ${lineText(l)}, ${played(l)}`),
    ].join("\n"),
  };
}

function build(day: Day, by: "player" | "team", ranks: Standing = new Map()): DayPost | { skip: string } {
  if (!day.gameIds.length) return { skip: `no games with shots on ${day.day}` };
  const min = by === "player" ? MIN_SHOTS : MIN_TEAM_SHOTS;
  const who = by === "player" ? "players" : "teams";
  const all = lines(day, by).filter((l) => l.fga >= min && d1Game(day, l));
  if (all.length < 2 * LIST) return { skip: `only ${all.length} D1 ${who} took ${min}+ shots on ${day.day}` };

  const hot = hottest(all);
  const cold = coldest(all);
  const short = (id: number | null) => (id == null ? "" : (day.teams.get(id)?.short ?? ""));
  const vs = (l: Line) => (short(l.opponentId) ? `vs ${short(l.opponentId)}` : "");
  const label = (l: Line) => (by === "player" ? `${l.name} (${short(l.teamId)})` : `${l.name} ${vs(l)}`.trim());
  const row = (l: Line) => ({
    name: l.name,
    where: by === "player" ? [short(l.teamId), vs(l)].filter(Boolean).join("  ·  ") : vs(l),
    color: day.teams.get(l.teamId)?.color,
    line: l,
  });

  // A player's game is drawn shot by shot, a team's as a heat map.
  const chart = (l: Line, tag: string, accent: string) =>
    (by === "player" ? playerShotsCard : gameChartCard)({
      tag,
      accent,
      title: l.name,
      subtitle: [by === "player" ? short(l.teamId) : "", vs(l), longDate(day.day)].filter(Boolean).join("  ·  "),
      teamColor: day.teams.get(l.teamId)?.color,
      line: l,
      shots: shotsOf(day, l, by),
      d1: day.d1,
    });
  const noun = by === "player" ? "SHOOTER" : "SHOOTING TEAM";
  const made = (l: Line) => `${l.fgm}/${l.fga}`;

  if (by === "player") {
    // Ten deep, hot only.
    const top = [...all].sort((a, b) => b.efg - a.efg || b.fga - a.fga || b.threeM - a.threeM).slice(0, 2 * LIST);
    // The post leads with the best-known name on the list, not the most
    // extreme line: of the ten, the one whose team stands highest in our
    // ranking among high-major and top-25 teams. With none, the hottest.
    const known = top
      .map((l) => ({ l, at: ranks.get(l.teamId) }))
      .filter((x) => x.at && (HIGH_MAJOR.has(x.at.conference) || x.at.rk <= 25))
      .sort((a, b) => a.at!.rk - b.at!.rk)[0];
    const best = known?.l ?? top[0];
    const place = top.indexOf(best) + 1;
    const rk = ranks.get(best.teamId)?.rk;
    const opp = short(best.opponentId);
    // One number, one comparison: his threes against the other team's.
    const theirs = lines(day, "team").find((l) => l.id === best.opponentId && l.gameId === best.gameId);
    const outshot = best.threeM >= 4 && theirs && best.threeM > theirs.threeM;
    return {
      text: [
        `THE HOT HAND 🔥 ${weekday(day.day)}`,
        "",
        `${best.name} (${short(best.teamId)}${rk && rk <= 25 ? `, No. ${rk} in our ratings` : ""}): ` +
          (best.threeA ? `${best.threeM}/${best.threeA} from three, ${made(best)} overall` : `${made(best)} from the field`) +
          (opp ? ` against ${opp}.` : "."),
        "",
        outshot
          ? `He made more threes than ${opp} did as a team (${theirs.threeM}).`
          : place === 1
            ? "The best shooting night in D1."
            : "One of the ten best shooting nights in D1.",
        "",
        "Top 10 ⬇️",
        "",
        SITE_URL,
      ].join("\n"),
      svgs: [
        listCard({
          title: "The Hot Hand",
          subtitle: `${longDate(day.day)}  ·  ${day.gameIds.length} games  ·  minimum ${min} shots`,
          footer: "eFG% counts a made three as 1.5 makes. Field goals only, Division I opponents only.",
          hot: top.slice(0, LIST).map(row),
          cold: top.slice(LIST).map(row),
          more: { title: "NEXT FIVE", from: LIST + 1 },
        }),
        chart(best, place === 1 ? `${weekday(day.day).toUpperCase()}'S HOTTEST SHOOTER` : `THE HOT HAND  ·  NO. ${place} ON ${weekday(day.day).toUpperCase()}`, HOT),
      ],
      summary: [
        `${day.day}: ${day.gameIds.length} games, ${all.length} ${who} with ${min}+ shots`,
        `  leads with No. ${place}, ${label(best)}${known ? ` (team No. ${rk} in our ratings, ${ranks.get(best.teamId)?.conference})` : " (no high-major or top-25 player on the list)"}`,
        ...top.map((l, i) => `  hot ${String(i + 1).padStart(2)}  ${pct(l.efg).padStart(6)}  ${label(l)}: ${lineText(l)}`),
      ].join("\n"),
    };
  }

  const teamLine = (l: Line) => `${l.name}: ${made(l)}` + (l.threeA ? `, ${l.threeM}/${l.threeA} from three` : "") + (vs(l) ? ` ${vs(l)}` : "");
  return {
    text: [
      `HOT & COLD ${weekday(day.day)}`,
      "",
      `🔥 ${teamLine(hot[0])}`,
      `🧊 ${teamLine(cold[0])}`,
      "",
      "Both shot charts ⬇️",
      "",
      SITE_URL,
    ].join("\n"),
    svgs: [
      listCard({
        title: "Hot and cold shooting teams",
        subtitle: `${longDate(day.day)}  ·  ${day.gameIds.length} games  ·  minimum ${min} shots`,
        footer: "eFG% counts a made three as 1.5 makes. Field goals only, Division I opponents only.",
        hot: hot.map(row),
        cold: cold.map(row),
      }),
      chart(hot[0], `${weekday(day.day).toUpperCase()}'S HOTTEST ${noun}`, HOT),
      chart(cold[0], `${weekday(day.day).toUpperCase()}'S COLDEST ${noun}`, COLD),
    ],
    summary: [
      `${day.day}: ${day.gameIds.length} games, ${all.length} ${who} with ${min}+ shots`,
      ...hot.map((l, i) => `  hot ${i + 1}  ${pct(l.efg).padStart(6)}  ${label(l)}: ${lineText(l)}`),
      ...cold.map((l, i) => `  cold ${i + 1} ${pct(l.efg).padStart(6)}  ${label(l)}: ${lineText(l)}`),
    ].join("\n"),
  };
}

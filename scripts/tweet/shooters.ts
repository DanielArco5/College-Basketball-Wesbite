/**
 * The two daily posts: the day's five hottest and five coldest shooters
 * in Division I, and the five hottest and five coldest shooting teams.
 *
 * Each post is three images: the list, then the game shot chart of the
 * hottest and of the coldest (scripts/tweet/game-chart.ts). How the lists
 * are built and ranked is in scripts/tweet/day.ts.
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
import { gameChartCard } from "./game-chart";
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
  return build(await loadDay(db, season, day), "player");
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
      gameChartCard({
        tag: "HOTTEST SHOOTER OF THE WEEK",
        accent: HOT,
        title: best.name,
        subtitle: [short(best.teamId), span, played(best)].join("  ·  "),
        teamColor: week.teams.get(best.teamId)?.color,
        line: best,
        shots: shotsOf(week, best, "player", false),
        d1: week.d1,
      }),
    ],
    summary: [
      `${from} to ${to}: ${week.gameIds.length} games, ${all.length} players with ${MIN_WEEK_SHOTS}+ shots`,
      ...hot.map((l, i) => `  hot ${i + 1}  ${pct(l.efg).padStart(6)}  ${l.name} (${short(l.teamId)}): ${lineText(l)}, ${played(l)}`),
      ...cold.map((l, i) => `  cold ${i + 1} ${pct(l.efg).padStart(6)}  ${l.name} (${short(l.teamId)}): ${lineText(l)}, ${played(l)}`),
    ].join("\n"),
  };
}

function build(day: Day, by: "player" | "team"): DayPost | { skip: string } {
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

  const chart = (l: Line, tag: string, accent: string) =>
    gameChartCard({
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

  return {
    text: [
      by === "player"
        ? `${weekday(day.day)}'s hottest and coldest shooters in D1 (min. ${min} shots)`
        : `${weekday(day.day)}'s hottest and coldest shooting teams in D1`,
      "",
      `🔥 ${label(hot[0])}: ${lineText(hot[0])}`,
      `🧊 ${label(cold[0])}: ${lineText(cold[0])}`,
      "",
      "Both shot charts attached.",
      "",
      SITE_URL,
    ].join("\n"),
    svgs: [
      listCard({
        title: by === "player" ? "Hot and cold shooters" : "Hot and cold shooting teams",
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

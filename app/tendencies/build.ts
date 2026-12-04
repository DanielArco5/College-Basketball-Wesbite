import { conferenceOf } from "@/lib/conferences";
import {
  LIVE_SEASON,
  SEASONS,
  getPlayer,
  getTeam,
  getTendencies,
  playerIds,
  seasonLabel,
  type Season,
} from "@/lib/static-data";
import { GROUP_LABEL, PLAYER_TENDENCIES, TEAM_TENDENCIES, show, type Score, type Tendency } from "@/lib/tendencies";
import type { Board, BoardRow, BoardSeason } from "./Leaderboard";

/**
 * The tendency leaderboards: for every tendency on the chart pages, the
 * players and the teams that do it most and least. Build time only.
 *
 * Ordered by percentile, which is taken after each rate is pulled toward
 * the Division I rate (lib/tendencies.ts), so a handful of shots can't
 * top a list; the rate printed beside it is the plain one.
 */

/** How many each list carries from either end. */
const DEPTH = 50;

type Entry = { id: number; name: string; sub: string; linked: boolean; score: Score };

function board(t: Tendency, entries: Entry[], league: number | undefined, floor: string): Board | null {
  const ranked = entries
    .filter((e) => e.score)
    .sort((a, b) => b.score[1] - a.score[1] || b.score[0] - a.score[0] || a.name.localeCompare(b.name));
  if (ranked.length < 2) return null;
  const composite = t.key === "pressure";
  const row = (e: Entry, i: number): BoardRow => [
    e.id,
    e.name,
    e.sub,
    composite ? "" : show(t, e.score[0]),
    e.score[1],
    e.linked ? 1 : 0,
    i + 1,
  ];
  const rows = ranked.map(row);
  return {
    key: t.key,
    label: t.label,
    group: GROUP_LABEL[t.group],
    of: t.of,
    note: t.note ?? null,
    d1: composite || league == null ? "" : show(t, league),
    ranked: ranked.length,
    floor,
    top: rows.slice(0, DEPTH),
    bottom: rows.slice(-DEPTH).reverse(),
  };
}

export function boardSeasons(): BoardSeason[] {
  const pages = playerIds();
  return SEASONS.flatMap((s: Season): BoardSeason[] => {
    const file = getTendencies(s);
    if (!file) return [];

    const players = Object.entries(file.players).flatMap(([key, p]) => {
      const id = Number(key);
      const who = getPlayer(s, id);
      return who ? [{ id, name: who.name, sub: getTeam(s, who.teamId)?.school ?? who.team ?? "", linked: pages.has(id), v: p.v }] : [];
    });
    const teams = Object.entries(file.teams).flatMap(([key, t]) => {
      const id = Number(key);
      const team = getTeam(s, id);
      return team ? [{ id, name: team.school, sub: conferenceOf(team.id, s, team.conference) ?? "", linked: true, v: t.v }] : [];
    });

    const build = (list: Tendency[], from: typeof players, league: Record<string, number>, kind: "player" | "team") =>
      list.flatMap((t) => {
        const b = board(
          t,
          from.flatMap((e) => (e.v[t.key] ? [{ ...e, score: e.v[t.key] }] : [])),
          league[t.key],
          kind === "team" ? `${t.floor}+ ${t.floorOf}` : t.floor ? `${t.floor}+ ${t.floorOf}` : "100+ minutes",
        );
        return b ? [b] : [];
      });

    return [{
      season: s,
      label: seasonLabel(s),
      live: s === LIVE_SEASON,
      boards: {
        player: build(PLAYER_TENDENCIES, players, file.league.player, "player"),
        team: build(TEAM_TENDENCIES, teams, file.league.team, "team"),
      },
    }];
  });
}

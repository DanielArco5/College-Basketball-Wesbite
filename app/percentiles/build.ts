import { conferenceOf } from "@/lib/conferences";
import { LIVE_SEASON, SEASONS, getPlayer, getTeam, playerIds, seasonLabel, type Season } from "@/lib/static-data";
import { RANKED_MINUTES, rankedPlayers, rankedTeams, type RankedStat } from "@/app/charts/percentiles";
import type { Board, BoardRow, BoardSeason } from "@/app/tendencies/Leaderboard";

/**
 * The percentile leaderboards: for every bar under a shot chart, the
 * players and teams at the top and the bottom of Division I. The same
 * numbers and the same percentiles as the bars (app/charts/percentiles.ts),
 * so a page and its place in the list always agree. Build time only.
 */

/** How many each list carries from either end. */
const DEPTH = 50;

type Named = (id: number) => { name: string; sub: string; linked: boolean } | null;

function boards(stats: RankedStat[], named: Named, floor: string): Board[] {
  return stats.flatMap((s): Board[] => {
    const rows = s.rows.flatMap((r) => {
      const who = named(r.id);
      return who ? [{ ...r, ...who }] : [];
    });
    if (rows.length < 20) return [];
    const row = (r: (typeof rows)[number], i: number): BoardRow => [r.id, r.name, r.sub, r.value, r.pct, r.linked ? 1 : 0, i + 1];
    const all = rows.map(row);
    return [{
      key: s.key,
      label: s.label,
      group: s.group,
      of: "",
      note: null,
      d1: "",
      ranked: all.length,
      floor: [floor, s.floor].filter(Boolean).join(", "),
      top: all.slice(0, DEPTH),
      bottom: all.slice(-DEPTH).reverse(),
    }];
  });
}

export function percentileSeasons(): BoardSeason[] {
  const pages = playerIds();
  return SEASONS.map((s: Season): BoardSeason => {
    const player: Named = (id) => {
      const p = getPlayer(s, id);
      return p ? { name: p.name, sub: getTeam(s, p.teamId)?.school ?? p.team ?? "", linked: pages.has(id) } : null;
    };
    const team: Named = (id) => {
      const t = getTeam(s, id);
      return t ? { name: t.school, sub: conferenceOf(t.id, s, t.conference) ?? "", linked: true } : null;
    };
    return {
      season: s,
      label: seasonLabel(s),
      live: s === LIVE_SEASON,
      boards: {
        player: boards(rankedPlayers(s), player, `${RANKED_MINUTES}+ minutes`),
        team: boards(rankedTeams(s, "offense"), team, ""),
        defense: boards(rankedTeams(s, "defense"), team, ""),
      },
    };
  }).filter((s) => Object.values(s.boards).some((b) => b.length));
}

import apFinal from "./ap-final.json";
import { LIVE_SEASON, getAp, type ApPoll, type ApRow } from "./static-data";

/**
 * AP Top 25 by season (named by the year it ends: 2027 is 2026-27).
 *
 * Finished seasons use their final poll, saved in lib/ap-final.json by
 * scripts/ap-final.ts. The live season's poll is fetched from ESPN's
 * public rankings feed by scripts/export-data.ts and read here from the
 * export: the poll comes out once a week, on Mondays.
 */

export const LIVE_AP_SEASON = LIVE_SEASON;

export type { ApPoll, ApRow };

type Saved = Record<string, { rows: ApRow[] }>;

export function getApPoll(season: number): ApPoll | null {
  const saved = (apFinal as Saved)[season];
  if (saved) return { season, label: "Final", rows: saved.rows };
  if (season === LIVE_AP_SEASON) return getAp(LIVE_SEASON);
  return null;
}

/** Every season with a poll, newest first. */
export function getApPolls(seasons: number[]): ApPoll[] {
  return seasons.map(getApPoll).filter((p): p is ApPoll => p !== null && p.rows.length > 0);
}

/** The live AP poll as teams.id -> rank. Empty before the first export with a poll. */
export function apRanks(): Map<number, number> {
  const poll = getApPoll(LIVE_AP_SEASON);
  return new Map(
    (poll?.rows ?? []).flatMap((r) => (r.team_id ? [[r.team_id, r.rank] as [number, number]] : [])),
  );
}

/** A team's AP rank in `season`, or null when unranked. */
export function apRankOf(teamId: number, season: number) {
  const poll = getApPoll(season);
  const row = poll?.rows.find((r) => r.team_id === teamId);
  return row && poll ? { rank: row.rank, label: poll.label } : null;
}

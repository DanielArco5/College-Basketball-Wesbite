/**
 * The seasons the site covers, named by the year they end. Kept apart
 * from lib/static-data.ts (which reads files, so only runs at build
 * time) because the browser needs these too.
 */

export const FINISHED_SEASON = 2026; // 2025-26, complete
export const LIVE_SEASON = 2027;     // 2026-27, in progress

export type Season = typeof FINISHED_SEASON | typeof LIVE_SEASON;

/** Newest first: the order pages offer them in. */
export const SEASONS: Season[] = [LIVE_SEASON, FINISHED_SEASON];

/** "2026–27" for 2027. */
export function seasonLabel(season: number) {
  return `${season - 1}–${String(season).slice(2)}`;
}

import { LIVE_SEASON, getWire as exportedWire, type WireEntry } from "./static-data";

/**
 * What Live Wire shows, in priority order:
 *
 *   1. Scores: the day's biggest finals
 *   2. The day's best scoring nights
 *   3. Injuries from the past week, season-enders first
 *   4. Everything else, newest first
 *
 * scripts/export-data.ts gathers the pieces and orders them with
 * orderWire(); the site reads the saved list at build time. Shared by the
 * ticker and the home page's Live Wire tab so the two never disagree.
 */

/** Injuries this recent jump the queue; older ones fall in with the rest. */
export const INJURY_DAYS = 7;
export const MAX_INJURIES = 6;
export const MAX_OTHER = 12;

/** Headline words that make an injury major rather than day-to-day. */
const MAJOR =
  /\b(out for (the )?season|season-ending|torn|tears?|acl|achilles|surgery|indefinitely|fracture\w*|broken|medical redshirt|miss(es)? (the )?(rest|remainder))\b/i;

/** The wire as of the last export. */
export function getWire(): WireEntry[] {
  return exportedWire(LIVE_SEASON);
}

/**
 * Scoreboard items, then the week's injuries (newest first, as given),
 * then the newest of everything else.
 */
export function orderWire(games: WireEntry[], injuries: WireEntry[], latest: WireEntry[]): WireEntry[] {
  const hurt = injuries
    .map((e, i) => ({ e, major: MAJOR.test(e.headline), i }))
    .sort((a, b) => Number(b.major) - Number(a.major) || a.i - b.i)
    .slice(0, MAX_INJURIES)
    .map(({ e }) => e);

  const shown = new Set(hurt.map((e) => e.id));
  const rest = latest.filter((e) => !shown.has(e.id)).slice(0, MAX_OTHER);

  return [...games, ...hurt, ...rest];
}

/** The shape of a leaderboard table file. No imports from the build-time data code: the browser loads this too. */

export type StatFormat = { mult: number; places: number; suffix: string };

export type SheetColumn = {
  key: string;
  label: string;
  group: string;
  /** True when a low number is the good end. */
  low: boolean;
  format: StatFormat;
  /** Said on hover: what the number is out of, who qualifies, what it can't see. */
  title: string;
};

/**
 * id, name, team (players) or conference (teams), conference, position,
 * has a page (1/0), games, minutes, field goal attempts, then for each
 * column its number and its percentile. -1 stands for "none".
 */
export type SheetRow = (number | string)[];
export const CELLS_AT = 9;

export type Sheet = { columns: SheetColumn[]; rows: SheetRow[] };


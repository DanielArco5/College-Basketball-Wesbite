/** The shape of the Shot Lab's data file. Nothing build-time is imported here: the browser loads this too. */

/** The six areas the lab compares, close to far. */
export const LAB_ZONES = ["rim", "paint", "mid", "cornerL", "cornerR", "arc"] as const;
export type LabZone = (typeof LAB_ZONES)[number];

export const LAB_LABEL: Record<LabZone, string> = {
  rim: "At the rim",
  paint: "Paint",
  mid: "Mid-range",
  cornerL: "Left corner three",
  cornerR: "Right corner three",
  arc: "Above the break three",
};

/**
 * id, school, conference, color, games, then twelve pairs of attempts and
 * makes: the six zones on offense, then the six zones allowed on defense.
 * Last, the team's second color, for when two teams share the first.
 */
export type LabTeam = (number | string)[];
export const LAB_CELLS_AT = 5;

export type LabFile = {
  season: number;
  /** Division I, per zone in LAB_ZONES order: share of shots, FG%. */
  league: [number, number][];
  teams: LabTeam[];
};

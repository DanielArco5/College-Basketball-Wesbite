/** The link to one tendency leaderboard: players or teams, the tendency's key, the season. */
export const boardHref = (kind: "player" | "team", key: string, season: number) => `/tendencies#${kind}/${key}/${season}`;

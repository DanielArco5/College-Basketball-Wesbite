/**
 * Points per possession, free throws and how possessions end, for every
 * team and player. Pure arithmetic on what the export read; the export
 * (scripts/export-data.ts) writes the result to data/<season>/eff.json
 * and the pages read it through lib/static-data.ts.
 *
 * Possessions, for a team:
 *
 *     FGA - OREB + TO + trips
 *
 * where `trips` is free-throw trips that use up a possession. For
 * 2026-27 those are counted from the play-by-play (free_throw_events):
 * every trip except an and-one, which belongs to the basket before it.
 * Where they can't be counted (2025-26, or too few of a team's free
 * throws on record), trips are estimated as a share of FTA.
 *
 * For a player the same sum without the rebound term is "possessions
 * used": the shots, turnovers and trips that were his. His own offensive
 * rebounds aren't taken off; that would give a rebounder who rarely
 * shoots fewer than zero.
 *
 * Free throws never enter FG%, points per shot or the shot-quality
 * ratings. They're shown beside those, not inside them.
 */

/** The kinds of free-throw trip; scripts/free-throws.ts sorts each trip into one. */
export type TripKind = "two" | "three" | "and_one" | "one_miss" | "one_made";

/** The textbook share of FTA that ends a possession, used when trips can't be counted. */
export const FT_ESTIMATE = 0.44;
/** Fewest free throws on record before a team's or player's own trip rate is trusted. */
const MIN_FT_TEAM = 50;
const MIN_FT_PLAYER = 20;
/** A shot this soon after the same team's miss came off an offensive rebound. */
const PUTBACK_S = 5;
/** A shot this soon after the other team's shot beat the defense down the floor. */
const QUICK_S = 7;

export type BoxLine = {
  points: number;
  fga: number;
  fgm: number;
  threeM: number;
  oreb: number;
  to: number;
  fta: number;
  ftm: number;
};

/** Where on the floor a made shot came from. */
export const AREAS = ["rim", "paint", "mid", "corner3", "above3", "none"] as const;
export type Area = (typeof AREAS)[number];

export const AREA_LABEL: Record<Area, string> = {
  rim: "Restricted area",
  paint: "Paint, outside the restricted area",
  mid: "Mid-range",
  corner3: "Corner three",
  above3: "Above-the-break three",
  none: "Location not recorded",
};

/** How a shot came about, as far as shot data alone can say. */
export const PLAY_TYPES = ["putback", "quick", "set"] as const;
export type PlayType = (typeof PLAY_TYPES)[number];

export const PLAY_LABEL: Record<PlayType, string> = {
  putback: "Putback",
  quick: "Quick shot (transition)",
  set: "Everything else",
};

/** Attempts, makes, points. */
export type Tally = [number, number, number];
/** Trips, free throws attempted, made. */
export type TripLine = [number, number, number];
export type Trips = Record<TripKind, TripLine>;

export const TRIP_KINDS: TripKind[] = ["two", "three", "and_one", "one_miss", "one_made"];
export const TRIP_LABEL: Record<TripKind, string> = {
  two: "Two-shot trip",
  three: "Three-shot trip",
  and_one: "And-one",
  one_miss: "One-and-one, front end missed",
  one_made: "Other one-shot trip",
};

/** One way a possession ends. `count` is null for and-ones, which aren't possessions of their own. */
export type Ending = { key: string; label: string; count: number | null; points: number };

export type Line = BoxLine & {
  possessions: number;
  /** Points per possession; null with no possessions. */
  ppp: number | null;
  /** Share of FTA counted as a possession, and where it came from. */
  ftRate: number;
  ftSource: "counted" | "league" | "estimate";
  endings: Ending[];
  /** Counted trips, as recorded (not scaled). Null when none are on record. */
  trips: Trips | null;
  plays: Record<PlayType, Tally>;
  /** Made field goals with an assist, out of `shotMakes` made shots on record. */
  assisted: number;
  shotMakes: number;
};

export type ZoneLine = { zone: string; attempts: number; makes: number; points: number };

/** One side of one game: free throws made, attempted, points, possessions. */
export type GameSideLine = [number, number, number, number];

export type EfficiencyFile = {
  season: number;
  /** True when free-throw trips were counted from the play-by-play. */
  counted: boolean;
  /** Share of FTA that ends a possession, league-wide. */
  ftRate: number;
  league: Line & { zones: ZoneLine[]; freeThrowEvents: number };
  teams: Record<number, { offense: Line; defense: Line | null }>;
  players: Record<number, Line>;
  /** By game, then team: that team's line in the game. Seasons with game box scores only. */
  games: Record<number, Record<number, GameSideLine>>;
  /** By player, then game: free throws made, attempted, points. */
  playerGames: Record<number, Record<number, [number, number, number]>>;
};

// ── Inputs ─────────────────────────────────────────────────────────

export type EffShot = {
  id: number;
  game_id: number;
  player_id: number | null;
  team_id: number;
  opponent_id: number;
  play_type: string | null;
  score_value: number;
  made: boolean;
  seconds_remaining: number | null;
  period: number | null;
  zone: string | null;
  assisted: boolean;
};

export type EffBoxSeason = {
  player_id: number;
  team_id: number;
  points: number | null;
  fga: number | null;
  fgm: number | null;
  three_m: number | null;
  oreb: number | null;
  turnovers: number | null;
  fta: number | null;
  ftm: number | null;
};

export type EffGameStat = EffBoxSeason & { game_id: number; opponent_id: number | null };

export type EffFreeThrow = {
  team_id: number | null;
  opponent_id: number | null;
  player_id: number | null;
  made: boolean;
  shot_no: number;
  trip_id: string;
  trip_kind: TripKind;
};

// ── Tallies ────────────────────────────────────────────────────────

const zero = (): BoxLine => ({ points: 0, fga: 0, fgm: 0, threeM: 0, oreb: 0, to: 0, fta: 0, ftm: 0 });

function addBox(into: BoxLine, r: EffBoxSeason) {
  into.points += r.points ?? 0;
  into.fga += r.fga ?? 0;
  into.fgm += r.fgm ?? 0;
  into.threeM += r.three_m ?? 0;
  into.oreb += r.oreb ?? 0;
  into.to += r.turnovers ?? 0;
  into.fta += r.fta ?? 0;
  into.ftm += r.ftm ?? 0;
}

function sumBox(into: BoxLine, from: BoxLine) {
  for (const k of Object.keys(into) as (keyof BoxLine)[]) into[k] += from[k];
}

type ShotAgg = {
  /** Makes and their points, by area. */
  made: Record<Area, [number, number]>;
  makes: number;
  plays: Record<PlayType, Tally>;
  assisted: number;
};

const newAgg = (): ShotAgg => ({
  made: { rim: [0, 0], paint: [0, 0], mid: [0, 0], corner3: [0, 0], above3: [0, 0], none: [0, 0] },
  makes: 0,
  plays: { putback: [0, 0, 0], quick: [0, 0, 0], set: [0, 0, 0] },
  assisted: 0,
});

export function areaOf(zone: string | null): Area {
  if (zone === "restricted_area") return "rim";
  if (zone === "paint_non_ra") return "paint";
  if (zone === "mid_range") return "mid";
  if (zone === "corner_3_left" || zone === "corner_3_right") return "corner3";
  if (zone === "wing_3_left" || zone === "wing_3_right" || zone === "top_3") return "above3";
  return "none";
}

/**
 * Each shot's play type, from the shots around it. A game is read in
 * order; a tip-in, or a shot within a few seconds of the same team's
 * miss, is a putback; a shot within a few seconds of the other team's
 * shot is a quick one. Turnovers and rebounds aren't in the shot data,
 * so a fast break off a steal can't be told from a set play.
 */
export function playTypes(shots: EffShot[]): Map<number, PlayType> {
  const byGame = new Map<number, EffShot[]>();
  for (const s of shots) {
    const list = byGame.get(s.game_id);
    if (list) list.push(s);
    else byGame.set(s.game_id, [s]);
  }
  const out = new Map<number, PlayType>();
  for (const game of byGame.values()) {
    game.sort(
      (a, b) =>
        (a.period ?? 0) - (b.period ?? 0) ||
        (b.seconds_remaining ?? 0) - (a.seconds_remaining ?? 0) ||
        a.id - b.id,
    );
    let prev: EffShot | null = null;
    for (const s of game) {
      let type: PlayType = "set";
      const gap =
        prev && prev.period === s.period && prev.seconds_remaining != null && s.seconds_remaining != null
          ? prev.seconds_remaining - s.seconds_remaining
          : null;
      if (s.play_type === "TipShot") type = "putback";
      else if (prev && gap != null && gap >= 0) {
        if (prev.team_id === s.team_id && !prev.made && gap <= PUTBACK_S) type = "putback";
        else if (prev.team_id !== s.team_id && gap <= QUICK_S) type = "quick";
      }
      out.set(s.id, type);
      prev = s;
    }
  }
  return out;
}

function tripsOf(rows: EffFreeThrow[]): Trips {
  const out: Trips = { two: [0, 0, 0], three: [0, 0, 0], and_one: [0, 0, 0], one_miss: [0, 0, 0], one_made: [0, 0, 0] };
  const seen = new Set<string>();
  for (const r of rows) {
    const t = out[r.trip_kind];
    if (!seen.has(r.trip_id)) {
      seen.add(r.trip_id);
      t[0] += 1;
    }
    t[1] += 1;
    if (r.made) t[2] += 1;
  }
  return out;
}

const tripShots = (t: Trips) => TRIP_KINDS.reduce((n, k) => n + t[k][1], 0);
/** Trips that use a possession: every kind but the and-one. */
const tripPossessions = (t: Trips) => TRIP_KINDS.reduce((n, k) => n + (k === "and_one" ? 0 : t[k][0]), 0);

const round = (v: number, places = 1) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};

function buildLine(
  box: BoxLine,
  agg: ShotAgg | undefined,
  trips: Trips | null,
  o: { player: boolean; leagueRate: number | null },
): Line {
  const shots = agg ?? newAgg();
  const onRecord = trips ? tripShots(trips) : 0;
  const own = onRecord >= (o.player ? MIN_FT_PLAYER : MIN_FT_TEAM);
  const ftRate = own ? tripPossessions(trips!) / onRecord : (o.leagueRate ?? FT_ESTIMATE);
  const ftSource = own ? "counted" : o.leagueRate != null ? "league" : "estimate";
  const rebounds = o.player ? 0 : box.oreb;
  const possessions = Math.max(box.fga - rebounds + box.to + ftRate * box.fta, 0);

  // The box score is the count; the shot data says how the makes split
  // by area. The two differ by the odd game without play-by-play.
  const scale = shots.makes ? box.fgm / shots.makes : 0;
  const endings: Ending[] = [];
  for (const area of AREAS) {
    const [makes, points] = shots.made[area];
    if (makes) endings.push({ key: `made_${area}`, label: `Made: ${AREA_LABEL[area].toLowerCase()}`, count: round(makes * scale), points: round(points * scale) });
  }
  if (!shots.makes && box.fgm) {
    endings.push({ key: "made_none", label: "Made shot", count: box.fgm, points: 2 * box.fgm + box.threeM });
  }
  endings.push({
    key: "miss",
    label: o.player ? "Missed shot" : "Missed shot, defensive rebound",
    count: Math.max(box.fga - box.fgm - rebounds, 0),
    points: 0,
  });
  if (own) {
    const k = box.fta / onRecord;
    for (const kind of TRIP_KINDS) {
      const [n, , made] = trips![kind];
      if (!n) continue;
      endings.push({
        key: `ft_${kind}`,
        label: TRIP_LABEL[kind],
        count: kind === "and_one" ? null : round(n * k),
        points: round(made * k),
      });
    }
  } else if (box.fta) {
    endings.push({
      key: "ft",
      label: ftSource === "estimate" ? "Free-throw trips (estimated)" : "Free-throw trips",
      count: round(ftRate * box.fta),
      points: box.ftm,
    });
  }
  endings.push({ key: "to", label: "Turnover", count: box.to, points: 0 });

  return {
    ...box,
    possessions: round(possessions),
    ppp: possessions > 0 ? round(box.points / possessions, 3) : null,
    ftRate: round(ftRate, 3),
    ftSource,
    endings,
    trips: onRecord ? trips : null,
    plays: shots.plays,
    assisted: shots.assisted,
    shotMakes: shots.makes,
  };
}

// ── The file ───────────────────────────────────────────────────────

export function buildEfficiency(input: {
  season: number;
  /** Division I team ids. */
  d1: Set<number>;
  shots: EffShot[];
  /** Season box scores, D1 players. */
  box: EffBoxSeason[];
  /** Game box scores; empty for a season without them. */
  gameStats: EffGameStat[];
  /** Free-throw events; empty for a season without them. */
  freeThrows: EffFreeThrow[];
}): EfficiencyFile {
  const { d1 } = input;
  const types = playTypes(input.shots);

  // Shots three ways: by the team that took them, the team that allowed
  // them, and the shooter.
  const offense = new Map<number, ShotAgg>();
  const defense = new Map<number, ShotAgg>();
  const shooter = new Map<number, ShotAgg>();
  const league = newAgg();
  const zones = new Map<string, ZoneLine>();
  const tally = (agg: ShotAgg, s: EffShot, value: number, type: PlayType) => {
    const t = agg.plays[type];
    t[0] += 1;
    if (!s.made) return;
    t[1] += 1;
    t[2] += value;
    const m = agg.made[areaOf(s.zone)];
    m[0] += 1;
    m[1] += value;
    agg.makes += 1;
    if (s.assisted) agg.assisted += 1;
  };
  const aggOf = (map: Map<number, ShotAgg>, id: number) => {
    let a = map.get(id);
    if (!a) map.set(id, (a = newAgg()));
    return a;
  };
  for (const s of input.shots) {
    const value = s.score_value === 3 ? 3 : 2;
    const type = types.get(s.id) ?? "set";
    if (d1.has(s.team_id)) {
      tally(aggOf(offense, s.team_id), s, value, type);
      tally(league, s, value, type);
      if (s.player_id != null) tally(aggOf(shooter, s.player_id), s, value, type);
    }
    if (d1.has(s.opponent_id)) tally(aggOf(defense, s.opponent_id), s, value, type);
    if (s.zone) {
      let z = zones.get(s.zone);
      if (!z) zones.set(s.zone, (z = { zone: s.zone, attempts: 0, makes: 0, points: 0 }));
      z.attempts += 1;
      if (s.made) {
        z.makes += 1;
        z.points += value;
      }
    }
  }

  // Free-throw trips the same three ways.
  const group = (key: (r: EffFreeThrow) => number | null) => {
    const out = new Map<number, EffFreeThrow[]>();
    for (const r of input.freeThrows) {
      const id = key(r);
      if (id == null) continue;
      const list = out.get(id);
      if (list) list.push(r);
      else out.set(id, [r]);
    }
    return out;
  };
  const counted = input.freeThrows.length > 0;
  const tripsFor = group((r) => r.team_id);
  const tripsAgainst = group((r) => r.opponent_id);
  const tripsBy = group((r) => r.player_id);
  const leagueTrips = counted ? tripsOf(input.freeThrows.filter((r) => r.team_id != null && d1.has(r.team_id))) : null;
  const leagueRate = leagueTrips && tripShots(leagueTrips) ? tripPossessions(leagueTrips) / tripShots(leagueTrips) : null;

  // Box scores. Game by game where the season has them, which also gives
  // each team what its opponents did; otherwise season lines, offense only.
  const teamBox = new Map<number, BoxLine>();
  const allowedBox = new Map<number, BoxLine>();
  const playerBox = new Map<number, BoxLine>();
  const boxOf = (map: Map<number, BoxLine>, id: number) => {
    let b = map.get(id);
    if (!b) map.set(id, (b = zero()));
    return b;
  };
  for (const r of input.box) addBox(boxOf(playerBox, r.player_id), r);

  const games: EfficiencyFile["games"] = {};
  const playerGames: EfficiencyFile["playerGames"] = {};
  if (input.gameStats.length) {
    const sides = new Map<string, BoxLine>();
    for (const r of input.gameStats) {
      const key = `${r.game_id}|${r.team_id}`;
      let side = sides.get(key);
      if (!side) sides.set(key, (side = zero()));
      addBox(side, r);
      if (d1.has(r.team_id)) addBox(boxOf(teamBox, r.team_id), r);
      if (r.opponent_id != null && d1.has(r.opponent_id)) addBox(boxOf(allowedBox, r.opponent_id), r);
      if (d1.has(r.team_id) && ((r.fta ?? 0) > 0 || (r.points ?? 0) > 0)) {
        (playerGames[r.player_id] ??= {})[r.game_id] = [r.ftm ?? 0, r.fta ?? 0, r.points ?? 0];
      }
    }
    const rate = leagueRate ?? FT_ESTIMATE;
    for (const [key, b] of sides) {
      const [game, team] = key.split("|").map(Number);
      const possessions = Math.max(b.fga - b.oreb + b.to + rate * b.fta, 0);
      (games[game] ??= {})[team] = [b.ftm, b.fta, b.points, round(possessions)];
    }
  } else {
    for (const r of input.box) if (d1.has(r.team_id)) addBox(boxOf(teamBox, r.team_id), r);
  }

  const teams: EfficiencyFile["teams"] = {};
  const leagueBox = zero();
  for (const [id, box] of teamBox) {
    sumBox(leagueBox, box);
    const own = tripsFor.get(id);
    const allowed = allowedBox.get(id);
    const theirs = tripsAgainst.get(id);
    teams[id] = {
      offense: buildLine(box, offense.get(id), own ? tripsOf(own) : null, { player: false, leagueRate }),
      defense: allowed
        ? buildLine(allowed, defense.get(id), theirs ? tripsOf(theirs) : null, { player: false, leagueRate })
        : null,
    };
  }

  const players: EfficiencyFile["players"] = {};
  for (const [id, box] of playerBox) {
    if (!box.fga && !box.fta && !box.to) continue;
    const own = tripsBy.get(id);
    players[id] = buildLine(box, shooter.get(id), own ? tripsOf(own) : null, { player: true, leagueRate });
  }

  return {
    season: input.season,
    counted,
    ftRate: round(leagueRate ?? FT_ESTIMATE, 3),
    league: {
      ...buildLine(leagueBox, league, leagueTrips, { player: false, leagueRate }),
      zones: [...zones.values()],
      freeThrowEvents: input.freeThrows.length,
    },
    teams,
    players,
    games,
    playerGames,
  };
}

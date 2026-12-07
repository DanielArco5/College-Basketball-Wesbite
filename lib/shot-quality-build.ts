/**
 * Turns a season of shots into the shot-quality file the site reads:
 * fits the model, values every shot, rates every team and player, and
 * tests the result against itself. Called by scripts/export-data.ts;
 * the arithmetic is in lib/shot-quality.ts.
 */

import {
  FEATURES,
  addShot,
  correlation,
  emptyTally,
  fitModel,
  makeChance,
  rateTeams,
  scale,
  shrink,
  type Matchup,
  type Model,
  type Shot,
  type Tally,
} from "./shot-quality";

/** A row of shot_events, as the export reads it. */
export type RawShot = {
  game_id: number;
  player_id: number | null;
  team_id: number;
  opponent_id: number;
  play_type: string | null;
  score_value: number;
  made: boolean;
  x: number | null;
  y: number | null;
  seconds_remaining: number | null;
  /** Whether a make was assisted; only ever recorded on makes. */
  assisted?: boolean;
};

/** One side of the ball for one team. Per-shot figures are in points. */
export type QualitySide = {
  shots: number;
  /** Expected points per shot: how good the looks were. */
  quality: number;
  /** Points per shot beyond expected: how well they were made. */
  making: number;
  /** quality + making. */
  total: number;
  /** 0-100 scales, 50 average, higher always better (so inverted on defense). */
  rating: number;
  qualityRating: number;
  makingRating: number;
  /** 1 = best in Division I on this side. */
  rank: number;
};

export type TeamQuality = {
  team_id: number;
  offense: QualitySide;
  defense: QualitySide;
  /** Offense total minus defense total, points per shot. */
  net: number;
  rating: number;
  rank: number;
};

export type PlayerQuality = {
  player_id: number;
  name: string;
  team_id: number;
  shots: number;
  quality: number;
  making: number;
  total: number;
  /**
   * 0 to 100: shot making, volume, shot quality and self-creation
   * together (PLAYER_WEIGHTS). Not points per shot: that alone ranks
   * whoever dunks most.
   */
  rating: number;
  qualityRating: number;
  makingRating: number;
  /** How many shots he takes: field goal attempts per team game, 0 to 100. */
  volumeRating: number;
  /** How many of his makes he gets on his own: the unassisted share, 0 to 100. */
  creationRating: number;
  /** Field goal attempts per team game. */
  perGame: number;
  /** Share of his makes that were unassisted; null with no makes. */
  unassisted: number | null;
  /** Points scored beyond what an average Division I shot diet would give on as many shots. */
  added: number;
  /** Among players with at least minAttempts; null below that. */
  rank: number | null;
};

export type QualityChecks = {
  /** Shots in the games the model was tested on without having seen them. */
  holdoutShots: number;
  /** Largest miss, in percentage points, across ten groups from hardest shots to easiest. */
  calibrationGap: number;
  /** Half the games against the other half: how repeatable each number is (correlation). */
  splitHalf: { offQuality: number; offMaking: number; defQuality: number; defMaking: number };
  /** Teams in that comparison. */
  splitTeams: number;
};

export type QualityFile = {
  season: number;
  generatedAt: string;
  /** Every field goal the model was fitted on. */
  shots: number;
  /** Shots that count toward ratings: both teams Division I. */
  rated: number;
  /** Shots a player needs to be ranked. */
  minAttempts: number;
  /** Division I per shot: expected points, and points beyond them. */
  league: { quality: number; making: number };
  checks: QualityChecks;
  /** Kept for the record; data/ is never published. */
  model: { features: readonly string[]; beta: number[]; logLoss: number };
  teams: TeamQuality[];
  players: PlayerQuality[];
  /**
   * Every rated game's shots, summed per offense: game, offense, defense,
   * then the Tally fields (n, pts, xpts, xsq, luck). The ranking rebuilds
   * shot quality as of any date from these.
   */
  games: [number, number, number, number, number, number, number, number][];
};

const toShot = (r: RawShot): Shot => ({
  type: r.play_type,
  value: r.score_value === 3 ? 3 : 2,
  made: r.made,
  x: r.x,
  y: r.y,
  secondsLeft: r.seconds_remaining,
});

const round = (v: number, places: number) => {
  const f = 10 ** places;
  return Math.round(v * f) / f;
};

function matchupsOf(rows: RawShot[], chance: (i: number) => number, keep: (r: RawShot, i: number) => boolean): Matchup[] {
  const cells = new Map<string, Matchup>();
  rows.forEach((r, i) => {
    if (!keep(r, i)) return;
    const key = `${r.team_id}|${r.opponent_id}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { off: r.team_id, def: r.opponent_id, tally: emptyTally() }));
    addShot(c.tally, r.score_value === 3 ? 3 : 2, r.made, chance(i));
  });
  return [...cells.values()];
}

function gameRows(rows: RawShot[], chance: Float64Array, keep: (r: RawShot) => boolean): QualityFile["games"] {
  const cells = new Map<string, { game: number; off: number; def: number; tally: Tally }>();
  rows.forEach((r, i) => {
    if (!keep(r)) return;
    const key = `${r.game_id}|${r.team_id}`;
    let c = cells.get(key);
    if (!c) cells.set(key, (c = { game: r.game_id, off: r.team_id, def: r.opponent_id, tally: emptyTally() }));
    addShot(c.tally, r.score_value === 3 ? 3 : 2, r.made, chance[i]);
  });
  return [...cells.values()].map(({ game, off, def, tally: t }) => [
    game,
    off,
    def,
    t.n,
    t.pts,
    round(t.xpts, 3),
    round(t.xsq, 3),
    round(t.luck, 3),
  ]);
}

/** Fit on some shots, predict the rest, and see how far off each tenth is. */
function calibration(shots: Shot[], games: number[]): { gap: number; n: number } {
  const train = shots.filter((_, i) => games[i] % 2 === 0);
  const test = shots.filter((_, i) => games[i] % 2 === 1);
  if (train.length < 2000 || test.length < 2000) return { gap: 0, n: 0 };
  const model = fitModel(train);
  const scored = test.map((s) => ({ p: makeChance(model, s), made: s.made })).sort((a, b) => a.p - b.p);
  let gap = 0;
  for (let d = 0; d < 10; d++) {
    const part = scored.slice(Math.floor((d * scored.length) / 10), Math.floor(((d + 1) * scored.length) / 10));
    const predicted = part.reduce((s, r) => s + r.p, 0) / part.length;
    const actual = part.filter((r) => r.made).length / part.length;
    gap = Math.max(gap, Math.abs(predicted - actual));
  }
  return { gap: 100 * gap, n: test.length };
}

/**
 * What a player's shot rating is made of. Points per shot alone (looks
 * plus makes) put big men who only dunk at the top of Division I: the
 * easiest shots are worth the most, and nothing asked how many he takes
 * or who made them possible. So the rating also counts how many shots he
 * takes and how many of his makes he creates himself, and leans on what
 * he does with a shot more than on which shots he gets.
 *
 * These four numbers are a judgment, not a fit: there is no outcome to
 * fit "best shooter" against. They add to 1.
 */
export const PLAYER_WEIGHTS = { making: 0.4, volume: 0.25, quality: 0.2, creation: 0.15 };
/** Makes' worth of the Division I unassisted share added to every player before his own is read. */
const CREATION_MAKES = 10;

export function buildQuality(
  rows: RawShot[],
  opts: {
    season: number;
    /** Division I team ids. */
    d1: Set<number>;
    /** Names, and the team each player shot most for. */
    players: Map<number, { name: string; team_id: number }>;
  },
): { file: QualityFile; model: Model } {
  // Field goals only. Some seasons' rows include free throws.
  rows = rows.filter((r) => r.score_value !== 1 && r.play_type !== "MadeFreeThrow");
  const shots = rows.map(toShot);
  const model = fitModel(shots);
  const chance = new Float64Array(rows.length);
  for (let i = 0; i < rows.length; i++) chance[i] = makeChance(model, shots[i]);

  // Ratings count games between two Division I teams only: a night
  // against a non-D1 opponent says little, and inflates everything.
  const rated = (r: RawShot) => opts.d1.has(r.team_id) && opts.d1.has(r.opponent_id);
  const teams = rateTeams(matchupsOf(rows, (i) => chance[i], rated));
  const leagueTotal = teams.mean.quality + teams.mean.making;

  // ── Teams ──────────────────────────────────────────────────────
  const ids = [...teams.offense.keys()].filter((k) => teams.defense.has(k));
  const ones = ids.map(() => 1);
  const pick = (side: "offense" | "defense", f: "total" | "quality" | "making") =>
    ids.map((k) => teams[side].get(k)![f]);
  const scales = {
    offense: {
      total: scale(pick("offense", "total"), ones),
      quality: scale(pick("offense", "quality"), ones),
      making: scale(pick("offense", "making"), ones),
    },
    defense: {
      total: scale(pick("defense", "total"), ones, -1),
      quality: scale(pick("defense", "quality"), ones, -1),
      making: scale(pick("defense", "making"), ones, -1),
    },
  };
  const netOf = (k: number) => teams.offense.get(k)!.total - teams.defense.get(k)!.total;
  const netScale = scale(ids.map(netOf), ones);
  const rankBy = (value: (k: number) => number) => {
    const order = [...ids].sort((a, b) => value(b) - value(a));
    return new Map(order.map((k, i) => [k, i + 1]));
  };
  const offRank = rankBy((k) => teams.offense.get(k)!.total);
  const defRank = rankBy((k) => -teams.defense.get(k)!.total);
  const netRank = rankBy(netOf);
  const side = (k: number, which: "offense" | "defense", rank: number): QualitySide => {
    const r = teams[which].get(k)!;
    const s = scales[which];
    return {
      shots: r.n,
      quality: round(r.quality, 4),
      making: round(r.making, 4),
      total: round(r.total, 4),
      rating: round(s.total(r.total), 1),
      qualityRating: round(s.quality(r.quality), 1),
      makingRating: round(s.making(r.making), 1),
      rank,
    };
  };
  const teamRows: TeamQuality[] = ids
    .map((k) => ({
      team_id: k,
      offense: side(k, "offense", offRank.get(k)!),
      defense: side(k, "defense", defRank.get(k)!),
      net: round(netOf(k), 4),
      rating: round(netScale(netOf(k)), 1),
      rank: netRank.get(k)!,
    }))
    .sort((a, b) => a.rank - b.rank);

  // ── Players ────────────────────────────────────────────────────
  // Each shot is compared with what the same look is worth against that
  // particular defense, so a scorer isn't punished for a hard schedule.
  const defQuality = new Map<number, number>();
  const defMaking = new Map<number, number>();
  for (const [k, r] of teams.defense) {
    defQuality.set(k, r.quality - teams.mean.quality);
    defMaking.set(k, r.making - teams.mean.making);
  }
  const tallies = new Map<number, Tally>();
  const adjQ = new Map<number, number>();
  const adjM = new Map<number, number>();
  const gamesOf = new Map<number, Set<number>>();
  /** Per player: makes, and the makes nobody assisted. */
  const created = new Map<number, [number, number]>();
  rows.forEach((r, i) => {
    if (!rated(r)) return;
    let g = gamesOf.get(r.team_id);
    if (!g) gamesOf.set(r.team_id, (g = new Set()));
    g.add(r.game_id);
    if (r.player_id === null || !opts.players.has(r.player_id)) return;
    let t = tallies.get(r.player_id);
    if (!t) tallies.set(r.player_id, (t = emptyTally()));
    addShot(t, r.score_value === 3 ? 3 : 2, r.made, chance[i]);
    if (r.made) {
      const c = created.get(r.player_id) ?? [0, 0];
      c[0]++;
      if (!r.assisted) c[1]++;
      created.set(r.player_id, c);
    }
    adjQ.set(r.player_id, (adjQ.get(r.player_id) ?? 0) + (defQuality.get(r.opponent_id) ?? 0));
    adjM.set(r.player_id, (adjM.get(r.player_id) ?? 0) + (defMaking.get(r.opponent_id) ?? 0));
  });
  const keyOf = new Map<Tally, number>([...tallies].map(([k, t]) => [t, k]));
  const q = shrink(
    tallies,
    (t) => (t.xpts - adjQ.get(keyOf.get(t)!)!) / t.n,
    (t) => {
      if (t.n < 2) return Infinity;
      const mean = t.xpts / t.n;
      return Math.max(0, t.xsq / t.n - mean * mean) / (t.n - 1);
    },
  );
  const m = shrink(
    tallies,
    (t) => (t.pts - t.xpts - adjM.get(keyOf.get(t)!)!) / t.n,
    (t) => t.luck / (t.n * t.n),
  );

  // Enough shots to be ranked: four a game for a typical team's schedule
  // so far, and never fewer than 25.
  const gameCounts = [...gamesOf.values()].map((g) => g.size).sort((a, b) => a - b);
  const medianGames = gameCounts.length ? gameCounts[Math.floor(gameCounts.length / 2)] : 0;
  const minAttempts = Math.max(25, Math.round(4 * medianGames));

  const qualified = [...tallies].filter(([, t]) => t.n >= minAttempts).map(([k]) => k);
  const qOnes = qualified.map(() => 1);
  const pTotal = (k: number) => q.value.get(k)! + m.value.get(k)!;

  // Volume: shots per game his team has played, on a square-root scale so
  // the gap between 4 and 8 a game counts for more than 14 to 18.
  const perGame = (k: number) => tallies.get(k)!.n / Math.max(gamesOf.get(opts.players.get(k)!.team_id)?.size ?? 1, 1);
  const volume = (k: number) => Math.sqrt(perGame(k));
  // Creation: the share of his makes nobody assisted, pulled toward the
  // Division I share while he has few makes.
  let makes = 0;
  let alone = 0;
  for (const [n, u] of created.values()) {
    makes += n;
    alone += u;
  }
  const leagueAlone = makes ? alone / makes : 0;
  const creation = (k: number) => {
    const [n, u] = created.get(k) ?? [0, 0];
    return (u + CREATION_MAKES * leagueAlone) / (n + CREATION_MAKES);
  };

  const pScale = {
    total: scale(qualified.map(pTotal), qOnes),
    quality: scale(qualified.map((k) => q.value.get(k)!), qOnes),
    making: scale(qualified.map((k) => m.value.get(k)!), qOnes),
    volume: scale(qualified.map(volume), qOnes),
    creation: scale(qualified.map(creation), qOnes),
  };
  // The rating: the four parts, each already on the same 0 to 100 scale
  // (50 the average ranked player, 10 points a standard deviation),
  // weighted and put back on that scale.
  const blend = (k: number) =>
    PLAYER_WEIGHTS.making * pScale.making(m.value.get(k)!) +
    PLAYER_WEIGHTS.volume * pScale.volume(volume(k)) +
    PLAYER_WEIGHTS.quality * pScale.quality(q.value.get(k)!) +
    PLAYER_WEIGHTS.creation * pScale.creation(creation(k));
  const rate = scale(qualified.map(blend), qOnes);
  const pRank = new Map([...qualified].sort((a, b) => blend(b) - blend(a)).map((k, i) => [k, i + 1]));
  const playerRows: PlayerQuality[] = [...tallies]
    .filter(([, t]) => t.n >= 10)
    .map(([k, t]) => {
      const who = opts.players.get(k)!;
      const total = pTotal(k);
      const [n, u] = created.get(k) ?? [0, 0];
      return {
        player_id: k,
        name: who.name,
        team_id: who.team_id,
        shots: t.n,
        quality: round(q.value.get(k)!, 4),
        making: round(m.value.get(k)!, 4),
        total: round(total, 4),
        rating: round(rate(blend(k)), 1),
        qualityRating: round(pScale.quality(q.value.get(k)!), 1),
        makingRating: round(pScale.making(m.value.get(k)!), 1),
        volumeRating: round(pScale.volume(volume(k)), 1),
        creationRating: round(pScale.creation(creation(k)), 1),
        perGame: round(perGame(k), 1),
        unassisted: n ? round(u / n, 3) : null,
        added: round(t.n * (total - leagueTotal), 1),
        rank: pRank.get(k) ?? null,
      };
    })
    .sort((a, b) => b.rating - a.rating || b.total - a.total);

  // ── Does it hold up? ───────────────────────────────────────────
  const cal = calibration(shots, rows.map((r) => r.game_id));
  const half = (parity: number) =>
    rateTeams(matchupsOf(rows, (i) => chance[i], (r) => rated(r) && r.game_id % 2 === parity));
  const a = half(0);
  const b = half(1);
  const both = ids.filter(
    (k) => a.offense.has(k) && b.offense.has(k) && a.defense.has(k) && b.defense.has(k),
  );
  const repeat = (which: "offense" | "defense", f: "quality" | "making") =>
    round(
      correlation(
        both.map((k) => a[which].get(k)![f]),
        both.map((k) => b[which].get(k)![f]),
      ),
      2,
    );

  const file: QualityFile = {
    season: opts.season,
    generatedAt: new Date().toISOString(),
    shots: rows.length,
    rated: rows.filter(rated).length,
    minAttempts,
    league: { quality: round(teams.mean.quality, 4), making: round(teams.mean.making, 4) },
    checks: {
      holdoutShots: cal.n,
      calibrationGap: round(cal.gap, 1),
      splitHalf: {
        offQuality: repeat("offense", "quality"),
        offMaking: repeat("offense", "making"),
        defQuality: repeat("defense", "quality"),
        defMaking: repeat("defense", "making"),
      },
      splitTeams: both.length,
    },
    model: { features: FEATURES, beta: model.beta.map((v) => round(v, 5)), logLoss: round(model.logLoss, 5) },
    teams: teamRows,
    players: playerRows,
    games: gameRows(rows, chance, rated),
  };
  return { file, model };
}

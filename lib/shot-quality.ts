/**
 * Shot quality: what every field goal attempt was worth before anyone
 * knew whether it went in, and what that says about the players and
 * teams who took (or allowed) those shots.
 *
 * Pure arithmetic: no files, no network. scripts/export-data.ts feeds it
 * a season's shots and writes the result to data/<season>/quality.json;
 * the pages only read that file. The fitted coefficients never leave the
 * build machine: data/ isn't published, and the site shows ratings, not
 * the numbers behind them.
 *
 * Three steps, each explained on the site at /shot-quality/method:
 *
 *   1. fitModel()   A logistic regression for the chance a shot goes in,
 *                   from how it was taken (dunk, layup, tip, jumper), how
 *                   far out, at what angle to the rim, and whether the
 *                   clock forced it. Fitted by Newton's method on every
 *                   shot of the season at once.
 *   2. expected()   chance x points = the shot's value in expected points.
 *   3. rate()       Per player or team: the average value of the shots
 *                   (quality), and points scored beyond that (making).
 *                   Both are pulled toward the Division I average by an
 *                   amount worked out from the data (empirical Bayes), so
 *                   forty shots can't outrank four hundred on luck.
 *
 * Whether a shot was assisted is deliberately not used: the scorer only
 * records an assist on a make, so it would hand the model the answer.
 */

import { BASKET_X_FT, BASKET_Y_FT, THREE_POINT_RADIUS_FT } from "./court";

/** One field goal attempt, as the model sees it. */
export type Shot = {
  /** play_type from the play-by-play: LayUpShot, DunkShot, TipShot, JumpShot. */
  type: string | null;
  /** 2 or 3. */
  value: number;
  made: boolean;
  /** Court feet; null when the game had no shot tracking. */
  x: number | null;
  y: number | null;
  /** Seconds left in the half or overtime period. */
  secondsLeft: number | null;
};

type Family = "dunk" | "tip" | "layup" | "two" | "three";

function familyOf(s: Shot): Family {
  if (s.value === 3) return "three";
  if (s.type === "DunkShot") return "dunk";
  if (s.type === "TipShot") return "tip";
  if (s.type === "LayUpShot") return "layup";
  return "two";
}

/** A shot with this little time left in the period was probably forced. */
const BUZZER_SECONDS = 3;

/** What each column of the design matrix is, for logs and tests. */
export const FEATURES = [
  "two-point jumper (baseline)",
  "dunk",
  "tip",
  "layup",
  "layup: distance",
  "layup: distance squared",
  "layup: distance cubed",
  "jumper: distance",
  "jumper: distance squared",
  "jumper: distance cubed",
  "jumper: angle",
  "jumper: angle squared",
  "three",
  "three: depth behind the line",
  "three: depth squared",
  "three: angle",
  "three: angle squared",
  "layup, no location",
  "jumper, no location",
  "three, no location",
  "beat the clock",
  "dunk: distance",
] as const;

const P = FEATURES.length;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * The shot as numbers. Distances are in tens of feet and angles run 0
 * (straight on) to 1 (along the baseline), so every column is of similar
 * size and the fit is well conditioned.
 *
 * Tips ignore location: every one is charted at the rim. Layups ignore
 * it too (see below): where one is charted says more about the arena
 * than about the shot.
 */
export function features(s: Shot, out = new Float64Array(P)): Float64Array {
  out.fill(0);
  out[0] = 1;
  const fam = familyOf(s);
  const located = s.x !== null && s.y !== null;
  const dx = located ? s.x! - BASKET_X_FT : 0;
  const dy = located ? s.y! - BASKET_Y_FT : 0;
  const dist = Math.hypot(dx, dy);
  // 0 facing the rim head-on, 1 level with the backboard.
  const angle = located ? clamp(Math.atan2(Math.abs(dy), Math.max(dx, 0.01)) / (Math.PI / 2), 0, 1) : 0;

  if (fam === "dunk") {
    out[1] = 1;
    // A dunk charted well away from the rim is usually one that missed.
    if (located) out[21] = clamp(dist, 0, 10) / 10;
  } else if (fam === "tip") out[2] = 1;
  else if (fam === "layup") {
    // A layup is valued as a layup, wherever it was charted. How far out
    // a scorer marks one differs from arena to arena by several feet: at
    // one building a third of all shots are "at the rim", at another one
    // in ten, for home and visiting teams alike. Reading that distance
    // made a team's looks a measure of its home scorer. The three
    // distance columns stay in the table, empty, so the saved
    // coefficients keep their places.
    out[3] = 1;
    if (!located) out[17] = 1;
  } else if (fam === "two") {
    if (located) {
      const d = clamp(dist, 0, 25) / 10;
      out[7] = d;
      out[8] = d * d;
      out[9] = d * d * d;
      out[10] = angle;
      out[11] = angle * angle;
    } else out[18] = 1;
  } else {
    out[12] = 1;
    if (located) {
      // Corner threes are shorter than the arc, so depth can be negative.
      const e = clamp(dist - THREE_POINT_RADIUS_FT, -2, 25) / 10;
      out[13] = e;
      out[14] = e * e;
      out[15] = angle;
      out[16] = angle * angle;
    } else out[19] = 1;
  }
  if ((fam === "two" || fam === "three") && s.secondsLeft !== null && s.secondsLeft <= BUZZER_SECONDS) {
    out[20] = 1;
  }
  return out;
}

export type Model = { beta: number[]; shots: number; iterations: number; logLoss: number };

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/**
 * Logistic regression by Newton's method (iteratively reweighted least
 * squares). Each pass solves (X'WX + ridge) step = X'(y - p), where W is
 * p(1 - p): the exact second-order step for the log-likelihood, so it
 * converges in a handful of passes instead of thousands of small ones.
 *
 * The small ridge keeps a column with almost no shots behind it (an
 * untracked dunk, say) from running off to infinity early in a season.
 */
export function fitModel(shots: Shot[], ridge = 1): Model {
  const n = shots.length;
  const X = new Float64Array(n * P);
  const y = new Uint8Array(n);
  const row = new Float64Array(P);
  for (let i = 0; i < n; i++) {
    features(shots[i], row);
    X.set(row, i * P);
    y[i] = shots[i].made ? 1 : 0;
  }

  const beta = new Float64Array(P);
  let logLoss = Infinity;
  let iterations = 0;
  for (; iterations < 50; iterations++) {
    const H = new Float64Array(P * P);
    const g = new Float64Array(P);
    let loss = 0;
    for (let i = 0; i < n; i++) {
      const o = i * P;
      let z = 0;
      for (let j = 0; j < P; j++) z += X[o + j] * beta[j];
      const p = sigmoid(z);
      const w = p * (1 - p);
      const r = y[i] - p;
      loss -= y[i] ? Math.log(Math.max(p, 1e-12)) : Math.log(Math.max(1 - p, 1e-12));
      for (let j = 0; j < P; j++) {
        const xj = X[o + j];
        if (xj === 0) continue;
        g[j] += xj * r;
        const wx = w * xj;
        for (let k = j; k < P; k++) H[j * P + k] += wx * X[o + k];
      }
    }
    for (let j = 0; j < P; j++) {
      // The intercept isn't penalised: the average make rate is not a guess.
      if (j > 0) {
        H[j * P + j] += ridge;
        g[j] -= ridge * beta[j];
      }
      for (let k = 0; k < j; k++) H[j * P + k] = H[k * P + j];
    }
    const step = solve(H, g);
    let moved = 0;
    for (let j = 0; j < P; j++) {
      beta[j] += step[j];
      moved = Math.max(moved, Math.abs(step[j]));
    }
    logLoss = n ? loss / n : 0;
    if (moved < 1e-8) {
      iterations++;
      break;
    }
  }
  return { beta: [...beta], shots: n, iterations, logLoss };
}

/** Gaussian elimination with partial pivoting; the matrix is small. */
function solve(A: Float64Array, b: Float64Array): Float64Array {
  const M = Float64Array.from(A);
  const v = Float64Array.from(b);
  for (let c = 0; c < P; c++) {
    let pivot = c;
    for (let r = c + 1; r < P; r++) if (Math.abs(M[r * P + c]) > Math.abs(M[pivot * P + c])) pivot = r;
    if (Math.abs(M[pivot * P + c]) < 1e-12) continue; // an empty column: leave its coefficient at zero
    if (pivot !== c) {
      for (let k = 0; k < P; k++) [M[c * P + k], M[pivot * P + k]] = [M[pivot * P + k], M[c * P + k]];
      [v[c], v[pivot]] = [v[pivot], v[c]];
    }
    for (let r = c + 1; r < P; r++) {
      const f = M[r * P + c] / M[c * P + c];
      if (f === 0) continue;
      for (let k = c; k < P; k++) M[r * P + k] -= f * M[c * P + k];
      v[r] -= f * v[c];
    }
  }
  const x = new Float64Array(P);
  for (let c = P - 1; c >= 0; c--) {
    let s = v[c];
    for (let k = c + 1; k < P; k++) s -= M[c * P + k] * x[k];
    x[c] = Math.abs(M[c * P + c]) < 1e-12 ? 0 : s / M[c * P + c];
  }
  return x;
}

const scratch = new Float64Array(P);

/** The chance this shot goes in for an average Division I shooter. */
export function makeChance(model: Model, s: Shot): number {
  features(s, scratch);
  let z = 0;
  for (let j = 0; j < P; j++) z += scratch[j] * model.beta[j];
  return sigmoid(z);
}

// ── Adding shots up ────────────────────────────────────────────────

/** Running sums for one player or one side of one team. */
export type Tally = {
  n: number;
  /** Points actually scored. */
  pts: number;
  /** Expected points: the sum of every shot's value. */
  xpts: number;
  /** Sum of squared shot values, for how much the shot diet varies. */
  xsq: number;
  /** Variance of the points given the shots: sum of v^2 p (1 - p). */
  luck: number;
};

export const emptyTally = (): Tally => ({ n: 0, pts: 0, xpts: 0, xsq: 0, luck: 0 });

export function addShot(t: Tally, value: number, made: boolean, p: number) {
  const x = p * value;
  t.n++;
  if (made) t.pts += value;
  t.xpts += x;
  t.xsq += x * x;
  t.luck += value * value * p * (1 - p);
}

export type Rated = {
  n: number;
  /** Expected points per shot, as taken. */
  rawQuality: number;
  /** Points per shot beyond expected, as it happened. */
  rawMaking: number;
  /** The same two after shrinking toward the Division I average. */
  quality: number;
  making: number;
  /** quality + making: points per shot this player or team is good for. */
  total: number;
};

export type Prior = { mean: number; spread: number };

/**
 * Empirical Bayes shrinkage, the James-Stein way.
 *
 * Each observed figure is a true level plus noise, and the noise is known:
 * `noise(t)` is its variance for that many shots. The spread of true
 * levels across Division I (tau squared) is what's left of the observed
 * spread once the average noise is taken out (method of moments). Then
 *
 *     estimate = mean + (observed - mean) * tau^2 / (tau^2 + noise)
 *
 * so a figure built on few shots moves most of the way to the mean and
 * one built on many barely moves. Nothing here is a chosen weight: where
 * the data shows little real difference between teams, tau comes out
 * small and everything is pulled in hard.
 */
export function shrink<K>(
  tallies: Map<K, Tally>,
  observed: (t: Tally) => number,
  noise: (t: Tally) => number,
): { prior: Prior; value: Map<K, number> } {
  let w = 0;
  let sum = 0;
  for (const t of tallies.values()) {
    if (!t.n) continue;
    w += t.n;
    sum += t.n * observed(t);
  }
  const mean = w ? sum / w : 0;
  let excess = 0;
  let counted = 0;
  for (const t of tallies.values()) {
    const s2 = t.n ? noise(t) : Infinity;
    // One shot says nothing about how much a diet varies.
    if (!Number.isFinite(s2)) continue;
    excess += t.n * ((observed(t) - mean) ** 2 - s2);
    counted += t.n;
  }
  const tau2 = Math.max(0, counted ? excess / counted : 0);
  const value = new Map<K, number>();
  for (const [k, t] of tallies) {
    if (!t.n) continue;
    const s2 = noise(t);
    const keep = Number.isFinite(s2) && tau2 + s2 > 0 ? tau2 / (tau2 + s2) : 0;
    value.set(k, mean + (observed(t) - mean) * keep);
  }
  return { prior: { mean, spread: Math.sqrt(tau2) }, value };
}

/** Noise in a shot-quality average: the diet's own variance over n. */
const qualityNoise = (t: Tally) => {
  if (t.n < 2) return Infinity;
  const mean = t.xpts / t.n;
  return Math.max(0, t.xsq / t.n - mean * mean) / (t.n - 1);
};
/** Noise in shot making: the makes are coin flips with known odds. */
const makingNoise = (t: Tally) => t.luck / (t.n * t.n);

export function rate<K>(tallies: Map<K, Tally>): {
  rows: Map<K, Rated>;
  quality: Prior;
  making: Prior;
} {
  const q = shrink(tallies, (t) => t.xpts / t.n, qualityNoise);
  const m = shrink(tallies, (t) => (t.pts - t.xpts) / t.n, makingNoise);
  const rows = new Map<K, Rated>();
  for (const [k, t] of tallies) {
    if (!t.n) continue;
    const quality = q.value.get(k)!;
    const making = m.value.get(k)!;
    rows.set(k, {
      n: t.n,
      rawQuality: t.xpts / t.n,
      rawMaking: (t.pts - t.xpts) / t.n,
      quality,
      making,
      total: quality + making,
    });
  }
  return { rows, quality: q.prior, making: m.prior };
}

/**
 * A 0-100 scale where 50 is the Division I average and every 10 points
 * is one standard deviation (a T-score). `sign` is -1 where lower is
 * better, as with points allowed.
 */
export function scale(values: number[], weights: number[], sign: 1 | -1 = 1): (v: number) => number {
  let w = 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    w += weights[i];
    sum += weights[i] * values[i];
  }
  const mean = w ? sum / w : 0;
  let ss = 0;
  for (let i = 0; i < values.length; i++) ss += weights[i] * (values[i] - mean) ** 2;
  const sd = w ? Math.sqrt(ss / w) : 0;
  return (v) => (sd > 0 ? clamp(50 + (sign * 10 * (v - mean)) / sd, 0, 100) : 50);
}

/** Pearson correlation; used to test how repeatable each number is. */
export function correlation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 3) return 0;
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i];
    mb += b[i];
  }
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += (a[i] - ma) * (b[i] - mb);
    saa += (a[i] - ma) ** 2;
    sbb += (b[i] - mb) ** 2;
  }
  return saa > 0 && sbb > 0 ? sab / Math.sqrt(saa * sbb) : 0;
}

// ── Teams, adjusted for who they played ────────────────────────────

/** Every shot one team took against one opponent, summed. */
export type Matchup = { off: number; def: number; tally: Tally };

export type TeamRatings = {
  offense: Map<number, Rated>;
  defense: Map<number, Rated>;
  /** Division I averages per shot: expected points, and points beyond them. */
  mean: { quality: number; making: number };
  /** How far apart teams truly are (tau) on each measure and side. */
  spread: { offQuality: number; offMaking: number; defQuality: number; defMaking: number };
};

/**
 * Splits every matchup into what the offense did and what the defense
 * allowed, for all teams at once.
 *
 * The model is  observed = average + offense_i + defense_j + noise  for
 * each shot, solved as a ridge regression: least squares with a penalty
 * that pulls every team effect toward zero. The penalty isn't picked by
 * hand. It is noise / tau^2, the ratio that makes ridge regression the
 * same thing as the empirical-Bayes estimate in shrink(), so a team's
 * number is corrected for its schedule and for its sample size in one
 * step. Solved by coordinate descent: each team's effect is re-estimated
 * from its shots after removing its opponents' current effects, round
 * and round until nothing moves.
 */
export function rateTeams(matchups: Matchup[]): TeamRatings {
  const off = new Map<number, Tally>();
  const def = new Map<number, Tally>();
  const all = emptyTally();
  const merge = (into: Tally, t: Tally) => {
    into.n += t.n;
    into.pts += t.pts;
    into.xpts += t.xpts;
    into.xsq += t.xsq;
    into.luck += t.luck;
  };
  const tallyOf = (m: Map<number, Tally>, k: number) => {
    let t = m.get(k);
    if (!t) m.set(k, (t = emptyTally()));
    return t;
  };
  for (const m of matchups) {
    merge(tallyOf(off, m.off), m.tally);
    merge(tallyOf(def, m.def), m.tally);
    merge(all, m.tally);
  }
  const N = Math.max(all.n, 1);
  const meanQ = all.xpts / N;
  const meanM = (all.pts - all.xpts) / N;
  // Per-shot noise: how much one shot's value varies, and how much luck
  // one shot's result carries.
  const noiseQ = Math.max(0, all.xsq / N - meanQ * meanQ);
  const noiseM = all.luck / N;

  const quality = (t: Tally) => t.xpts / t.n;
  const making = (t: Tally) => (t.pts - t.xpts) / t.n;
  const tau = {
    offQuality: shrink(off, quality, qualityNoise).prior.spread,
    offMaking: shrink(off, making, makingNoise).prior.spread,
    defQuality: shrink(def, quality, qualityNoise).prior.spread,
    defMaking: shrink(def, making, makingNoise).prior.spread,
  };

  const solveFor = (value: (t: Tally) => number, mean: number, noise: number, tauOff: number, tauDef: number) => {
    const lamOff = tauOff > 0 ? noise / (tauOff * tauOff) : Infinity;
    const lamDef = tauDef > 0 ? noise / (tauDef * tauDef) : Infinity;
    const o = new Map<number, number>([...off.keys()].map((k) => [k, 0]));
    const d = new Map<number, number>([...def.keys()].map((k) => [k, 0]));
    // Sum over a team's shots of (observed - average), by matchup.
    const cells = matchups.map((m) => ({ off: m.off, def: m.def, n: m.tally.n, sum: value(m.tally) - mean * m.tally.n }));
    for (let pass = 0; pass < 200; pass++) {
      let moved = 0;
      const acc = new Map<number, number>();
      if (Number.isFinite(lamOff)) {
        for (const c of cells) acc.set(c.off, (acc.get(c.off) ?? 0) + c.sum - c.n * d.get(c.def)!);
        for (const [k, s] of acc) {
          const next = s / (off.get(k)!.n + lamOff);
          moved = Math.max(moved, Math.abs(next - o.get(k)!));
          o.set(k, next);
        }
      }
      acc.clear();
      if (Number.isFinite(lamDef)) {
        for (const c of cells) acc.set(c.def, (acc.get(c.def) ?? 0) + c.sum - c.n * o.get(c.off)!);
        for (const [k, s] of acc) {
          const next = s / (def.get(k)!.n + lamDef);
          moved = Math.max(moved, Math.abs(next - d.get(k)!));
          d.set(k, next);
        }
      }
      if (moved < 1e-7) break;
    }
    return { o, d };
  };

  const q = solveFor((t) => t.xpts, meanQ, noiseQ, tau.offQuality, tau.defQuality);
  const m = solveFor((t) => t.pts - t.xpts, meanM, noiseM, tau.offMaking, tau.defMaking);

  const build = (side: Map<number, Tally>, qe: Map<number, number>, me: Map<number, number>) => {
    const out = new Map<number, Rated>();
    for (const [k, t] of side) {
      if (!t.n) continue;
      const ql = meanQ + qe.get(k)!;
      const mk = meanM + me.get(k)!;
      out.set(k, { n: t.n, rawQuality: quality(t), rawMaking: making(t), quality: ql, making: mk, total: ql + mk });
    }
    return out;
  };
  return {
    offense: build(off, q.o, m.o),
    defense: build(def, q.d, m.d),
    mean: { quality: meanQ, making: meanM },
    spread: tau,
  };
}

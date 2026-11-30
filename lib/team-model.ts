/**
 * The team rating model behind the Top 25.
 *
 * Pure arithmetic: no files, no network. scripts/project-2027.ts gathers
 * the games and the facts about each team and calls these; the page at
 * /rankings explains it in words.
 *
 * Two kinds of fit, both penalised least squares (ridge regression):
 *
 * 1. fitOnce(): a schedule-adjusted level for every team on one measure
 *    (scoring margin, turnover margin, ...). Every game is one equation,
 *
 *        value = h * site + level(home) - level(away) + noise
 *
 *    solved for all teams at once, with a penalty k * |level|^2 that
 *    pulls each team toward average. k is how many games of evidence
 *    "average" is worth: a team with n games keeps n / (n + k) of what
 *    its results show.
 *
 * 2. ridge(): the weights. Each game's margin is predicted from the
 *    difference between the two teams on every factor, using only what
 *    was known before it tipped, and the weights are whatever predicts
 *    best. No weight is chosen by hand.
 *
 * Both penalties are picked by cross-validation: the values that best
 * predict games left out of the fit.
 */

export type ModelGame = {
  /** Indexes into the team list. */
  home: number;
  away: number;
  /** Home minus away, points per 100 possessions. */
  margin: number;
  /** 1 on the home team's floor, 0 on a neutral one. */
  site: number;
};

export type Fit = {
  /** Points per 100 possessions a home floor is worth. */
  home: number;
  /** One weight per factor: points per 100 for one standard deviation. */
  beta: number[];
  /** Each team's form: results beyond what its factors predict. */
  form: number[];
  /** x.b for each team, before form. */
  expected: number[];
  /** expected + form, centred on the average team. */
  rating: number[];
  ku: number;
  kb: number;
};

/** Solves A x = b for a symmetric positive definite A, in place (Cholesky). */
function solveSpd(A: Float64Array, b: Float64Array, n: number): Float64Array {
  for (let j = 0; j < n; j++) {
    let d = A[j * n + j];
    for (let k = 0; k < j; k++) d -= A[j * n + k] * A[j * n + k];
    // Guard a direction with no information at all.
    d = Math.sqrt(Math.max(d, 1e-10));
    A[j * n + j] = d;
    for (let i = j + 1; i < n; i++) {
      let s = A[i * n + j];
      for (let k = 0; k < j; k++) s -= A[i * n + k] * A[j * n + k];
      A[i * n + j] = s / d;
    }
  }
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let s = b[i];
    for (let k = 0; k < i; k++) s -= A[i * n + k] * y[k];
    y[i] = s / A[i * n + i];
  }
  const x = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let s = y[i];
    for (let k = i + 1; k < n; k++) s -= A[k * n + i] * x[k];
    x[i] = s / A[i * n + i];
  }
  return x;
}

/**
 * One fit at fixed penalties. `offset` is a known head start per team in
 * rating points (our hand calls), taken out of the margins before the
 * fit and put back in the ratings after.
 */
export function fitOnce(
  games: ModelGame[],
  X: number[][],
  ku: number,
  kb: number,
  offset?: number[],
): Fit {
  const n = X.length;
  const k = n ? X[0].length : 0;
  const size = 1 + k + n;
  const A = new Float64Array(size * size);
  const rhs = new Float64Array(size);
  const idx = new Int32Array(k + 3);
  const val = new Float64Array(k + 3);

  for (const g of games) {
    // The few non-zero entries of this game's row.
    idx[0] = 0;
    val[0] = g.site;
    for (let j = 0; j < k; j++) {
      idx[1 + j] = 1 + j;
      val[1 + j] = X[g.home][j] - X[g.away][j];
    }
    idx[k + 1] = 1 + k + g.home;
    val[k + 1] = 1;
    idx[k + 2] = 1 + k + g.away;
    val[k + 2] = -1;
    const y = g.margin - (offset ? offset[g.home] - offset[g.away] : 0);
    for (let a = 0; a < k + 3; a++) {
      if (val[a] === 0) continue;
      rhs[idx[a]] += val[a] * y;
      for (let c = 0; c < k + 3; c++) A[idx[a] * size + idx[c]] += val[a] * val[c];
    }
  }
  for (let j = 0; j < k; j++) A[(1 + j) * size + (1 + j)] += kb;
  for (let i = 0; i < n; i++) A[(1 + k + i) * size + (1 + k + i)] += ku;
  // A season with no true home games still needs a solvable home term.
  A[0] += 1e-6;

  const w = solveSpd(A, rhs, size);
  const beta = [...w.slice(1, 1 + k)];
  const form = [...w.slice(1 + k)];
  const expected = X.map((row, i) => row.reduce((s, x, j) => s + x * beta[j], 0) + (offset?.[i] ?? 0));
  const raw = expected.map((e, i) => e + form[i]);
  const mean = raw.reduce((s, v) => s + v, 0) / Math.max(n, 1);
  return { home: w[0], beta, form, expected, rating: raw.map((v) => v - mean), ku, kb };
}

/** What a fit expects the home margin of a game to be. */
export const predict = (fit: Fit, g: Pick<ModelGame, "home" | "away" | "site">) =>
  fit.home * g.site + fit.rating[g.home] - fit.rating[g.away];

const KU_GRID = [1, 2, 3, 4, 6, 8, 12, 18, 27, 40, 60];
const FOLDS = 5;

/** Root mean squared error on each fold's held-out games, for one model. */
export function crossValidate(
  games: ModelGame[],
  fitter: (train: ModelGame[]) => (g: ModelGame) => number,
): number {
  let ss = 0;
  let count = 0;
  for (let f = 0; f < FOLDS; f++) {
    const train = games.filter((_, i) => i % FOLDS !== f);
    const test = games.filter((_, i) => i % FOLDS === f);
    if (!train.length || !test.length) continue;
    const guess = fitter(train);
    for (const g of test) {
      ss += (g.margin - guess(g)) ** 2;
      count++;
    }
  }
  return count ? Math.sqrt(ss / count) : 0;
}

/** Standard scores; a missing value sits at the average. */
export function standardize(values: (number | null | undefined)[]): number[] {
  const known = values.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (known.length < 2) return values.map(() => 0);
  const mean = known.reduce((s, v) => s + v, 0) / known.length;
  const sd = Math.sqrt(known.reduce((s, v) => s + (v - mean) ** 2, 0) / known.length);
  return values.map((v) => (typeof v === "number" && Number.isFinite(v) && sd > 0 ? (v - mean) / sd : 0));
}

// ── Weights ────────────────────────────────────────────────────────

export type Weights = {
  /** One per column of the design matrix. */
  beta: number[];
  penalty: number;
  /** Typical miss on rows held out of the fit. */
  cvError: number;
  rows: number;
};

function ridgeOnce(rows: number[][], y: number[], penalty: number, free: number): number[] {
  const k = rows[0]?.length ?? 0;
  const A = new Float64Array(k * k);
  const b = new Float64Array(k);
  for (let r = 0; r < rows.length; r++) {
    const x = rows[r];
    for (let i = 0; i < k; i++) {
      if (x[i] === 0) continue;
      b[i] += x[i] * y[r];
      for (let j = 0; j < k; j++) A[i * k + j] += x[i] * x[j];
    }
  }
  // The first `free` columns (the home edge) aren't penalised.
  for (let i = 0; i < k; i++) A[i * k + i] += i < free ? 1e-6 : penalty;
  return [...solveSpd(A, b, k)];
}

const dot = (x: number[], beta: number[]) => x.reduce((s, v, i) => s + v * beta[i], 0);

const PENALTIES = [1, 3, 10, 30, 100, 300, 1000];

/**
 * Ridge regression with the penalty chosen by five-fold cross-validation.
 * Rows should arrive in a fixed order so the folds don't change between
 * runs on the same data.
 */
export function ridge(rows: number[][], y: number[], free = 1): Weights {
  let best = { penalty: PENALTIES[3], err: Infinity };
  if (rows.length >= 50) {
    for (const penalty of PENALTIES) {
      let ss = 0;
      for (let f = 0; f < FOLDS; f++) {
        const keep = (_: unknown, i: number) => i % FOLDS !== f;
        const beta = ridgeOnce(rows.filter(keep), y.filter(keep), penalty, free);
        for (let i = f; i < rows.length; i += FOLDS) ss += (y[i] - dot(rows[i], beta)) ** 2;
      }
      const err = Math.sqrt(ss / rows.length);
      if (err < best.err) best = { penalty, err };
    }
  }
  return {
    beta: rows.length ? ridgeOnce(rows, y, best.penalty, free) : [],
    penalty: best.penalty,
    cvError: Number.isFinite(best.err) ? best.err : 0,
    rows: rows.length,
  };
}

/** The penalty for fitOnce() that best predicts held-out games on one measure. */
export function chooseK(games: ModelGame[], teams: number): number {
  const X = Array.from({ length: teams }, () => [] as number[]);
  let best = { k: KU_GRID[4], err: Infinity };
  if (games.length < 50) return best.k;
  for (const k of KU_GRID) {
    const err = crossValidate(games, (train) => {
      const fit = fitOnce(train, X, k, 1);
      return (g) => predict(fit, g);
    });
    if (err < best.err) best = { k, err };
  }
  return best.k;
}

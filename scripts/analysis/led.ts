/**
 * Share of minutes led, adjusted for opponent: the plain share, the
 * share against top-100 opponents only, and actual minus expected, where
 * expected comes from the gap in our ratings and the floor.
 *
 *   npm run analysis -- led [--team Indiana]
 *
 * Read-only. Ties count as neither side leading.
 */

import { elapsed } from "./niche";
import { type Options, context, countedGames, events, neutralGames, option, timeline } from "./shared";

export type FlowRow = { game: number; date: string; team: number; opp: number; site: "home" | "away" | "neutral"; led: number; tied: number; trailed: number; total: number; won: boolean; expected: number };

export async function flowRows(o: Options): Promise<{ rows: FlowRow[]; ctx: ReturnType<typeof context> }> {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const tl = timeline(ev);
  const games = countedGames(ctx, ev, tl);
  const neutral = neutralGames(o.season, [...games.values()]);
  const rows: FlowRow[] = [];
  for (const [id, g] of games) {
    const plays = tl.byGame.get(id) ?? [];
    const total = elapsed({ period: Math.max(2, ...plays.map((p) => p.period)), seconds: 0 });
    let home = 0;
    let away = 0;
    let at = 0;
    const time = { home: 0, tied: 0, away: 0 };
    for (const p of plays) {
      if (!p.made) continue;
      const t = elapsed(p);
      time[home > away ? "home" : home < away ? "away" : "tied"] += t - at;
      at = t;
      if (p.is_home) home += p.value;
      else away += p.value;
    }
    time[home > away ? "home" : home < away ? "away" : "tied"] += total - at;
    const n = neutral.has(id);
    rows.push({ game: id, date: g.start_date, team: g.home_team_id, opp: g.away_team_id, site: n ? "neutral" : "home", led: time.home, tied: time.tied, trailed: time.away, total, won: home > away, expected: 0 });
    rows.push({ game: id, date: g.start_date, team: g.away_team_id, opp: g.home_team_id, site: n ? "neutral" : "away", led: time.away, tied: time.tied, trailed: time.home, total, won: away > home, expected: 0 });
  }
  // Expected share led: a logistic curve on the rating gap and the floor, fitted
  // to every game (a share can't pass 100%, so a straight line won't do).
  const rating = (id: number) => (ctx.ratings.get(id) as unknown as { rating?: number } | undefined)?.rating ?? NaN;
  const x = (r: FlowRow) => [1, rating(r.team) - rating(r.opp), r.site === "home" ? 1 : r.site === "away" ? -1 : 0];
  const fit = rows.filter((r) => x(r).every(Number.isFinite));
  const beta = [0, 0, 0];
  const sig = (v: number[]) => 1 / (1 + Math.exp(-(beta[0] * v[0] + beta[1] * v[1] + beta[2] * v[2])));
  for (let step = 0; step < 30; step++) {
    const A = [0, 1, 2].map(() => [0, 0, 0]);
    const g = [0, 0, 0];
    for (const r of fit) {
      const v = x(r);
      const p = sig(v);
      for (let i = 0; i < 3; i++) {
        g[i] += v[i] * (r.led / r.total - p);
        for (let j = 0; j < 3; j++) A[i][j] += v[i] * v[j] * p * (1 - p);
      }
    }
    for (let i = 0; i < 3; i++)
      for (let k = i + 1; k < 3; k++) {
        const f = A[k][i] / A[i][i];
        for (let j = i; j < 3; j++) A[k][j] -= f * A[i][j];
        g[k] -= f * g[i];
      }
    const d = [0, 0, 0];
    for (let i = 2; i >= 0; i--) d[i] = (g[i] - [0, 1, 2].filter((j) => j > i).reduce((t, j) => t + A[i][j] * d[j], 0)) / A[i][i];
    for (let i = 0; i < 3; i++) beta[i] += d[i];
  }
  for (const r of rows) r.expected = x(r).every(Number.isFinite) ? sig(x(r)) : NaN;
  return { rows, ctx };
}

export async function led(o: Options) {
  const { rows, ctx } = await flowRows(o);
  const focus = option("--team") ?? "Indiana";
  const pc = (v: number) => `${(100 * v).toFixed(1)}%`;
  const rk = (id: number) => ctx.ratings.get(id)?.rk ?? 999;
  const by = (list: FlowRow[]) => {
    const m = new Map<number, FlowRow[]>();
    for (const r of list) m.set(r.team, [...(m.get(r.team) ?? []), r]);
    return m;
  };
  const share = (l: FlowRow[]) => l.reduce((s, r) => s + r.led, 0) / l.reduce((s, r) => s + r.total, 0);
  const print = (title: string, list: { id: number; cells: string[] }[], n = 10) => {
    console.log(`\n${title}`);
    list.slice(0, n).forEach((r, i) => console.log(`${String(i + 1).padStart(3)}. ${ctx.school(r.id).padEnd(18)} ${r.cells.join("  ")}`));
    const at = list.findIndex((r) => ctx.school(r.id) === focus);
    if (at >= 0) console.log(`  ${focus}: ${at + 1} of ${list.length}   ${list[at].cells.join("  ")}`);
    else console.log(`  ${focus}: not in this list`);
  };
  let a = 0;
  let c = 0;
  for (const r of rows) (a += r.led), (c += r.trailed);
  console.log(`${rows.length / 2} games. Seconds led by one side ${a}, trailed by the other ${c}: ${a === c ? "equal" : "NOT EQUAL"}.`);

  const all = by(rows);
  const raw = [...all].filter(([id, l]) => ctx.notable(id) && l.length >= 5).map(([id, l]) => ({ id, v: share(l), cells: [pc(share(l)), `${l.length} games`] })).sort((p, q) => q.v - p.v);
  print("1. Share of minutes led, all games (high-major or ranked, 5+ games)", raw);

  const top = by(rows.filter((r) => rk(r.opp) <= 100));
  const cut = [...top].filter(([id, l]) => ctx.notable(id) && l.length >= 3).map(([id, l]) => ({ id, v: share(l), n: l.length, cells: [pc(share(l)), `${l.length} games${l.length < 5 ? "  (under 5)" : ""}`] })).sort((p, q) => q.v - p.v);
  print("2. Against top-100 opponents only (3+ such games)", cut);
  print("2b. Same, 5+ such games", cut.filter((r) => r.n >= 5));
  const everyone = [...top].filter(([, l]) => l.length >= 5).map(([id, l]) => ({ id, v: share(l), cells: [pc(share(l)), `${l.length} games`] })).sort((p, q) => q.v - p.v);
  print("2c. Same, all of Division I, 5+ such games", everyone, 5);

  const adj = [...all].filter(([id, l]) => ctx.notable(id) && l.length >= 5).map(([id, l]) => {
    const ok = l.filter((r) => Number.isFinite(r.expected));
    const act = ok.reduce((s, r) => s + r.led / r.total, 0) / ok.length;
    const exp = ok.reduce((s, r) => s + r.expected, 0) / ok.length;
    return { id, v: act - exp, cells: [`raw ${pc(act)}`, `expected ${pc(exp)}`, `${act - exp >= 0 ? "+" : ""}${(100 * (act - exp)).toFixed(1)}`, `${ok.length} games`] };
  }).sort((p, q) => q.v - p.v);
  print("3. Minutes led above expected (rating gap and floor; high-major or ranked, 5+ games)", adj);
  const adjAll = [...all].filter(([, l]) => l.length >= 5).map(([id, l]) => {
    const ok = l.filter((r) => Number.isFinite(r.expected));
    const v = ok.reduce((s, r) => s + r.led / r.total - r.expected, 0) / ok.length;
    return { id, v, cells: [`${v >= 0 ? "+" : ""}${(100 * v).toFixed(1)}`, `${ok.length} games`] };
  }).sort((p, q) => q.v - p.v);
  print("3b. Same, all of Division I", adjAll, 5);

  const id = [...ctx.teams.values()].find((t) => t.school === focus)?.id;
  console.log(`\n4. ${focus}, game by game`);
  for (const r of (all.get(id ?? -1) ?? []).sort((p, q) => p.date.localeCompare(q.date)))
    console.log(`  ${r.date.slice(5, 10)}  ${r.site.padEnd(7)} ${ctx.school(r.opp).padEnd(22)} No. ${String(rk(r.opp)).padEnd(4)} ${r.won ? "W" : "L"}  led ${pc(r.led / r.total).padStart(6)}  expected ${pc(r.expected).padStart(6)}`);
}

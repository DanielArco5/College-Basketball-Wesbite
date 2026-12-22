/**
 * Share of minutes led, adjusted for opponent: the plain share, the
 * share against top-100 opponents only, and actual minus expected, where
 * expected comes from the gap in our ratings and the floor.
 *
 *   npm run analysis -- led [--team Indiana]
 *
 * Read-only. Ties count as neither side leading.
 */

import { type FlowRow, gameFlow } from "../game-flow";
import { type Options, context, events, neutralGames, option } from "./shared";

export type { FlowRow };

/** The season's game flow from the cached events (scripts/game-flow.ts does the work). */
export async function flowRows(o: Options): Promise<{ rows: FlowRow[]; ctx: ReturnType<typeof context> }> {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const rows = gameFlow({
    games: ev.games,
    plays: [
      ...ev.shots.map((s) => ({ game_id: s.game_id, team_id: s.team_id, period: s.period, seconds: s.seconds_remaining, made: s.made, value: s.score_value === 3 ? 3 : 2, order: s.play_id ?? 0 })),
      ...ev.fts.map((f) => ({ game_id: f.game_id, team_id: f.team_id, period: f.period, seconds: f.seconds_remaining, made: f.made, value: 1, order: f.play_id ?? 0 })),
    ],
    d1: ctx.d1,
    neutral: neutralGames(o.season, ev.games),
    rating: (id) => (ctx.ratings.get(id) as unknown as { rating?: number } | undefined)?.rating,
    rank: (id) => ctx.ratings.get(id)?.rk,
    conference: (id) => ctx.teams.get(id)?.conference ?? "",
  });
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

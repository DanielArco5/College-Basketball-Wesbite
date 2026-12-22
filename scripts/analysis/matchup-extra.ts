/**
 * The second half of `npm run analysis -- matchup`: numbers that need
 * more than one team's own shots.
 *
 *   opponent-adjusted   what each opponent did against this team, set
 *                       against what that opponent does in its other games
 *   segments            scoring margin by five-minute stretch of the game
 *   unbeatens           who is left, and the best meeting of unbeatens so far
 *   player ranks        where each rotation player's shot profile sits in D-I
 */

import { BASKET_X_FT, BASKET_Y_FT } from "../../lib/court";
import { makeChance, type Model } from "../../lib/shot-quality";
import type { Context, Events, Game, Timeline } from "./shared";

const div = (a: number, b: number) => (b ? a / b : NaN);

export function extras(ctx: Context, ev: Events, tl: Timeline, games: Map<number, Game>, model: Model, A: number, B: number) {
  const out: Record<string, unknown> = {};
  const name = (id: number) => ctx.school(id);

  // ── Opponent-adjusted shooting ──
  // Per team and game: shots, points, threes. Then for team T's defense: each
  // opponent's line against T, against that opponent's line in all its other games.
  type Line = { n: number; pts: number; t_n: number; t_m: number; rim_n: number; rim_m: number; two_n: number; two_m: number };
  const blank = (): Line => ({ n: 0, pts: 0, t_n: 0, t_m: 0, rim_n: 0, rim_m: 0, two_n: 0, two_m: 0 });
  const byTeamGame = new Map<string, Line>();
  const season = new Map<number, Line>();
  const addTo = (l: Line, m: Line) => (Object.keys(l) as (keyof Line)[]).forEach((k) => (l[k] += m[k]));
  for (const [id] of games) {
    for (const p of tl.byGame.get(id) ?? []) {
      if (p.kind !== "fg" || !p.shot) continue;
      const k = `${p.team_id}|${id}`;
      const l = byTeamGame.get(k) ?? byTeamGame.set(k, blank()).get(k)!;
      const three = p.value === 3;
      l.n++;
      l.pts += p.made ? p.value : 0;
      if (three) (l.t_n++, (l.t_m += p.made ? 1 : 0));
      else (l.two_n++, (l.two_m += p.made ? 1 : 0));
      if (p.shot.zone === "restricted_area") (l.rim_n++, (l.rim_m += p.made ? 1 : 0));
    }
  }
  for (const [k, l] of byTeamGame) {
    const t = Number(k.split("|")[0]);
    addTo(season.get(t) ?? season.set(t, blank()).get(t)!, l);
  }
  const adj = new Map<number, { def_pps: number; def_three: number; def_rim: number; def_two: number; off_pps: number; off_three: number; off_rim: number; games: number }>();
  const teams = new Set([...games.values()].flatMap((g) => [g.home_team_id, g.away_team_id]));
  for (const T of teams) {
    const mine = [...games.values()].filter((g) => g.home_team_id === T || g.away_team_id === T);
    if (mine.length < 5) continue;
    // Sum of (actual vs T) and (what the same shot counts would yield at the opponent's other-games rates).
    const acc = { d_pts: 0, d_exp: 0, d_n: 0, d_tm: 0, d_texp: 0, d_tn: 0, d_rm: 0, d_rexp: 0, d_rn: 0, d_2m: 0, d_2exp: 0, d_2n: 0, o_pts: 0, o_exp: 0, o_n: 0, o_tm: 0, o_texp: 0, o_tn: 0, o_rm: 0, o_rexp: 0, o_rn: 0 };
    for (const g of mine) {
      const O = g.home_team_id === T ? g.away_team_id : g.home_team_id;
      const vs = byTeamGame.get(`${O}|${g.id}`);
      const own = byTeamGame.get(`${T}|${g.id}`);
      const oSeason = season.get(O);
      if (!vs || !own || !oSeason) continue;
      // The opponent's offense elsewhere.
      const rest = blank();
      addTo(rest, oSeason);
      (Object.keys(rest) as (keyof Line)[]).forEach((k) => (rest[k] -= vs[k]));
      if (rest.n >= 100) {
        acc.d_pts += vs.pts; acc.d_exp += vs.n * div(rest.pts, rest.n); acc.d_n += vs.n;
        if (rest.t_n >= 30) (acc.d_tm += vs.t_m, acc.d_texp += vs.t_n * div(rest.t_m, rest.t_n), acc.d_tn += vs.t_n);
        if (rest.rim_n >= 30) (acc.d_rm += vs.rim_m, acc.d_rexp += vs.rim_n * div(rest.rim_m, rest.rim_n), acc.d_rn += vs.rim_n);
        if (rest.two_n >= 50) (acc.d_2m += vs.two_m, acc.d_2exp += vs.two_n * div(rest.two_m, rest.two_n), acc.d_2n += vs.two_n);
      }
      // The opponent's defense elsewhere: what every other team did against O.
      const allowed = blank();
      for (const g2 of games.values()) {
        if (g2.id === g.id || (g2.home_team_id !== O && g2.away_team_id !== O)) continue;
        const other = g2.home_team_id === O ? g2.away_team_id : g2.home_team_id;
        const l = byTeamGame.get(`${other}|${g2.id}`);
        if (l) addTo(allowed, l);
      }
      if (allowed.n >= 100) {
        acc.o_pts += own.pts; acc.o_exp += own.n * div(allowed.pts, allowed.n); acc.o_n += own.n;
        if (allowed.t_n >= 30) (acc.o_tm += own.t_m, acc.o_texp += own.t_n * div(allowed.t_m, allowed.t_n), acc.o_tn += own.t_n);
        if (allowed.rim_n >= 30) (acc.o_rm += own.rim_m, acc.o_rexp += own.rim_n * div(allowed.rim_m, allowed.rim_n), acc.o_rn += own.rim_n);
      }
    }
    adj.set(T, {
      def_pps: div(acc.d_pts - acc.d_exp, acc.d_n), def_three: div(acc.d_tm - acc.d_texp, acc.d_tn), def_rim: div(acc.d_rm - acc.d_rexp, acc.d_rn), def_two: div(acc.d_2m - acc.d_2exp, acc.d_2n),
      off_pps: div(acc.o_pts - acc.o_exp, acc.o_n), off_three: div(acc.o_tm - acc.o_texp, acc.o_tn), off_rim: div(acc.o_rm - acc.o_rexp, acc.o_rn), games: mine.length,
    });
  }
  const rank = <T,>(m: Map<number, T>, key: (r: T) => number, id: number, high: boolean) => {
    const v = key(m.get(id)!);
    return 1 + [...m.values()].filter((r) => Number.isFinite(key(r)) && (high ? key(r) > v : key(r) < v)).length;
  };
  console.log(`\nOPPONENT-ADJUSTED (${adj.size} teams): this team's games against what each opponent does in its other games`);
  const adjRows: Record<string, unknown>[] = [];
  for (const [label, key, high, fmt] of [
    ["Opponents' points per shot vs them, minus those opponents' usual", (r: NonNullable<ReturnType<typeof adj.get>>) => r.def_pps, false, 3],
    ["Opponents' 3P% vs them, minus usual", (r) => r.def_three, false, 3],
    ["Opponents' rim FG% vs them, minus usual", (r) => r.def_rim, false, 3],
    ["Opponents' 2P% vs them, minus usual", (r) => r.def_two, false, 3],
    ["Own points per shot, minus what those defenses usually allow", (r) => r.off_pps, true, 3],
    ["Own 3P%, minus what those defenses usually allow", (r) => r.off_three, true, 3],
    ["Own rim FG%, minus what those defenses usually allow", (r) => r.off_rim, true, 3],
  ] as [string, (r: NonNullable<ReturnType<typeof adj.get>>) => number, boolean, number][]) {
    const row = { stat: label, [name(A)]: key(adj.get(A)!).toFixed(fmt), [`${name(A)} rank`]: rank(adj, key, A, high), [name(B)]: key(adj.get(B)!).toFixed(fmt), [`${name(B)} rank`]: rank(adj, key, B, high) };
    adjRows.push(row);
    console.log(`  ${label.padEnd(64)} ${name(A)} ${String(row[name(A)]).padStart(7)} (No. ${row[`${name(A)} rank`]})   ${name(B)} ${String(row[name(B)]).padStart(7)} (No. ${row[`${name(B)} rank`]})`);
  }
  out.opponent_adjusted = adjRows;

  // ── Five-minute segments ──
  const seg = new Map<number, number[][]>(); // team -> [for, against] per 8 segments
  for (const [id, g] of games) {
    for (const p of tl.byGame.get(id) ?? []) {
      if (!p.made || p.period > 2) continue;
      const i = (p.period - 1) * 4 + Math.min(3, Math.floor((1200 - p.seconds) / 300));
      for (const [t, mine] of [[p.team_id, true], [p.opponent_id, false]] as const) {
        const s = seg.get(t) ?? seg.set(t, [new Array(8).fill(0), new Array(8).fill(0)]).get(t)!;
        s[mine ? 0 : 1][i] += p.value;
      }
    }
    void g;
  }
  const gamesPlayed = new Map<number, number>();
  for (const g of games.values()) for (const t of [g.home_team_id, g.away_team_id]) gamesPlayed.set(t, (gamesPlayed.get(t) ?? 0) + 1);
  const labels = ["1H 20-15", "1H 15-10", "1H 10-5", "1H 5-0", "2H 20-15", "2H 15-10", "2H 10-5", "2H 5-0"];
  console.log(`\nSCORING MARGIN PER GAME BY FIVE-MINUTE STRETCH (regulation), with D-I rank`);
  const segRows: Record<string, unknown>[] = [];
  const eligible = [...seg.keys()].filter((t) => (gamesPlayed.get(t) ?? 0) >= 5);
  for (let i = 0; i < 8; i++) {
    const net = (t: number) => (seg.get(t)![0][i] - seg.get(t)![1][i]) / gamesPlayed.get(t)!;
    const r = (t: number) => 1 + eligible.filter((x) => net(x) > net(t)).length;
    segRows.push({ stretch: labels[i], [name(A)]: +net(A).toFixed(2), [`${name(A)} rank`]: r(A), [name(B)]: +net(B).toFixed(2), [`${name(B)} rank`]: r(B) });
    console.log(`  ${labels[i].padEnd(10)} ${name(A)} ${net(A).toFixed(2).padStart(6)} (No. ${String(r(A)).padStart(3)})  for ${(seg.get(A)![0][i] / gamesPlayed.get(A)!).toFixed(1)} against ${(seg.get(A)![1][i] / gamesPlayed.get(A)!).toFixed(1)}   ${name(B)} ${net(B).toFixed(2).padStart(6)} (No. ${String(r(B)).padStart(3)})  for ${(seg.get(B)![0][i] / gamesPlayed.get(B)!).toFixed(1)} against ${(seg.get(B)![1][i] / gamesPlayed.get(B)!).toFixed(1)}`);
  }
  out.segments = segRows;

  // ── Unbeatens ──
  const finals = ev.games.filter((g) => g.status === "final" && g.home_points != null && g.away_points != null).sort((a, b) => a.start_date.localeCompare(b.start_date));
  const rec = new Map<number, [number, number]>();
  const meetings: { date: string; home: string; away: string; records: string; combined: number }[] = [];
  for (const g of finals) {
    const h = rec.get(g.home_team_id) ?? [0, 0];
    const a = rec.get(g.away_team_id) ?? [0, 0];
    if (ctx.d1.has(g.home_team_id) && ctx.d1.has(g.away_team_id) && h[1] === 0 && a[1] === 0 && h[0] >= 5 && a[0] >= 5)
      meetings.push({ date: g.start_date.slice(0, 10), home: name(g.home_team_id), away: name(g.away_team_id), records: `${h[0]}-0 v ${a[0]}-0`, combined: h[0] + a[0] });
    const hw = g.home_points! > g.away_points!;
    rec.set(g.home_team_id, [h[0] + (hw ? 1 : 0), h[1] + (hw ? 0 : 1)]);
    rec.set(g.away_team_id, [a[0] + (hw ? 0 : 1), a[1] + (hw ? 1 : 0)]);
  }
  const unbeaten = [...rec].filter(([t, r]) => ctx.d1.has(t) && r[1] === 0 && r[0] >= 5).map(([t, r]) => `${name(t)} ${r[0]}-0`).sort((a, b) => Number(b.split(" ").pop()!.split("-")[0]) - Number(a.split(" ").pop()!.split("-")[0]));
  console.log(`\nUNBEATEN D-I TEAMS (${unbeaten.length}): ${unbeaten.join(", ")}`);
  console.log(`Meetings of unbeatens (each 5-0 or better) so far, by combined wins:`);
  for (const m of meetings.sort((a, b) => b.combined - a.combined).slice(0, 8)) console.log(`  ${m.date}  ${m.away} at ${m.home}  ${m.records}`);
  out.unbeaten = unbeaten;
  out.unbeaten_meetings = meetings.slice(0, 8);

  // ── Player ranks in D-I ──
  type P = { team: number; n: number; pts: number; xpts: number; rim_n: number; rim_m: number; paint_n: number; paint_m: number; t_n: number; t_m: number; deep_n: number; deep_m: number; dunks: number; makes: number; unast: number; unast3: number; quick_pts: number };
  const pl = new Map<number, P>();
  for (const [id] of games) {
    for (const p of tl.byGame.get(id) ?? []) {
      if (p.kind !== "fg" || !p.shot || p.player_id == null) continue;
      const sh = p.shot;
      const r = pl.get(p.player_id) ?? pl.set(p.player_id, { team: p.team_id, n: 0, pts: 0, xpts: 0, rim_n: 0, rim_m: 0, paint_n: 0, paint_m: 0, t_n: 0, t_m: 0, deep_n: 0, deep_m: 0, dunks: 0, makes: 0, unast: 0, unast3: 0, quick_pts: 0 }).get(p.player_id)!;
      r.n++;
      r.pts += p.made ? p.value : 0;
      r.xpts += p.value * makeChance(model, { type: sh.play_type, value: p.value, made: sh.made, x: sh.x, y: sh.y, secondsLeft: sh.seconds_remaining });
      const d = sh.x == null || sh.y == null ? null : Math.hypot(sh.x - BASKET_X_FT, sh.y - BASKET_Y_FT);
      if (sh.zone === "restricted_area") (r.rim_n++, (r.rim_m += p.made ? 1 : 0));
      if (sh.zone === "paint_non_ra") (r.paint_n++, (r.paint_m += p.made ? 1 : 0));
      if (p.value === 3) {
        r.t_n++;
        r.t_m += p.made ? 1 : 0;
        if (d != null && d >= 25) (r.deep_n++, (r.deep_m += p.made ? 1 : 0));
      }
      if (sh.play_type === "DunkShot" && p.made) r.dunks++;
      if (p.made) (r.makes++, (r.unast += sh.assisted ? 0 : 1), (r.unast3 += p.value === 3 && !sh.assisted ? 1 : 0));
    }
  }
  const all = [...pl].filter(([, r]) => ctx.d1.has(r.team));
  const board = (title: string, pool: [number, P][], key: (r: P) => number, show: (r: P) => string, high = true) => {
    const sorted = [...pool].sort((a, b) => (high ? key(b[1]) - key(a[1]) : key(a[1]) - key(b[1])));
    const mine = sorted.map(([id, r], i) => ({ id, r, i })).filter((x) => x.r.team === A || x.r.team === B).slice(0, 6);
    console.log(`  ${title} (of ${pool.length}): ${mine.map((x) => `${ctx.names.get(x.id)} ${show(x.r)} No. ${1 + sorted.filter(([, q]) => (high ? key(q) > key(x.r) : key(q) < key(x.r))).length}`).join(" | ")}   [leader: ${ctx.names.get(sorted[0][0])}, ${name(sorted[0][1].team)} ${show(sorted[0][1])}]`);
    return mine.map((x) => ({ player: ctx.names.get(x.id), team: name(x.r.team), value: show(x.r), rank: 1 + sorted.filter(([, q]) => (high ? key(q) > key(x.r) : key(q) < key(x.r))).length, of: pool.length }));
  };
  console.log(`\nPLAYER RANKS IN D-I (games between D-I teams)`);
  out.player_ranks = {
    making_per_shot_60: board("Points per shot above expected, 60+ shots", all.filter(([, r]) => r.n >= 60), (r) => (r.pts - r.xpts) / r.n, (r) => `${((r.pts - r.xpts) / r.n >= 0 ? "+" : "") + ((r.pts - r.xpts) / r.n).toFixed(2)}`),
    pps_60: board("Points per shot, 60+ shots", all.filter(([, r]) => r.n >= 60), (r) => r.pts / r.n, (r) => (r.pts / r.n).toFixed(2)),
    rim_fg_25: board("Rim FG%, 25+ attempts", all.filter(([, r]) => r.rim_n >= 25), (r) => r.rim_m / r.rim_n, (r) => `${r.rim_m}/${r.rim_n}`),
    dunks: board("Dunks", all.filter(([, r]) => r.dunks >= 1), (r) => r.dunks, (r) => String(r.dunks)),
    paint_attempts: board("Paint (non-rim) attempts", all.filter(([, r]) => r.paint_n >= 1), (r) => r.paint_n, (r) => `${r.paint_m}/${r.paint_n}`),
    paint_fg_40: board("Paint (non-rim) FG%, 40+ attempts", all.filter(([, r]) => r.paint_n >= 40), (r) => r.paint_m / r.paint_n, (r) => `${r.paint_m}/${r.paint_n}`),
    threes_made: board("Threes made", all.filter(([, r]) => r.t_n >= 1), (r) => r.t_m, (r) => `${r.t_m}/${r.t_n}`),
    three_pct_60: board("3P%, 60+ attempts", all.filter(([, r]) => r.t_n >= 60), (r) => r.t_m / r.t_n, (r) => `${r.t_m}/${r.t_n}`),
    deep_made: board("Threes made from 25+ feet", all.filter(([, r]) => r.deep_n >= 1), (r) => r.deep_m, (r) => `${r.deep_m}/${r.deep_n}`),
    unassisted_makes: board("Unassisted makes", all.filter(([, r]) => r.makes >= 1), (r) => r.unast, (r) => `${r.unast} of ${r.makes}`),
    unassisted_share_40: board("Unassisted share of makes, 40+ makes", all.filter(([, r]) => r.makes >= 40), (r) => r.unast / r.makes, (r) => `${r.unast} of ${r.makes}`),
  };
  return out;
}

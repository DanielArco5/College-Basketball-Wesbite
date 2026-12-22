/**
 * A deep look at one game before it's played: both teams' shooting
 * profiles on offense and defense, each number with its Division I
 * percentile, and the same for the players who take the shots.
 *
 *   npm run analysis -- matchup --a "High Point" --b "LSU"
 *
 * Everything is computed from the season's shots and free throws (games
 * between two Division I teams), not read off the site's pages:
 *   where the shots come from and how often they go in, by zone
 *   what the shots were worth (the shot-quality model) and what was scored
 *   how far out, how many dunks, how many assisted, how many on the run
 *   first half against second half, and against the better opponents
 *
 * Percentile: the share of Division I teams with a lower number. For the
 * defensive columns a low number is usually the good one.
 * Writes analysis-out/matchup-<a>-<b>.json and prints the tables.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BASKET_X_FT, BASKET_Y_FT } from "../../lib/court";
import { makeChance } from "../../lib/shot-quality";
import { extras } from "./matchup-extra";
import { type Options, type Shot, OUT, context, countedGames, events, loadModel, option, timeline } from "./shared";

type Bag = Record<string, number>;
const bag = (): Bag => new Proxy({} as Bag, { get: (t, k: string) => t[k] ?? 0 });
const group = (zone: string | null) => (zone === "restricted_area" ? "rim" : zone === "paint_non_ra" ? "paint" : zone === "mid_range" ? "mid" : zone?.startsWith("corner_3") ? "c3" : zone ? "ab3" : "none");
const dist = (s: Shot) => (s.x == null || s.y == null ? null : Math.hypot(s.x - BASKET_X_FT, s.y - BASKET_Y_FT));
const div = (a: number, b: number) => (b ? a / b : NaN);

/** Everything counted about a set of shots. */
function count(b: Bag, s: Shot, xp: number, quick: boolean, tier: string) {
  const v = s.score_value === 3 ? 3 : 2;
  const g = group(s.zone);
  const d = dist(s);
  b.n++;
  b.pts += s.made ? v : 0;
  b.xpts += xp;
  b.fgm += s.made ? 1 : 0;
  b[`${g}_n`]++;
  b[`${g}_m`] += s.made ? 1 : 0;
  if (v === 3) (b.t_n++, (b.t_m += s.made ? 1 : 0));
  if (d != null) ((b.dist_n += 1), (b.dist += d));
  if (v === 3 && d != null) {
    b.tdist_n++;
    b.tdist += d;
    if (d >= 25) (b.deep_n++, (b.deep_m += s.made ? 1 : 0));
  }
  if (s.play_type === "DunkShot") b.dunk_n++;
  if (s.play_type === "LayUpShot") (b.lay_n++, (b.lay_m += s.made ? 1 : 0));
  if (s.play_type === "JumpShot" && v === 2) (b.j2_n++, (b.j2_m += s.made ? 1 : 0));
  if (s.made && s.assisted) b.ast++;
  if (s.made && v === 3) (b.m3++, (b.ast3 += s.assisted ? 1 : 0));
  if (s.made && g === "rim") b.astrim += s.assisted ? 1 : 0;
  if (quick) (b.quick_n++, (b.quick_pts += s.made ? v : 0));
  const h = s.period === 1 ? "h1" : "h2";
  b[`${h}_n`]++;
  b[`${h}_pts`] += s.made ? v : 0;
  b[`${tier}_n`]++;
  b[`${tier}_pts`] += s.made ? v : 0;
  b[`${tier}_x`] += xp;
  b[`${tier}_t_n`] += v === 3 ? 1 : 0;
  b[`${tier}_t_m`] += v === 3 && s.made ? 1 : 0;
}

/** The numbers shown, from the counts. */
function profile(b: Bag): Record<string, number> {
  const share = (k: string) => div(b[`${k}_n`], b.n);
  const fg = (k: string) => div(b[`${k}_m`], b[`${k}_n`]);
  return {
    shots: b.n,
    pts_per_shot: div(b.pts, b.n),
    efg: div(b.pts / 2, b.n),
    shot_quality: div(b.xpts, b.n),
    shot_making: div(b.pts - b.xpts, b.n),
    rim_share: share("rim"), rim_fg: fg("rim"),
    paint_share: share("paint"), paint_fg: fg("paint"),
    mid_share: share("mid"), mid_fg: fg("mid"),
    three_share: share("t"), three_fg: fg("t"),
    corner3_share: share("c3"), corner3_fg: fg("c3"),
    above_break3_share: share("ab3"), above_break3_fg: fg("ab3"),
    deep3_share_of_threes: div(b.deep_n, b.tdist_n), deep3_fg: fg("deep"),
    avg_shot_distance: div(b.dist, b.dist_n),
    avg_three_distance: div(b.tdist, b.tdist_n),
    dunk_share: share("dunk"),
    layup_fg: fg("lay"),
    two_pt_jumper_share: share("j2"), two_pt_jumper_fg: fg("j2"),
    assisted_share_of_makes: div(b.ast, b.fgm),
    assisted_share_of_threes: div(b.ast3, b.m3),
    assisted_share_at_rim: div(b.astrim, b.rim_m),
    quick_share: share("quick"), quick_pts_per_shot: div(b.quick_pts, b.quick_n),
    first_half_pps: div(b.h1_pts, b.h1_n), second_half_pps: div(b.h2_pts, b.h2_n),
    ft_rate: div(b.fta, b.n), ft_pct: div(b.ftm, b.fta),
    top100_shots: b.top_n, top100_pps: div(b.top_pts, b.top_n), top100_making: div(b.top_pts - b.top_x, b.top_n), top100_three_fg: div(b.top_t_m, b.top_t_n),
    rest_pps: div(b.rest_pts, b.rest_n), rest_three_fg: div(b.rest_t_m, b.rest_t_n),
  };
}

export async function matchup(o: Options) {
  const s = o.season;
  const ctx = context(s);
  const ev = await events(s, o.refresh);
  const tl = timeline(ev);
  const games = countedGames(ctx, ev, tl);
  const model = loadModel(s);
  const find = (name: string) => {
    const t = [...ctx.teams.values()].find((x) => x.school.toLowerCase() === name.toLowerCase());
    if (!t) throw new Error(`No team called ${name}`);
    return t.id;
  };
  const A = find(option("--a") ?? "");
  const B = find(option("--b") ?? "");
  const top100 = (id: number) => (ctx.ratings.get(id)?.rk ?? 999) <= 100;

  const off = new Map<number, Bag>();
  const def = new Map<number, Bag>();
  const players = new Map<number, { team: number; b: Bag }>();
  const get = (m: Map<number, Bag>, id: number) => m.get(id) ?? m.set(id, bag()).get(id)!;
  const gamesOf = new Map<number, Set<number>>();
  for (const [id] of games) {
    const plays = tl.byGame.get(id) ?? [];
    let prev: (typeof plays)[number] | null = null;
    for (const p of plays) {
      (gamesOf.get(p.team_id) ?? gamesOf.set(p.team_id, new Set()).get(p.team_id)!).add(id);
      if (p.kind === "fg" && p.shot) {
        const sh = p.shot;
        const xp = (sh.score_value === 3 ? 3 : 2) * makeChance(model, { type: sh.play_type, value: sh.score_value === 3 ? 3 : 2, made: sh.made, x: sh.x, y: sh.y, secondsLeft: sh.seconds_remaining });
        const quick = sh.play_type !== "TipShot" && !!prev && prev.team_id !== p.team_id && prev.period === p.period && prev.seconds - p.seconds >= 0 && prev.seconds - p.seconds <= 7;
        count(get(off, p.team_id), sh, xp, quick, top100(p.opponent_id) ? "top" : "rest");
        count(get(def, p.opponent_id), sh, xp, quick, top100(p.team_id) ? "top" : "rest");
        if (p.player_id != null && (p.team_id === A || p.team_id === B)) {
          const pl = players.get(p.player_id) ?? players.set(p.player_id, { team: p.team_id, b: bag() }).get(p.player_id)!;
          count(pl.b, sh, xp, quick, top100(p.opponent_id) ? "top" : "rest");
        }
      } else if (p.kind === "ft") {
        const o1 = get(off, p.team_id);
        const d1 = get(def, p.opponent_id);
        o1.fta++;
        d1.fta++;
        if (p.made) (o1.ftm++, d1.ftm++);
        if (p.player_id != null && players.has(p.player_id)) {
          const b = players.get(p.player_id)!.b;
          b.fta++;
          if (p.made) b.ftm++;
        }
      }
      prev = p;
    }
  }

  const ids = [...off.keys()].filter((id) => (gamesOf.get(id)?.size ?? 0) >= 5 && def.has(id));
  const offP = new Map(ids.map((id) => [id, profile(off.get(id)!)]));
  const defP = new Map(ids.map((id) => [id, profile(def.get(id)!)]));
  const pctile = (m: Map<number, Record<string, number>>, key: string, id: number) => {
    const v = m.get(id)![key];
    const all = [...m.values()].map((r) => r[key]).filter((x) => Number.isFinite(x));
    return Math.round((100 * all.filter((x) => x < v).length) / all.length);
  };
  const rankOf = (m: Map<number, Record<string, number>>, key: string, id: number, high = true) => {
    const v = m.get(id)![key];
    return 1 + [...m.values()].filter((r) => Number.isFinite(r[key]) && (high ? r[key] > v : r[key] < v)).length;
  };
  const show = (k: string, v: number) => (!Number.isFinite(v) ? "-" : /share|fg|efg|pct/.test(k) && !/pps|per/.test(k) ? `${(100 * v).toFixed(1)}%` : /distance/.test(k) ? v.toFixed(1) : Number.isInteger(v) ? String(v) : v.toFixed(3));
  const keys = Object.keys(profile(bag()));
  const side = (title: string, m: Map<number, Record<string, number>>) => {
    console.log(`\n${title} (${ids.length} D-I teams)\n  ${"".padEnd(26)}${ctx.school(A).padStart(14)}  pctl  rank ${ctx.school(B).padStart(14)}  pctl  rank`);
    for (const k of keys)
      console.log(`  ${k.padEnd(26)}${show(k, m.get(A)![k]).padStart(14)}  ${String(pctile(m, k, A)).padStart(4)}  ${String(rankOf(m, k, A)).padStart(4)} ${show(k, m.get(B)![k]).padStart(14)}  ${String(pctile(m, k, B)).padStart(4)}  ${String(rankOf(m, k, B)).padStart(4)}`);
  };
  for (const id of [A, B]) console.log(`${ctx.school(id)}: ${ctx.teamTag(id)}; ${gamesOf.get(id)!.size} games against D-I teams counted`);
  side("OFFENSE", offP);
  side("DEFENSE (what opponents do against them; low is usually good)", defP);

  const playerRows = [...players].filter(([, p]) => p.b.n >= 25).map(([id, p]) => ({ id, name: ctx.names.get(id) ?? String(id), team: ctx.school(p.team), p: profile(p.b), points: p.b.pts + p.b.ftm, fta: p.b.fta, ftm: p.b.ftm, made3: p.b.t_m, att3: p.b.t_n, rim: `${p.b.rim_m}/${p.b.rim_n}`, mid: `${p.b.mid_m}/${p.b.mid_n}`, paint: `${p.b.paint_m}/${p.b.paint_n}`, c3: `${p.b.c3_m}/${p.b.c3_n}`, deep: `${p.b.deep_m}/${p.b.deep_n}`, dunks: p.b.dunk_n, unassisted3: p.b.m3 - p.b.ast3, top: `${p.b.top_pts}/${p.b.top_n}` })).sort((a, b) => b.points - a.points);
  for (const id of [A, B]) {
    console.log(`\n${ctx.school(id)} players (25+ shots), games against D-I teams`);
    console.log("  player                     pts shots  pps   xpps  make+  rim      paint    mid      3s       corner3  deep3   dunks ast%  unast3 quick  FT       h1pps h2pps vsTop100(pts/shots)");
    for (const r of playerRows.filter((x) => x.team === ctx.school(id)))
      console.log(`  ${r.name.padEnd(25)} ${String(r.points).padStart(4)} ${String(r.p.shots).padStart(5)} ${r.p.pts_per_shot.toFixed(2).padStart(5)} ${r.p.shot_quality.toFixed(2).padStart(5)} ${(r.p.shot_making >= 0 ? "+" : "") + r.p.shot_making.toFixed(2)}  ${r.rim.padEnd(8)} ${r.paint.padEnd(8)} ${r.mid.padEnd(8)} ${`${r.made3}/${r.att3}`.padEnd(8)} ${r.c3.padEnd(8)} ${r.deep.padEnd(7)} ${String(r.dunks).padStart(4)} ${show("share", r.p.assisted_share_of_makes).padStart(6)} ${String(r.unassisted3).padStart(5)} ${String(Math.round(r.p.quick_share * r.p.shots)).padStart(5)}  ${`${r.ftm}/${r.fta}`.padEnd(8)} ${r.p.first_half_pps.toFixed(2)}  ${r.p.second_half_pps.toFixed(2)}  ${r.top}`);
  }

  const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const file = join(OUT, `matchup-${slug(ctx.school(A))}-${slug(ctx.school(B))}.json`);
  const pack = (id: number) => ({ team: ctx.school(id), tag: ctx.teamTag(id), games: gamesOf.get(id)!.size, offense: Object.fromEntries(keys.map((k) => [k, { value: offP.get(id)![k], percentile: pctile(offP, k, id), rank: rankOf(offP, k, id) }])), defense: Object.fromEntries(keys.map((k) => [k, { value: defP.get(id)![k], percentile: pctile(defP, k, id), rank_low: rankOf(defP, k, id, false) }])) });
  const extra = extras(ctx, ev, tl, games, model, A, B);
  writeFileSync(file, JSON.stringify({ generated: new Date().toISOString(), teams_ranked: ids.length, a: pack(A), b: pack(B), players: playerRows, ...extra }, null, 1));
  console.log(`\nWrote ${file}`);
}

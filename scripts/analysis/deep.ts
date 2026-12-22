/**
 * Tweet drafts from season-long trends and standing streaks, the kind a
 * box score doesn't show: a caption and a detailed chart each, written to
 * tweet-previews/deep/. Nothing is posted.
 *
 *   npm run analysis -- deep --refresh
 *
 * Send them with scripts/analysis/post.ts --dir deep --gap 22-48 --post.
 * Every "most" and "only" is computed over the whole season before it is
 * written, and a draft whose claim doesn't hold is left out.
 * Same rules as the other drafts: makes/attempts with a slash, no link in
 * the post, shot making only, nothing unkind about a player by name.
 */

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toPng } from "../tweet/render";
import { SITE_URL, xLength } from "../tweet/x";
import { type Flow, cellsCard, columnsCard, dumbbellCard, heatCard, lineCard, minutesCard, multiplesCard, slopeCard, stackedCard, stripCard, unitsCard } from "./charts";
import { elapsed } from "./niche";
import { type Game, type Options, context, countedGames, events, neutralGames, timeline } from "./shared";

type Draft = { slug: string; text: string; svg: string };
const site = "collegebasketballtalk.com";
const short = (team: string, max = 15) => (team.length > max ? `${team.slice(0, max - 1)}.` : team);
const pct = (v: number) => `${Math.round(100 * v)}%`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}`;

export async function deep(o: Options) {
  const s = o.season;
  const ctx = context(s);
  const ev = await events(s, o.refresh);
  const tl = timeline(ev);
  const counted = countedGames(ctx, ev, tl);
  const list = [...counted.values()].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const asOf = new Date(list[list.length - 1].start_date).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
  const out: Draft[] = [];
  const add = (slug: string, lines: string[], svg: string) => out.push({ slug, text: lines.join("\n\n"), svg });
  const record = (id: number) => (ctx.ratings.get(id) ? `${ctx.ratings.get(id)!.wins}-${ctx.ratings.get(id)!.losses}` : "");

  // ── Every team's games, in order ──
  type TG = { game: number; team: number; opp: number; date: string; fga: number; fgm: number; tm: number; ta: number; h1: number; h2: number; seg: number[]; pts: number };
  const tg = new Map<string, TG>();
  const row = (g: Game, team: number, opp: number) => {
    const k = `${g.id}|${team}`;
    let t = tg.get(k);
    if (!t) tg.set(k, (t = { game: g.id, team, opp, date: g.start_date, fga: 0, fgm: 0, tm: 0, ta: 0, h1: 0, h2: 0, seg: Array(10).fill(0), pts: 0 }));
    return t;
  };
  for (const g of list)
    for (const p of tl.byGame.get(g.id) ?? []) {
      const me = row(g, p.team_id, p.opponent_id);
      const them = row(g, p.opponent_id, p.team_id);
      if (p.kind === "fg") {
        me.fga++;
        if (p.made) me.fgm++;
        if (p.value === 3) (me.ta++, p.made && me.tm++);
      }
      if (!p.made) continue;
      me.pts += p.value;
      if (p.period === 1) (me.h1 += p.value), (them.h1 -= p.value);
      else if (p.period === 2) (me.h2 += p.value), (them.h2 -= p.value);
      if (p.period <= 2) {
        const k = Math.min(9, Math.floor(elapsed(p) / 240));
        me.seg[k] += p.value;
        them.seg[k] -= p.value;
      }
    }
  const byTeam = new Map<number, TG[]>();
  for (const t of tg.values()) byTeam.set(t.team, [...(byTeam.get(t.team) ?? []), t]);
  for (const l of byTeam.values()) l.sort((a, b) => a.date.localeCompare(b.date));
  const notable = [...byTeam.keys()].filter((id) => ctx.notable(id) && byTeam.get(id)!.length >= 8);
  const run = <T>(l: T[], f: (x: T) => boolean) => {
    let best = 0;
    let cur = 0;
    for (const x of l) (cur = f(x) ? cur + 1 : 0), (best = Math.max(best, cur));
    return { best, active: cur };
  };

  // ── A player who has reached 20 in every game ──
  type PG = { player: number; team: number; opp: number; date: string; pts: number };
  const pg = new Map<string, PG>();
  for (const g of ev.games)
    for (const p of tl.byGame.get(g.id) ?? []) {
      if (p.player_id == null) continue;
      const k = `${g.id}|${p.player_id}`;
      let r = pg.get(k);
      if (!r) pg.set(k, (r = { player: p.player_id, team: p.team_id, opp: p.opponent_id, date: g.start_date, pts: 0 }));
      if (p.made) r.pts += p.value;
    }
  const byPlayer = new Map<number, PG[]>();
  for (const r of pg.values()) if (ctx.names.has(r.player)) byPlayer.set(r.player, [...(byPlayer.get(r.player) ?? []), r]);
  for (const l of byPlayer.values()) l.sort((a, b) => a.date.localeCompare(b.date));
  const twenty = [...byPlayer.entries()].map(([id, l]) => ({ id, l, ...run(l, (x) => x.pts >= 20) })).sort((a, b) => b.active - a.active || b.l.length - a.l.length);
  if (twenty[0] && twenty[0].active >= 8 && twenty[0].active === twenty[0].l.length && twenty[0].active >= twenty[1].active + 3) {
    const t = twenty[0];
    const team = t.l[t.l.length - 1].team;
    const low = Math.min(...t.l.map((x) => x.pts));
    add("twenty-every-game", [
      `${ctx.names.get(t.id)} (${ctx.school(team)}) has played ${t.l.length} games this season.`,
      `He has scored 20 or more in all ${t.l.length}. His lowest: ${low}.`,
      `No other active streak in Division I is longer than ${twenty[1].active} games.`,
    ], cellsCard({
      tag: "20 OR MORE, GAME AFTER GAME",
      title: `${ctx.names.get(t.id)} has not had an off night`,
      subtitle: `Points in every game this season, for the six longest active 20-point streaks · through ${asOf}`,
      rows: twenty.slice(0, 6).map((x, i) => ({ label: ctx.names.get(x.id)!, sub: `${short(ctx.school(x.l[x.l.length - 1].team), 18)} · ${(sum(x.l.map((g) => g.pts)) / x.l.length).toFixed(1)} a game`, cells: x.l.map((g) => ({ text: String(g.pts), on: g.pts >= 20 })), total: String(x.active), lead: i === 0 })),
      onLabel: "20 or more",
      offLabel: "Under 20",
      totalLabel: "In a row",
      footer: `Division I, every game in the play-by-play, oldest first. · ${site}`,
    }));
  }

  // ── Where the points fall in a game ──
  const mins: [number, number][] = Array.from({ length: 40 }, () => [0, 0]);
  for (const g of list)
    for (const p of tl.byGame.get(g.id) ?? [])
      if (p.made && p.period <= 2) mins[Math.min(39, Math.floor(elapsed(p) / 60))][p.kind === "ft" ? 1 : 0] += p.value / list.length;
  const tot = mins.map((m) => m[0] + m[1]);
  const next = Math.max(...tot.slice(0, 39));
  if (tot[39] > 1.25 * next) {
    const rest = avg(tot.slice(1, 39));
    add("the-last-minute", [
      `The final minute of a college basketball game has ${tot[39].toFixed(1)} points in it. No other minute has more than ${next.toFixed(1)}.`,
      `${pct(mins[39][1] / tot[39])} of those points are free throws. For the rest of the game it is ${pct(sum(mins.slice(0, 39).map((m) => m[1])) / sum(tot.slice(0, 39)))}.`,
      `The slowest minute is the first: ${tot[0].toFixed(1)}.`,
    ], minutesCard({
      tag: `${list.length.toLocaleString("en-US")} GAMES, MINUTE BY MINUTE`,
      title: "The last minute is its own game",
      subtitle: `Points scored in each minute of regulation, both teams, per game · through ${asOf}`,
      columns: mins,
      partLabels: ["Field goals", "Free throws"],
      name: [39],
      axis: [{ at: 0, label: "Tip" }, { at: 10, label: "10:00 left in the half" }, { at: 20, label: "Halftime" }, { at: 30, label: "10:00 left" }, { at: 40, label: "Final" }],
      note: `A typical minute: ${rest.toFixed(1)} points · the first: ${tot[0].toFixed(1)}`,
      footer: `Games between Division I teams this season, overtime left out. · ${site}`,
    }));
  }

  // ── A team that found its three-point shot ──
  const split = notable.map((id) => {
    const l = byTeam.get(id)!;
    const k = Math.floor(l.length / 2);
    const part = (ll: TG[]) => ({ m: sum(ll.map((x) => x.tm)), a: sum(ll.map((x) => x.ta)) });
    const [a, b] = [part(l.slice(0, k)), part(l.slice(k))];
    return { id, l, k, a, b, change: b.m / b.a - a.m / a.a };
  }).sort((x, y) => y.change - x.change);
  if (split[0] && split[0].change >= 0.12 && split[0].change >= split[1].change + 0.02) {
    const t = split[0];
    const rolling = (l: TG[]) => l.slice(3).map((_, i) => sum(l.slice(i, i + 4).map((x) => x.tm)) / sum(l.slice(i, i + 4).map((x) => x.ta)));
    const mine = rolling(t.l);
    const d1 = sum([...tg.values()].map((x) => x.tm)) / sum([...tg.values()].map((x) => x.ta));
    add("found-its-three", [
      `${ctx.school(t.id)} shot ${pct(t.a.m / t.a.a)} from three in its first ${t.k} games: ${t.a.m}/${t.a.a}.`,
      `In the ${t.l.length - t.k} since: ${pct(t.b.m / t.b.a)}, ${t.b.m}/${t.b.a}.`,
      "No high-major or ranked team has turned its three-point shooting around more this season.",
    ], lineCard({
      tag: `${ctx.school(t.id).toUpperCase()} · ${record(t.id)}`,
      title: `${ctx.school(t.id)} found its three`,
      subtitle: `Three-point percentage over each four-game stretch of the season · through ${asOf}`,
      series: [
        ...notable.filter((id) => id !== t.id).map((id) => rolling(byTeam.get(id)!)).filter((v) => v.length >= mine.length).map((v) => ({ label: "", values: v.slice(-mine.length) })),
        { label: ctx.school(t.id), values: mine, lead: true },
      ],
      reference: { value: d1, label: `D-I: ${pct(d1)}` },
      show: pct,
      xLabel: "Stretch",
      leadLabel: ctx.school(t.id),
      restLabel: "Every other high-major or ranked team",
      footer: `Games between Division I teams. Each point is four games together. · ${site}`,
    }));
  }

  // ── Teams that change at halftime ──
  const halves = notable.map((id) => {
    const l = byTeam.get(id)!;
    return { id, n: l.length, h1: avg(l.map((x) => x.h1)), h2: avg(l.map((x) => x.h2)) };
  }).sort((a, b) => b.h2 - b.h1 - (a.h2 - a.h1));
  if (halves[0] && halves[0].h2 - halves[0].h1 >= 7 && halves[0].h1 < 0) {
    const t = halves[0];
    const fall = halves[halves.length - 1];
    const name = new Set([halves[1].id, halves[2].id, fall.id, halves[halves.length - 2].id]);
    add("second-half-team", [
      `${ctx.school(t.id)} is outscored by ${(-t.h1).toFixed(1)} points in the average first half.`,
      `It wins the average second half by ${t.h2.toFixed(1)}, and is ${record(t.id)}.`,
      `No high-major or ranked team improves more after halftime. The other way: ${ctx.school(fall.id)}, ${signed(fall.h1)} before the break and ${signed(fall.h2)} after.`,
    ], slopeCard({
      tag: "BEFORE AND AFTER THE BREAK",
      title: "Two different teams a night",
      subtitle: `Average scoring margin in each half, every high-major or ranked team · through ${asOf}`,
      rows: halves.map((x) => ({ label: ctx.school(x.id), from: x.h1, to: x.h2, lead: x === t, name: name.has(x.id) })),
      fromLabel: "First half",
      toLabel: "Second half",
      show: signed,
      footer: `Games between Division I teams, overtime left out. · ${site}`,
    }));
  }

  // ── The best four minutes in the country ──
  const segs = notable.flatMap((id) => {
    const l = byTeam.get(id)!;
    return Array.from({ length: 10 }, (_, k) => ({ id, k, v: avg(l.map((x) => x.seg[k])) }));
  }).sort((a, b) => b.v - a.v);
  if (segs[0] && segs[0].v >= 5 && segs[0].v >= segs[1].v + 0.2) {
    const b = segs[0];
    const rowsIds = [...new Set(segs.map((x) => x.id))].slice(0, 9);
    const marks = ["20:00", "16:00", "12:00", "8:00", "4:00", "the horn"];
    const half = b.k < 5 ? "first" : "second";
    const j = b.k % 5;
    const games = byTeam.get(b.id)!;
    const won = games.filter((x) => x.seg[b.k] > 0).length;
    add("best-four-minutes", [
      `${ctx.school(b.id)} outscores its opponents by ${b.v.toFixed(1)} points a game between ${marks[j]} and ${marks[j + 1]} of the ${half} half.`,
      `It has won that stretch in ${won} of ${games.length} games.`,
      "No high-major or ranked team owns any four minutes of a game like it.",
    ], heatCard({
      tag: "A GAME IN TEN PARTS",
      title: `${ctx.school(b.id)}'s four minutes`,
      subtitle: `Average scoring margin in each four-minute stretch · the nine teams with the strongest single stretch`,
      columns: ["20–16", "16–12", "12–8", "8–4", "4–0", "20–16", "16–12", "12–8", "8–4", "4–0"],
      groups: [{ label: "First half", span: 5 }, { label: "Second half", span: 5 }],
      rows: rowsIds.map((id) => ({ label: ctx.school(id), sub: record(id), values: Array.from({ length: 10 }, (_, k) => avg(byTeam.get(id)!.map((x) => x.seg[k]))) })),
      mark: [rowsIds.indexOf(b.id), b.k],
      show: signed,
      footer: `High-major or ranked teams, games between Division I teams, through ${asOf}. Columns are minutes left in the half. · ${site}`,
    }));
  }

  // ── Ten threes, night after night ──
  const tens = [...byTeam.entries()].map(([id, l]) => ({ id, l, ...run(l, (x) => x.tm >= 10) })).sort((a, b) => b.active - a.active);
  const tensBest = Math.max(...tens.map((x) => x.best));
  if (tens[0] && tens[0].active >= 6 && tens[0].active > tens[1].active && ctx.notable(tens[0].id)) {
    const t = tens[0];
    const longer = tens.filter((x) => x.best > t.active);
    const streak = t.l.slice(-t.active);
    add("ten-threes-a-night", [
      `${ctx.school(t.id)} has made 10 or more threes in ${t.active} straight games.`,
      `${sum(streak.map((x) => x.tm))}/${sum(streak.map((x) => x.ta))} over the streak: ${pct(sum(streak.map((x) => x.tm)) / sum(streak.map((x) => x.ta)))}.`,
      longer.length === 0 ? "It is the longest such streak in Division I this season." : `It is the longest active streak in Division I. Only ${longer.map((x) => `${ctx.school(x.id)} (${x.best})`).join(" and ")} ${longer.length === 1 ? "has" : "have"} had a longer one this season.`,
    ], columnsCard({
      tag: `${ctx.school(t.id).toUpperCase()} · ${record(t.id)}`,
      title: `${ctx.school(t.id)}: ${t.active} straight with 10 threes`,
      subtitle: `Threes made in every game this season · through ${asOf}`,
      games: t.l.map((x, i) => ({ label: ctx.school(x.opp), value: x.tm, lead: i >= t.l.length - t.active })),
      reference: { value: 10, label: "10 threes" },
      footer: `Games between Division I teams, in order. The season's longest streak: ${tensBest}. · ${site}`,
    }));
  }

  // ── What a halftime lead is worth ──
  const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`;
  const day = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }).replace(/^(\w+) /, "$1. ");
  const won = (t: TG) => {
    const g = counted.get(t.game)!;
    return (g.home_team_id === t.team) === g.home_points! > g.away_points!;
  };
  const leads = [...tg.values()].filter((t) => t.h1 > 0);
  const at = (lo: number, hi: number) => {
    const l = leads.filter((t) => t.h1 >= lo && t.h1 <= hi);
    return { n: l.length, w: l.filter(won).length };
  };
  const erased = leads.filter((t) => !won(t)).sort((a, b) => b.h1 - a.h1);
  const safe = erased[0].h1 + 1;
  const beyond = at(safe, 999);
  if (beyond.n >= 200 && beyond.w === beyond.n && erased[0].h1 > erased[1].h1) {
    const e = erased[0];
    const band = (lo: number, hi: number) => pct(at(lo, hi).w / at(lo, hi).n);
    add("halftime-lead", [
      `Teams that lead by ${safe} or more at halftime are ${beyond.w}-0 this season.`,
      `A halftime lead of 1 to 5 points wins ${band(1, 5)} of the time. 6 to 10: ${band(6, 10)}. 11 to ${safe - 1}: ${band(11, safe - 1)}.`,
      `The biggest halftime deficit anyone has erased: ${e.h1}, by ${ctx.school(e.opp)} against ${ctx.school(e.team)} on ${day(e.date)}.`,
    ], columnsCard({
      tag: `${list.length.toLocaleString("en-US")} GAMES AT THE BREAK`,
      title: "What a halftime lead is worth",
      subtitle: `How often the team ahead at halftime won, by the size of its lead · through ${asOf}`,
      games: [...Array.from({ length: safe - 1 }, (_, i) => ({ label: String(i + 1), value: Math.round((100 * at(i + 1, i + 1).w) / at(i + 1, i + 1).n) })), { label: `${safe}+`, value: 100, lead: true }],
      reference: { value: 50, label: "" },
      show: (v) => `${v}%`,
      xLabel: `Points ahead at halftime · ${safe} or more: ${beyond.w} wins, no losses · dashed line: a coin flip`,
      footer: `Games between Division I teams. Games tied at halftime left out. · ${site}`,
    }));
  }

  // ── Ahead at every halftime ──
  const front = [...byTeam.entries()].map(([id, l]) => ({ id, l, ...run(l, (x) => x.h1 > 0) })).sort((a, b) => b.active - a.active);
  const every = front.filter((x) => x.l.length >= 5 && x.active === x.l.length);
  if (front[0] && front[0].active >= 10 && every.length === 1 && every[0] === front[0] && ctx.notable(front[0].id)) {
    const t = front[0];
    const wins = t.l.filter(won).length;
    add("ahead-at-every-half", [
      `${ctx.school(t.id)} has led at halftime in all ${t.l.length} of its games against Division I teams.`,
      "No other team in the country has done it in every game.",
      `The average lead at the break: ${avg(t.l.map((x) => x.h1)).toFixed(1)} points. Next longest active streak: ${ctx.school(front[1].id)}, ${front[1].active} games.`,
    ], multiplesCard({
      tag: `${ctx.school(t.id).toUpperCase()} · ${record(t.id)}`,
      title: `${ctx.school(t.id)}: ahead at every halftime`,
      subtitle: `The score margin through every game this season · through ${asOf}`,
      games: t.l.map((x) => {
        const g = counted.get(x.game)!;
        const plays = (tl.byGame.get(x.game) ?? []).filter((p) => p.made);
        let m = 0;
        const flow: Flow = plays.map((p) => ({ t: elapsed(p), margin: (m += p.team_id === t.id ? p.value : -p.value) }));
        const mine = g.home_team_id === t.id ? g.home_points! : g.away_points!;
        const theirs = g.home_team_id === t.id ? g.away_points! : g.home_points!;
        return { opponent: ctx.school(x.opp), result: `Half: +${x.h1} · ${mine > theirs ? "W" : "L"} ${mine}-${theirs}`, flow, total: elapsed({ period: Math.max(2, ...plays.map((p) => p.period)), seconds: 0 }), mark: mine > theirs };
      }),
      markLabel: "Won",
      split: { at: 1200, label: "Halftime" },
      footer: `Games between Division I teams, in order. ${wins} of the ${t.l.length} were wins. · ${site}`,
    }));
  }

  // ── Home and away, shot by shot ──
  const neutral = neutralGames(s, list);
  const KINDS: [string, string, (z: string) => boolean][] = [
    ["At the rim", "restricted area", (z) => z === "restricted_area"],
    ["In the paint", "outside the restricted area", (z) => z === "paint_non_ra"],
    ["Mid-range", "", (z) => z === "mid_range"],
    ["Corner three", "", (z) => z.startsWith("corner_3")],
    ["Wing three", "", (z) => z.startsWith("wing_3")],
    ["Top-of-the-key three", "", (z) => z === "top_3"],
  ];
  const hr = [...KINDS.map(() => [0, 0, 0, 0]), [0, 0, 0, 0]];
  const ftTeam = new Map<number, number[]>();
  let siteGames = 0;
  for (const g of list) {
    if (neutral.has(g.id)) continue;
    siteGames++;
    for (const p of tl.byGame.get(g.id) ?? []) {
      const k = p.kind === "ft" ? KINDS.length : KINDS.findIndex((x) => x[2](p.shot?.zone ?? ""));
      if (k < 0) continue;
      const i = p.is_home ? 0 : 2;
      hr[k][i + 1]++;
      if (p.made) hr[k][i]++;
      if (p.kind === "ft") {
        const a = ftTeam.get(p.team_id) ?? [0, 0, 0, 0];
        ftTeam.set(p.team_id, a);
        a[i + 1]++;
        if (p.made) a[i]++;
      }
    }
  }
  const ftBoth = [...ftTeam.values()].filter((a) => a[1] >= 60 && a[3] >= 60);
  const ftBetter = ftBoth.filter((a) => a[0] / a[1] > a[2] / a[3]).length;
  const matched = sum(ftBoth.map((a) => Math.min(a[1], a[3]) * (a[0] / a[1] - a[2] / a[3]))) / sum(ftBoth.map((a) => Math.min(a[1], a[3])));
  console.log(`home/road FT: ${ftBetter} of ${ftBoth.length} teams better at home, same-team gap ${(100 * matched).toFixed(2)} points`);
  const ft = hr[KINDS.length];
  const one = (v: number) => `${(100 * v).toFixed(1)}%`;
  if (siteGames >= 500 && hr.every((a) => a[0] / a[1] > a[2] / a[3]) && matched >= 0.01 && ftBetter / ftBoth.length >= 0.55) {
    const rim = hr[0];
    add("home-and-away", [
      "Nobody guards a free throw, and the line is 15 feet away in every gym.",
      `Division I teams make ${one(ft[0] / ft[1])} of them at home and ${one(ft[2] / ft[3])} on the road. Compare each team only with itself and home is still ${(100 * matched).toFixed(1)} points better.`,
      `At the rim: ${pct(rim[0] / rim[1])} at home, ${pct(rim[2] / rim[3])} away.`,
    ], dumbbellCard({
      tag: `${siteGames.toLocaleString("en-US")} GAMES ON A HOME FLOOR`,
      title: "Every shot is harder on the road",
      subtitle: `Shooting percentage by where the shot was taken, road teams and home teams · through ${asOf}`,
      rows: [...KINDS.map((k, i) => ({ label: k[0], sub: `+${(100 * (hr[i][0] / hr[i][1] - hr[i][2] / hr[i][3])).toFixed(1)} at home`, from: hr[i][2] / hr[i][3], to: hr[i][0] / hr[i][1] })), { label: "Free throw", sub: `+${(100 * (ft[0] / ft[1] - ft[2] / ft[3])).toFixed(1)} at home`, from: ft[2] / ft[3], to: ft[0] / ft[1], lead: true }],
      fromLabel: "On the road",
      toLabel: "At home",
      show: pct,
      footer: `Neutral floors left out. Home teams are often the stronger side before conference play. · ${site}`,
    }));
  }

  // ── The deepest shooters ──
  const DEEP = 27;
  const far = new Map<number, { m: number; a: number; team: number }>();
  const farAll = [0, 0];
  for (const sh of ev.shots) {
    if (sh.score_value !== 3 || sh.x == null || sh.y == null) continue;
    if (Math.hypot(sh.x - 5.25, sh.y - 25) < DEEP) continue;
    farAll[1]++;
    if (sh.made) farAll[0]++;
    if (sh.player_id == null || !ctx.names.has(sh.player_id)) continue;
    const r = far.get(sh.player_id) ?? { m: 0, a: 0, team: sh.team_id };
    far.set(sh.player_id, r);
    r.a++;
    r.team = sh.team_id;
    if (sh.made) r.m++;
  }
  const deepest = [...far.entries()].map(([id, r]) => ({ id, ...r })).sort((a, b) => b.m - a.m || a.a - b.a);
  if (deepest[0] && deepest[0].m >= 10 && deepest[0].m > deepest[1].m && deepest[0].m / deepest[0].a > farAll[0] / farAll[1] + 0.05) {
    const t = deepest[0];
    add("from-27-feet", [
      `${ctx.names.get(t.id)} (${ctx.school(t.team)}) has made ${t.m} threes from ${DEEP} feet or deeper this season, the most in Division I.`,
      `He is ${t.m}/${t.a} from out there: ${pct(t.m / t.a)}.`,
      `Division I as a whole shoots ${pct(farAll[0] / farAll[1])} from that range, on ${farAll[1].toLocaleString("en-US")} attempts. The line is 22 feet, 1¾ inches.`,
    ], unitsCard({
      tag: `${DEEP} FEET AND BEYOND`,
      title: "The deepest shooters in the country",
      subtitle: `Every three taken from ${DEEP} feet or deeper, one dot a shot · through ${asOf}`,
      rows: deepest.slice(0, 8).map((x, i) => ({ label: ctx.names.get(x.id)!, sub: `${short(ctx.school(x.team), 16)} · ${pct(x.m / x.a)}`, full: x.m, part: x.a - x.m, lead: i === 0 })),
      fullLabel: "Made",
      partLabel: "Missed",
      footer: `Division I, by the charted spot of each shot. The eight players with the most makes. · ${site}`,
    }));
  }

  // ── The team that never goes cold ──
  const cold = [...byTeam.entries()].filter(([, l]) => l.length >= 8).map(([id, l]) => {
    let worst = 0;
    for (const x of l) {
      let last = 0;
      for (const p of tl.byGame.get(x.game) ?? []) {
        if (p.period > 2 || p.team_id !== id || p.kind !== "fg" || !p.made) continue;
        worst = Math.max(worst, elapsed(p) - last);
        last = elapsed(p);
      }
      worst = Math.max(worst, 2400 - last);
    }
    return { id, n: l.length, worst };
  }).sort((a, b) => a.worst - b.worst);
  if (cold[0] && ctx.notable(cold[0].id) && cold[1].worst - cold[0].worst >= 30) {
    const t = cold[0];
    const mid = cold[Math.floor(cold.length / 2)].worst;
    const shown = cold.filter((x) => ctx.notable(x.id));
    add("never-goes-cold", [
      `${ctx.school(t.id)} has not gone longer than ${clock(t.worst)} without a made field goal in any of its ${t.n} games this season.`,
      `No other Division I team has kept every drought under ${clock(cold[1].worst)}.`,
      `The typical team's longest of the season: ${clock(mid)}.`,
    ], stripCard({
      tag: "THE LONGEST DROUGHT OF THE SEASON",
      title: `${ctx.school(t.id)} never goes cold`,
      subtitle: `Each team's longest stretch of game clock without a made field goal · through ${asOf}`,
      points: shown.map((x) => ({ label: ctx.school(x.id), value: -x.worst / 60 })),
      name: 4,
      reference: { value: -mid / 60, label: "Division I median" },
      show: (v) => clock(Math.round(-v * 60)),
      step: 1,
      footer: `High-major or ranked teams, regulation of games between Division I teams. Shorter is to the right. · ${site}`,
    }));
  }

  // ── Players who score after halftime ──
  const late = new Map<number, { h1: number; h2: number; ot: number; team: number; games: Set<number> }>();
  for (const g of list)
    for (const p of tl.byGame.get(g.id) ?? []) {
      if (!p.made || p.player_id == null || !ctx.names.has(p.player_id)) continue;
      const r = late.get(p.player_id) ?? { h1: 0, h2: 0, ot: 0, team: p.team_id, games: new Set<number>() };
      late.set(p.player_id, r);
      r.games.add(g.id);
      r.team = p.team_id;
      if (p.period === 1) r.h1 += p.value;
      else if (p.period === 2) r.h2 += p.value;
      else r.ot += p.value;
    }
  const closers = [...late.entries()].map(([id, r]) => ({ id, ...r, total: r.h1 + r.h2 + r.ot })).filter((r) => r.total >= 150).map((r) => ({ ...r, share: r.h2 / r.total })).sort((a, b) => b.share - a.share);
  if (closers[0] && closers[0].share >= 0.65) {
    const t = closers[0];
    const all = [...late.values()];
    const d1 = sum(all.map((r) => r.h2)) / sum(all.map((r) => r.h1 + r.h2 + r.ot));
    add("second-half-scorer", [
      `${ctx.names.get(t.id)} (${ctx.school(t.team)}) has scored ${t.total} points this season. ${t.h2} of them have come in the second half.`,
      `That is ${pct(t.share)}, the biggest share of any Division I player with 150 points.`,
      `He averages ${(t.h1 / t.games.size).toFixed(1)} before halftime and ${(t.h2 / t.games.size).toFixed(1)} after it.`,
    ], stackedCard({
      tag: "AFTER THE BREAK",
      title: "The second half belongs to them",
      subtitle: `Where each player's points have come, with his season total · the eight biggest second-half shares`,
      rows: closers.slice(0, 8).map((x, i) => ({ label: ctx.names.get(x.id)!.length > 18 ? ctx.names.get(x.id)!.replace(/^(\S)\S*\s/, "$1. ") : ctx.names.get(x.id)!, sub: `${short(ctx.school(x.team), 14)} · ${x.total}`, parts: [x.h2, x.h1, x.ot] as [number, number, number], lead: i === 0 })),
      partLabels: ["Second half", "First half", "Overtime"],
      show: pct,
      footer: `Players with 150 points in games between Division I teams, through ${asOf}. All of Division I: ${pct(d1)}. · ${site}`,
    }));
  }

  const dir = join(process.cwd(), "tweet-previews", "deep");
  if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  let i = 0;
  for (const d of out) {
    if (xLength(d.text) > 280) {
      console.log(`LEFT OUT ${d.slug}: ${xLength(d.text)} characters`);
      continue;
    }
    const base = join(dir, `s${String(++i).padStart(2, "0")}-${d.slug}`);
    writeFileSync(`${base}.txt`, `${d.text}\n\nReply underneath:\n${SITE_URL}\n`);
    writeFileSync(`${base}.png`, toPng(d.svg));
    console.log(`\n--- ${base.split("/").pop()} (${xLength(d.text)})\n${d.text}`);
  }
  console.log(`\n${i} drafts written to ${dir}. Nothing posted.`);
}

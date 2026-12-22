/**
 * Drafts in the five formats the account posts (see the playbook of
 * 2026-12-22): every game, game control, one number against the country,
 * the team's weapon. (The fifth, weekly ratings, is `npm run tweet -- ratings`.)
 * A caption and a card each, to tweet-previews/formats/. Nothing is posted.
 *
 *   npm run analysis -- formats [--refresh]
 *
 * Slugs are fixed names, so the poster never sends one twice. Every
 * "only" and "most" is checked over all of Division I before it is
 * written; a draft whose claim doesn't hold is left out and said so.
 */

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toPng } from "../tweet/render";
import { SITE_URL, xLength } from "../tweet/x";
import { type Flow, HUE, courtCard, multiplesCard, overlayCard, scatterCard, stripCard, tilesCard } from "./charts";
import { flowRows } from "./led";
import { elapsed } from "./niche";
import { type Options, context, countedGames, events, timeline } from "./shared";

const site = "collegebasketballtalk.com";
const pct = (v: number) => `${Math.round(100 * v)}%`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

type T = { g: number; team: number; opp: number; date: string; pts: number; opts: number; h1: number; h2: number; ta: number; tm: number; fga: number; maxLead: number; led: number; trailed: number; total: number };

export async function formats(o: Options) {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const tl = timeline(ev);
  const counted = countedGames(ctx, ev, tl);
  const list = [...counted.values()].sort((a, b) => a.start_date.localeCompare(b.start_date));
  const asOf = new Date(list[list.length - 1].start_date).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
  const id = (school: string) => [...ctx.teams.values()].find((t) => t.school === school)!.id;
  const out: { slug: string; text: string; svg: string }[] = [];
  const add = (slug: string, ok: boolean, lines: string[], svg: () => string) => (ok ? out.push({ slug, text: lines.join("\n\n"), svg: svg() }) : console.log(`LEFT OUT ${slug}: the claim does not hold today`));

  const rows: T[] = [];
  for (const g of list) {
    const plays = tl.byGame.get(g.id) ?? [];
    const total = elapsed({ period: Math.max(2, ...plays.map((p) => p.period)), seconds: 0 });
    for (const [team, opp] of [[g.home_team_id, g.away_team_id], [g.away_team_id, g.home_team_id]]) {
      const r: T = { g: g.id, team, opp, date: g.start_date, pts: 0, opts: 0, h1: 0, h2: 0, ta: 0, tm: 0, fga: 0, maxLead: 0, led: 0, trailed: 0, total };
      let m = 0;
      let at = 0;
      for (const p of plays) {
        const mine = p.team_id === team;
        if (p.kind === "fg" && mine) (r.fga++, p.value === 3 && (r.ta++, p.made && r.tm++));
        if (!p.made) continue;
        const t = elapsed(p);
        if (m > 0) r.led += t - at;
        else if (m < 0) r.trailed += t - at;
        at = t;
        const v = mine ? p.value : -p.value;
        if (mine) r.pts += p.value;
        else r.opts += p.value;
        if (p.period === 1) r.h1 += v;
        else if (p.period === 2) r.h2 += v;
        m = r.pts - r.opts;
        r.maxLead = Math.max(r.maxLead, m);
      }
      if (m > 0) r.led += total - at;
      else if (m < 0) r.trailed += total - at;
      rows.push(r);
    }
  }
  const by = new Map<number, T[]>();
  for (const r of rows) by.set(r.team, [...(by.get(r.team) ?? []), r]);
  const teams = [...by].filter(([, l]) => l.length >= 5);
  const every = (f: (r: T) => boolean) => teams.filter(([, l]) => l.every(f)).map(([t]) => t);
  const result = (r: T) => `${r.pts > r.opts ? "W" : "L"} ${r.pts}-${r.opts}`;
  /** A game's margin after every score, from one team's side. */
  const flowOf = (r: T): Flow => {
    let m = 0;
    return (tl.byGame.get(r.g) ?? []).filter((p) => p.made).map((p) => ({ t: elapsed(p), margin: (m += p.team_id === r.team ? p.value : -p.value) }));
  };
  const signed = (v: number) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v)}`;

  // ── 1. Every game ──
  {
    const t = id("Kansas");
    const l = by.get(t) ?? [];
    const only = every((r) => r.h2 > 0);
    add("p01-kansas-second-half", only.length === 1 && only[0] === t, [
      `Kansas has won the second half in all ${l.length} of its games. No other team in Division I has.`,
      `Average second half: Kansas by ${avg(l.map((r) => r.h2)).toFixed(1)}.`,
    ], () => tilesCard({
      tag: `KANSAS · ${l.length} GAMES, ${l.length} SECOND HALVES`,
      title: "Kansas owns the second half",
      subtitle: `Second-half scoring margin in every game this season · through ${asOf}`,
      tiles: l.map((r) => ({ top: ctx.school(r.opp), big: signed(r.h2), sub: `1st half ${signed(r.h1)} · ${result(r)}`, value: r.h2, on: r.h2 > 0 })),
      onLabel: "Won the second half",
      footer: `Games between Division I teams, in order. The only team to win every second half. · ${site}`,
    }));
  }
  {
    const t = id("Ole Miss");
    const l = by.get(t) ?? [];
    const only = every((r) => r.maxLead >= 10);
    add("p05-ole-miss-double-digit-leads", only.length === 1 && only[0] === t, [
      `Ole Miss has led by double digits in all ${l.length} of its games. No other team in Division I has.`,
      `Its average biggest lead: ${avg(l.map((r) => r.maxLead)).toFixed(1)} points.`,
    ], () => overlayCard({
      tag: `OLE MISS · UP 10 OR MORE IN EVERY GAME`,
      title: "Ole Miss has been up 10 on everybody",
      subtitle: `The score margin through all ${l.length} of its games, one line each · through ${asOf}`,
      games: l.map((r) => ({ label: ctx.school(r.opp), flow: flowOf(r), total: r.total })),
      level: { value: 10, label: "Up 10" },
      footer: `Games between Division I teams. Dots mark each game's biggest lead. The only team to lead every game by 10. · ${site}`,
    }));
  }

  // ── 2. Game control ──
  {
    const t = id("Cincinnati");
    const l = by.get(t) ?? [];
    const only = every((r) => r.led > r.total / 2);
    add("p04-cincinnati-most-of-every-game", only.length === 1 && only[0] === t, [
      `Cincinnati has led for more than half of every one of its ${l.length} games. No other team in Division I has.`,
      `It has led for ${pct(l.reduce((s, r) => s + r.led, 0) / l.reduce((s, r) => s + r.total, 0))} of its minutes this season.`,
    ], () => multiplesCard({
      tag: `CINCINNATI · IN FRONT ALL SEASON`,
      title: "Cincinnati plays from ahead",
      subtitle: `The score margin through every game this season · through ${asOf}`,
      games: l.map((r) => ({ opponent: ctx.school(r.opp), result: `Led ${Math.round((100 * r.led) / r.total)}% · ${result(r)}`, flow: flowOf(r), total: r.total, mark: r.pts > r.opts })),
      markLabel: "Won",
      split: { at: 1200, label: "Halftime" },
      footer: `Games between Division I teams, in order. Ties count as neither side leading. · ${site}`,
    }));
  }
  {
    const { rows: flow } = await flowRows(o);
    const m = new Map<number, { led: number; total: number; n: number }>();
    for (const r of flow) {
      if ((ctx.ratings.get(r.opp)?.rk ?? 999) > 100) continue;
      const a = m.get(r.team) ?? { led: 0, total: 0, n: 0 };
      m.set(r.team, a);
      a.led += r.led;
      a.total += r.total;
      a.n++;
    }
    const board = [...m].filter(([, a]) => a.n >= 5).map(([t, a]) => ({ t, v: a.led / a.total, n: a.n })).sort((a, b) => b.v - a.v);
    const d1 = [...m.values()].reduce((s, a) => s + a.led, 0) / [...m.values()].reduce((s, a) => s + a.total, 0);
    const lead = board[0];
    add("p08-houston-against-the-top-100", !!lead && ctx.school(lead.t) === "Houston", [
      `Houston has led for ${pct(lead.v)} of its minutes against top-100 opponents, the most in Division I.`,
      `That is ${lead.n} games against teams in the top 100 of our ratings.`,
    ], () => {
      const all = new Map<number, { led: number; total: number }>();
      for (const r of flow) {
        const a = all.get(r.team) ?? { led: 0, total: 0 };
        all.set(r.team, a);
        a.led += r.led;
        a.total += r.total;
      }
      const overall = [...all.values()].reduce((t, a) => t + a.led, 0) / [...all.values()].reduce((t, a) => t + a.total, 0);
      return scatterCard({
        tag: "AGAINST TOP-100 OPPONENTS ONLY",
        title: "Houston leads the good teams too",
        subtitle: `Share of minutes led in all games (across) and against the top 100 (up) · ${board.length} teams · through ${asOf}`,
        points: board.map((x, i) => ({ label: `${ctx.school(x.t)} ${pct(x.v)}`, x: all.get(x.t)!.led / all.get(x.t)!.total, y: x.v, lead: i === 0, name: i > 0 && i < 5 })),
        xLabel: "Share of minutes led, all games",
        yLabel: "Against the top 100",
        cross: { x: overall, y: d1, label: "Division I averages" },
        show: pct,
        hue: HUE.red,
        footer: `Games between Division I teams. Teams with five games against the top 100 of our ratings. Ties count as neither side leading. · ${site}`,
      });
    });
  }

  // ── 3. One number against the country ──
  {
    const board = teams.map(([t, l]) => ({ t, v: avg(l.map((r) => r.maxLead)), n: l.length })).sort((a, b) => b.v - a.v);
    const d1 = avg(rows.map((r) => r.maxLead));
    const lead = board[0];
    add("p03-illinois-biggest-leads", ctx.school(lead.t) === "Illinois" && lead.v - board[1].v >= 1, [
      `Illinois builds an average lead of ${lead.v.toFixed(1)} points at its peak. The Division I average is ${d1.toFixed(1)}.`,
      `No team in the country is higher. It has led by 20 or more in ${by.get(lead.t)!.filter((r) => r.maxLead >= 20).length} of ${lead.n} games.`,
    ], () => stripCard({
      tag: "THE BIGGEST LEAD OF THE NIGHT, AVERAGED",
      title: "Illinois runs away from people",
      subtitle: `Average largest lead in a game, every high-major or ranked team · through ${asOf}`,
      points: board.filter((x) => ctx.notable(x.t)).map((x) => ({ label: ctx.school(x.t), value: x.v })),
      name: 4,
      reference: { value: d1, label: "Division I average" },
      show: (v) => v.toFixed(1),
      step: 5,
      footer: `Games between Division I teams. Each team's biggest lead in every game, averaged. · ${site}`,
    }));
  }
  {
    const board = teams.map(([t, l]) => ({ t, v: l.reduce((s, r) => s + r.ta, 0) / l.reduce((s, r) => s + r.fga, 0), n: l.length })).sort((a, b) => b.v - a.v);
    const d1 = rows.reduce((s, r) => s + r.ta, 0) / rows.reduce((s, r) => s + r.fga, 0);
    const lead = board[0];
    add("p07-alabama-threes", ctx.school(lead.t) === "Alabama", [
      `Alabama takes ${pct(lead.v)} of its shots from three. The Division I average is ${pct(d1)}.`,
      `No team in the country shoots more of them.`,
    ], () => {
      const made = (t: number) => by.get(t)!.reduce((n, r) => n + r.tm, 0) / by.get(t)!.reduce((n, r) => n + r.ta, 0);
      const names = new Set(board.filter((x) => ctx.notable(x.t)).slice(1, 6).map((x) => x.t));
      return scatterCard({
        tag: "HOW MANY THREES, AND HOW WELL",
        title: "Nobody lets it fly like Alabama",
        subtitle: `Every Division I team: share of its shots from three, and how often they go in · through ${asOf}`,
        points: board.map((x, i) => ({ label: i === 0 ? `${ctx.school(x.t)} ${pct(x.v)}` : ctx.school(x.t), x: x.v, y: made(x.t), lead: i === 0, name: names.has(x.t) })),
        xLabel: "Share of shots taken from three",
        yLabel: "Three-point percentage",
        cross: { x: d1, y: rows.reduce((n, r) => n + r.tm, 0) / rows.reduce((n, r) => n + r.ta, 0), label: "Division I averages" },
        show: pct,
        hue: HUE.red,
        footer: `Games between Division I teams, five games or more. ${board.length} teams. · ${site}`,
      });
    });
  }

  // ── 4. The team's weapon ──
  const pl = new Map<number, { team: number; tm: number; ta: number; rim: number; rimA: number }>();
  for (const s of ev.shots) {
    if (s.player_id == null || !ctx.names.has(s.player_id)) continue;
    const r = pl.get(s.player_id) ?? { team: s.team_id, tm: 0, ta: 0, rim: 0, rimA: 0 };
    pl.set(s.player_id, r);
    r.team = s.team_id;
    if (s.score_value === 3) (r.ta++, s.made && r.tm++);
    if (s.zone === "restricted_area") (r.rimA++, s.made && r.rim++);
  }
  // A player is posted through his team: what share of the team's makes are his.
  const teamThrees = (t: number) => ev.shots.filter((x) => x.team_id === t && x.score_value === 3 && x.made).length;
  const teamRim = (t: number) => ev.shots.filter((x) => x.team_id === t && x.zone === "restricted_area" && x.made).length;
  {
    const board = [...pl].map(([p, r]) => ({ p, ...r })).sort((a, b) => b.tm - a.tm);
    const lead = board[0];
    add("p02-mcneil-threes", ctx.names.get(lead.p) === "Paul McNeil Jr." && lead.tm > board[1].tm, [
      `NC State has the most prolific three-point shooter in the country: Paul McNeil Jr. has made ${lead.tm}, the most in Division I.`,
      `He has ${pct(lead.tm / teamThrees(lead.team))} of NC State's made threes this season, shooting ${lead.tm}/${lead.ta} (${pct(lead.tm / lead.ta)}).`,
    ], () => {
      const mine = ev.shots.filter((x) => x.player_id === lead.p && x.score_value === 3);
      const placed = mine.filter((x) => x.x != null && x.y != null);
      const games = new Set(mine.map((x) => x.game_id)).size;
      return courtCard({
        tag: "NC STATE · ITS WEAPON FROM THREE",
        title: "NC State has the top three-point shooter",
        subtitle: `Every three Paul McNeil Jr. has taken for NC State this season · filled dots went in · through ${asOf}`,
        shots: placed.map((x) => ({ x: x.x!, y: x.y!, made: x.made })),
        big: String(lead.tm),
        bigLabel: "Threes made, most in Division I",
        rows: [["Attempts", String(lead.ta)], ["Percentage", pct(lead.tm / lead.ta)], ["Makes a game", (lead.tm / games).toFixed(1)], ["Share of NC State's threes", pct(lead.tm / teamThrees(lead.team))], ["Next most in Division I", String(board[1].tm)]],
        hue: HUE.magenta,
        footer: `Every game in the play-by-play.${placed.length < mine.length ? ` ${mine.length - placed.length} shots have no location.` : ""} · ${site}`,
      });
    });
  }
  {
    const board = [...pl].map(([p, r]) => ({ p, ...r })).sort((a, b) => b.rim - a.rim);
    const lead = board[0];
    add("p06-vokietaitis-at-the-rim", ctx.names.get(lead.p) === "Matas Vokietaitis" && lead.rim > board[1].rim, [
      `Texas has the most productive finisher in the country: Matas Vokietaitis has made ${lead.rim} shots at the rim, the most in Division I.`,
      `He has ${pct(lead.rim / teamRim(lead.team))} of Texas's makes at the rim this season, shooting ${lead.rim}/${lead.rimA} there (${pct(lead.rim / lead.rimA)}).`,
    ], () => {
      const mine = ev.shots.filter((x) => x.player_id === lead.p);
      const placed = mine.filter((x) => x.x != null && x.y != null);
      const fgm = mine.filter((x) => x.made).length;
      return courtCard({
        tag: "TEXAS · ITS WEAPON AT THE RIM",
        title: "Texas has the top finisher at the rim",
        subtitle: `Every shot Matas Vokietaitis has taken for Texas this season · filled dots went in · through ${asOf}`,
        shots: placed.map((x) => ({ x: x.x!, y: x.y!, made: x.made })),
        big: String(lead.rim),
        bigLabel: "Made at the rim, most in Division I",
        rows: [["At the rim", `${lead.rim}/${lead.rimA}`], ["Percentage there", pct(lead.rim / lead.rimA)], ["Share of Texas's rim makes", pct(lead.rim / teamRim(lead.team))], ["All field goals", `${fgm}/${mine.length}`], ["Next most in Division I", String(board[1].rim)]],
        hue: HUE.orange,
        footer: `Every game in the play-by-play. Shots from the same spot are spread apart.${placed.length < mine.length ? ` ${mine.length - placed.length} have no location.` : ""} · ${site}`,
      });
    });
  }

  const dir = join(process.cwd(), "tweet-previews", "formats");
  if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  for (const d of out) {
    if (xLength(d.text) > 280) {
      console.log(`LEFT OUT ${d.slug}: ${xLength(d.text)} characters`);
      continue;
    }
    writeFileSync(join(dir, `${d.slug}.txt`), `${d.text}\n\nReply underneath:\n${SITE_URL}\n`);
    writeFileSync(join(dir, `${d.slug}.png`), toPng(d.svg));
    console.log(`\n--- ${d.slug} (${xLength(d.text)})\n${d.text}`);
  }
  console.log(`\n${out.length} drafts written to ${dir}. Nothing posted.`);
}

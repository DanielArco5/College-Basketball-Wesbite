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
import { HUE, barsCard, columnsCard, stripCard, tilesCard, unitsCard } from "./charts";
import { flowRows } from "./led";
import { elapsed } from "./niche";
import { type Options, context, countedGames, events, timeline } from "./shared";

const site = "collegebasketballtalk.com";
const short = (team: string, max = 15) => (team.length > max ? `${team.slice(0, max - 1)}.` : team);
const pct = (v: number) => `${Math.round(100 * v)}%`;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

type T = { g: number; team: number; opp: number; date: string; pts: number; opts: number; h1: number; h2: number; ta: number; fga: number; maxLead: number; led: number; trailed: number; total: number };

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
      const r: T = { g: g.id, team, opp, date: g.start_date, pts: 0, opts: 0, h1: 0, h2: 0, ta: 0, fga: 0, maxLead: 0, led: 0, trailed: 0, total };
      let m = 0;
      let at = 0;
      for (const p of plays) {
        const mine = p.team_id === team;
        if (p.kind === "fg" && mine) (r.fga++, p.value === 3 && r.ta++);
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
    ], () => tilesCard({
      tag: `OLE MISS · UP 10 OR MORE IN EVERY GAME`,
      title: "Ole Miss has been up 10 on everybody",
      subtitle: `Its largest lead in every game this season · through ${asOf}`,
      tiles: l.map((r) => ({ top: ctx.school(r.opp), big: `+${r.maxLead}`, sub: result(r), value: r.maxLead, on: r.maxLead >= 10 })),
      onLabel: "Led by 10 or more",
      footer: `Games between Division I teams, in order. The only team to lead every game by 10. · ${site}`,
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
    ], () => columnsCard({
      tag: `CINCINNATI · IN FRONT ALL SEASON`,
      title: "Cincinnati plays from ahead",
      subtitle: `Share of each game Cincinnati spent in the lead · through ${asOf}`,
      games: l.map((r) => ({ label: ctx.school(r.opp), value: Math.round((100 * r.led) / r.total), lead: true })),
      reference: { value: 50, label: "" },
      show: (v) => `${v}%`,
      xLabel: "Dashed line: half the game",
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
      `That is ${lead.n} games against teams in the top 100 of my ratings.`,
    ], () => barsCard({
      tag: "AGAINST TOP-100 OPPONENTS ONLY",
      title: "Houston leads the good teams too",
      subtitle: `Share of minutes led against the top 100 of our ratings · five such games or more · through ${asOf}`,
      rows: board.slice(0, 10).map((x, i) => ({ label: ctx.school(x.t), sub: `${x.n} games`, value: x.v, lead: i === 0 })),
      reference: { value: d1, label: "D-I average" },
      show: pct,
      hue: HUE.red,
      footer: `Games between Division I teams. Ties count as neither side leading. · ${site}`,
    }));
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
    ], () => barsCard({
      tag: "SHARE OF SHOTS FROM THREE",
      title: "Nobody lets it fly like Alabama",
      subtitle: `Threes as a share of all field goal attempts, the ten highest in Division I · through ${asOf}`,
      rows: board.slice(0, 10).map((x, i) => ({ label: ctx.school(x.t), sub: `${by.get(x.t)!.reduce((s, r) => s + r.ta, 0)} threes`, value: x.v, lead: i === 0 })),
      reference: { value: d1, label: "D-I average" },
      show: (v) => `${(100 * v).toFixed(1)}%`,
      from: 0.2,
      hue: HUE.red,
      footer: `Games between Division I teams, five games or more. · ${site}`,
    }));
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
  {
    const board = [...pl].map(([p, r]) => ({ p, ...r })).sort((a, b) => b.tm - a.tm);
    const lead = board[0];
    add("p02-mcneil-threes", ctx.names.get(lead.p) === "Paul McNeil Jr." && lead.tm > board[1].tm, [
      `Paul McNeil Jr. (NC State) has made ${lead.tm} threes, the most in Division I.`,
      `He is ${lead.tm}/${lead.ta} from three: ${pct(lead.tm / lead.ta)}.`,
    ], () => unitsCard({
      tag: "NC STATE'S WEAPON",
      title: "Nobody has made more threes than McNeil",
      subtitle: `Every made three this season, one dot each · the eight leaders in Division I · through ${asOf}`,
      rows: board.slice(0, 8).map((x, i) => ({ label: ctx.names.get(x.p)!, sub: `${short(ctx.school(x.team), 16)} · ${pct(x.tm / x.ta)}`, full: x.tm, part: 0, lead: i === 0 })),
      fullLabel: "A made three",
      partLabel: "",
      footer: `Division I, every game in the play-by-play. · ${site}`,
    }));
  }
  {
    const board = [...pl].map(([p, r]) => ({ p, ...r })).sort((a, b) => b.rim - a.rim);
    const lead = board[0];
    add("p06-vokietaitis-at-the-rim", ctx.names.get(lead.p) === "Matas Vokietaitis" && lead.rim > board[1].rim, [
      `Matas Vokietaitis (Texas) has made ${lead.rim} shots at the rim, the most in Division I.`,
      `He is ${lead.rim}/${lead.rimA} there: ${pct(lead.rim / lead.rimA)}.`,
    ], () => barsCard({
      tag: "TEXAS'S WEAPON",
      title: "Vokietaitis lives at the rim",
      subtitle: `Made field goals in the restricted area, the ten leaders in Division I · through ${asOf}`,
      rows: board.slice(0, 10).map((x, i) => ({ label: ctx.names.get(x.p)!, sub: `${short(ctx.school(x.team), 13)} · ${x.rim}/${x.rimA}`, value: x.rim, lead: i === 0 })),
      show: (v) => String(v),
      hue: HUE.orange,
      footer: `Division I, every game in the play-by-play. · ${site}`,
    }));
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

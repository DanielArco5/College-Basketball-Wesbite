/**
 * Tweet drafts from one night's games, country-wide: a caption and a card
 * each, written to tweet-previews/night/. Nothing is posted.
 *
 *   npm run analysis -- night --refresh          # the latest night with games
 *   npm run analysis -- night --day 2026-12-20   # a named Eastern day
 *
 * Send them with scripts/analysis/post.ts --dir night --gap 22-48 --post.
 * Slugs carry the day, so one night's posts never block the next night's.
 * Same rules as the other drafts: makes/attempts with a slash, no link in
 * the post, shot making only, nothing unkind about a player by name.
 */

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { toPng } from "../tweet/render";
import { SITE_URL, xLength } from "../tweet/x";
import { type Flow, columnsCard, courtCard, dumbbellCard, flowCard, multiplesCard, stackedCard, stripCard, unitsCard } from "./charts";
import { elapsed } from "./niche";
import { type Game, type Options, context, countedGames, events, option, ordinal, timeline } from "./shared";

type Draft = { slug: string; text: string; svg: string };
const site = "collegebasketballtalk.com";
const short = (team: string, max = 15) => (team.length > max ? `${team.slice(0, max - 1)}.` : team);
const pct = (v: number) => `${Math.round(100 * v)}%`;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const easternDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });

export async function night(o: Options) {
  const s = o.season;
  const ctx = context(s);
  const ev = await events(s, o.refresh);
  const tl = timeline(ev);
  const counted = countedGames(ctx, ev, tl);
  const d1Final = (g: Game) => g.status === "final" && g.home_points != null && g.away_points != null && ctx.d1.has(g.home_team_id) && ctx.d1.has(g.away_team_id);

  const today = easternDay(new Date().toISOString());
  const days = [...new Set(ev.games.filter(d1Final).map((g) => easternDay(g.start_date)))].filter((d) => d < today).sort();
  const day = option("--day") ?? days[days.length - 1];
  const finals = ev.games.filter((g) => d1Final(g) && easternDay(g.start_date) === day);
  const tonight = finals.filter((g) => counted.has(g.id));
  const dayName = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "UTC" });
  const weekday = new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", { weekday: "long", timeZone: "UTC" });
  console.log(`${day}: ${finals.length} final games between Division I teams, ${tonight.length} with play-by-play that adds up.`);
  if (tonight.length < 0.8 * finals.length) console.log("⚠ More than a fifth of the night has no usable play-by-play yet: the superlatives below may be wrong.");

  const out: Draft[] = [];
  const add = (slug: string, lines: string[], svg: string) => out.push({ slug, text: lines.join("\n\n"), svg });

  const scoring = (id: number) => (tl.byGame.get(id) ?? []).filter((p) => p.made);
  const lengthOf = (id: number) => elapsed({ period: Math.max(2, ...(tl.byGame.get(id) ?? []).map((p) => p.period)), seconds: 0 });
  const flowOf = (id: number, team: number): Flow => {
    let m = 0;
    return scoring(id).map((p) => ({ t: elapsed(p), margin: (m += p.team_id === team ? p.value : -p.value) }));
  };
  const sides = (g: Game) => {
    const homeWon = g.home_points! > g.away_points!;
    return { win: homeWon ? g.home_team_id : g.away_team_id, lose: homeWon ? g.away_team_id : g.home_team_id, wp: Math.max(g.home_points!, g.away_points!), lp: Math.min(g.home_points!, g.away_points!) };
  };
  const ranked = (id: number) => (ctx.ratings.get(id)?.rk ?? 999) <= 25;
  const rk = (id: number) => (ranked(id) ? `No. ${ctx.ratings.get(id)!.rk} ` : "");

  // ── The top 25's night: every score ──
  const top = finals.filter((g) => ranked(g.home_team_id) || ranked(g.away_team_id)).map((g) => ({ g, ...sides(g) }));
  if (top.length >= 4) {
    const teams = top.flatMap((x) => [x.win, x.lose].filter(ranked).map((id) => ({ id, won: id === x.win })));
    const w = teams.filter((t) => t.won).length;
    const losses = top.filter((x) => ranked(x.lose));
    const closest = [...top].sort((a, b) => a.wp - a.lp - (b.wp - b.lp))[0];
    const shown = finals.filter((g) => ctx.notable(g.home_team_id) || ctx.notable(g.away_team_id)).map((g) => ({ g, ...sides(g) }));
    const rows = [...shown].sort((a, b) => Math.min(ctx.ratings.get(a.win)?.rk ?? 999, ctx.ratings.get(a.lose)?.rk ?? 999) - Math.min(ctx.ratings.get(b.win)?.rk ?? 999, ctx.ratings.get(b.lose)?.rk ?? 999)).slice(0, 9);
    add("top-25-scores", [
      `The teams in our top 25 went ${w}-${teams.length - w} on ${weekday}.`,
      losses.length ? `The ${losses.length === 1 ? "loss" : "losses"}:\n${losses.slice(0, 4).map((x) => `${ctx.school(x.win)} ${x.wp}, ${rk(x.lose)}${ctx.school(x.lose)} ${x.lp}`).join("\n")}` : "Nobody lost.",
      `The closest: ${ctx.school(closest.win)} ${closest.wp}, ${ctx.school(closest.lose)} ${closest.lp}.`,
    ], dumbbellCard({
      tag: `${weekday.toUpperCase()}, ${dayName.toUpperCase()}`,
      title: `${weekday}'s scores`,
      subtitle: "The loser's points to the winner's · high-major teams and our top 25",
      rows: rows.map((x) => ({ label: `${short(ctx.school(x.win), 13)} ${x.wp}`, sub: `${short(ctx.school(x.lose), 13)} ${x.lp}`, from: x.lp, to: x.wp, lead: ranked(x.win) || ranked(x.lose) })),
      fromLabel: "Loser",
      toLabel: "Winner",
      show: (v) => String(Math.round(v)),
      step: 10,
      footer: `${rows.length < shown.length ? `The ${rows.length} games with the highest-rated teams. ` : ""}Games with a top-25 team in bold. Games between Division I teams. · ${site}`,
    }));
  }

  // ── The biggest comeback of the night ──
  const deficits = (list: Game[]) => list.map((g) => {
    const x = sides(g);
    const flow = flowOf(g.id, x.win);
    const low = flow.reduce((a, p) => (p.margin < a.margin ? p : a), { t: 0, margin: 0 });
    const ahead = flow.find((p) => p.t > low.t && p.margin > 0);
    return { g, ...x, flow, low, ahead };
  }).filter((x) => x.low.margin < 0 && x.ahead).sort((a, b) => a.low.margin - b.low.margin);
  const cb = deficits(tonight);
  if (cb[0] && cb[0].low.margin <= -12 && cb[0].low.margin < (cb[1]?.low.margin ?? 0)) {
    const c = cb[0];
    const season = deficits([...counted.values()]);
    const place = season.filter((x) => x.low.margin < c.low.margin).length + 1;
    const took = c.ahead!.t - c.low.t;
    const left = lengthOf(c.g.id) - c.low.t;
    const when = c.low.t >= 1200 ? `with ${clock(Math.min(left, 1200 - (c.low.t - 1200)))} left` : "in the first half";
    add("comeback", [
      `${ctx.school(c.win)} trailed ${ctx.school(c.lose)} by ${-c.low.margin} ${when}.`,
      `It won ${c.wp}-${c.lp}.`,
      place === 1 ? "No team has come back from further down to win this season." : place <= 10 ? `It is the ${ordinal(place)} biggest comeback of the season, and the biggest of ${weekday} night.` : `It was the biggest comeback of ${weekday} night.`,
    ], flowCard({
      tag: `THE COMEBACK OF ${weekday.toUpperCase()} NIGHT`,
      title: `${ctx.school(c.win)} ${c.wp}, ${ctx.school(c.lose)} ${c.lp}`,
      subtitle: `The score margin from tip to final · ${dayName}`,
      team: ctx.school(c.win),
      opponent: ctx.school(c.lose),
      flow: c.flow,
      total: lengthOf(c.g.id),
      mark: { from: c.low.t, to: c.ahead!.t, label: `Down ${-c.low.margin} to ahead in ${clock(took)}` },
      finalLabel: `Won by ${c.wp - c.lp}`,
      footer: `Games between Division I teams. · ${site}`,
    }));
  }

  // ── Shooting by team and game ──
  type TeamGame = { game: number; team: number; opp: number; fga: number; fgm: number; tm: number; ta: number; shots: typeof ev.shots };
  const tg = new Map<string, TeamGame>();
  for (const x of ev.shots) {
    if (!counted.has(x.game_id)) continue;
    const k = `${x.game_id}|${x.team_id}`;
    const t = tg.get(k) ?? { game: x.game_id, team: x.team_id, opp: x.opponent_id, fga: 0, fgm: 0, tm: 0, ta: 0, shots: [] };
    t.fga++;
    if (x.made) t.fgm++;
    if (x.score_value === 3) (t.ta++, x.made && t.tm++);
    t.shots.push(x);
    tg.set(k, t);
  }
  const efg = (t: TeamGame) => (t.fgm + 0.5 * t.tm) / t.fga;
  const nightIds = new Set(tonight.map((g) => g.id));
  const allTg = [...tg.values()].filter((t) => t.fga >= 40);
  const nightTg = allTg.filter((t) => nightIds.has(t.game)).sort((a, b) => efg(b) - efg(a));

  // ── The best shooting night ──
  if (nightTg[0] && efg(nightTg[0]) >= 0.68) {
    const h = nightTg[0];
    const place = allTg.filter((t) => efg(t) > efg(h)).length + 1;
    const g = counted.get(h.game)!;
    const mine = g.home_team_id === h.team ? g.home_points! : g.away_points!;
    const theirs = g.home_team_id === h.team ? g.away_points! : g.home_points!;
    const placed = h.shots.filter((x) => x.x != null && x.y != null);
    const zone = (f: (x: (typeof h.shots)[number]) => boolean) => `${h.shots.filter((x) => f(x) && x.made).length}/${h.shots.filter(f).length}`;
    add("hottest-team", [
      `${ctx.school(h.team)} made ${h.fgm} of ${h.fga} shots against ${ctx.school(h.opp)}, ${h.tm}/${h.ta} from three.`,
      `An effective field goal percentage of ${(100 * efg(h)).toFixed(1)}%, the best of ${weekday} night${place === 1 ? " and the best by any team this season" : place <= 10 ? ` and the ${ordinal(place)} best by any team this season` : ""}.`,
      `${mine > theirs ? "Won" : "Lost"} ${mine}-${theirs}.`,
    ], courtCard({
      tag: `${ctx.school(h.team).toUpperCase()} · AGAINST ${ctx.school(h.opp).toUpperCase()}`,
      title: `${ctx.school(h.team)} scored ${mine}`,
      subtitle: `Every shot it took on ${dayName} · the best shooting night of ${weekday}`,
      shots: placed.map((x) => ({ x: x.x!, y: x.y!, made: x.made })),
      big: `${h.fgm}/${h.fga}`,
      bigLabel: "From the field",
      rows: [["Threes", `${h.tm}/${h.ta}`], ["Twos", `${h.fgm - h.tm}/${h.fga - h.ta}`], ["Dunks and layups", zone((x) => ["DunkShot", "LayUpShot", "TipShot"].includes(x.play_type ?? ""))], ["Effective FG%", `${(100 * efg(h)).toFixed(1)}%`], ["Final", `${mine}-${theirs}`]],
      footer: `Teams with 40+ shots in a game.${placed.length < h.shots.length ? ` ${h.shots.length - placed.length} shots have no location.` : ""} · ${site}`,
    }));
  }

  // ── Every team's night from three, on one line ──
  const fromThree = nightTg.filter((t) => t.ta >= 15).map((t) => ({ t, v: t.tm / t.ta })).sort((a, b) => b.v - a.v);
  if (fromThree.length >= 20 && fromThree[0].t.tm >= 12 && fromThree[0].t !== nightTg[0]) {
    const f = fromThree[0].t;
    const made = fromThree.reduce((a, x) => a + x.t.tm, 0);
    const tried = fromThree.reduce((a, x) => a + x.t.ta, 0);
    const most = [...fromThree].sort((a, b) => b.t.tm - a.t.tm)[0].t;
    add("night-from-three", [
      `${ctx.school(f.team)} went ${f.tm}/${f.ta} from three against ${ctx.school(f.opp)}: ${pct(f.tm / f.ta)}.`,
      `The other ${fromThree.length - 1} teams that took 15 or more on ${weekday} night shot ${pct((made - f.tm) / (tried - f.ta))} between them.`,
      ...(most !== f ? [`The most made: ${ctx.school(most.team)}, ${most.tm}/${most.ta}.`] : []),
    ], stripCard({
      tag: `${weekday.toUpperCase()} NIGHT FROM THREE`,
      title: "Every team's night from three",
      subtitle: `Three-point percentage, one dot per team · ${dayName}`,
      points: fromThree.map((x) => ({ label: `${ctx.school(x.t.team)} ${x.t.tm}/${x.t.ta}`, value: x.v })),
      name: 4,
      reference: { value: made / tried, label: "The night's average" },
      show: pct,
      footer: `Teams with 15+ threes and 40+ shots, games between Division I teams. · ${site}`,
    }));
  }

  // ── The top scorers, and where the points came from ──
  const pts = new Map<string, { player: number; team: number; game: number; three: number; two: number; ft: number }>();
  for (const g of tonight)
    for (const p of scoring(g.id)) {
      if (p.player_id == null) continue;
      const k = `${g.id}|${p.player_id}`;
      const r = pts.get(k) ?? { player: p.player_id, team: p.team_id, game: g.id, three: 0, two: 0, ft: 0 };
      if (p.kind === "ft") r.ft += 1;
      else if (p.value === 3) r.three += 3;
      else r.two += 2;
      pts.set(k, r);
    }
  const total = (r: { three: number; two: number; ft: number }) => r.three + r.two + r.ft;
  const scorers = [...pts.values()].filter((r) => ctx.names.has(r.player)).sort((a, b) => total(b) - total(a));
  if (scorers[0] && total(scorers[0]) >= 30 && total(scorers[0]) > total(scorers[1])) {
    const a = scorers[0];
    const g = counted.get(a.game)!;
    const opp = g.home_team_id === a.team ? g.away_team_id : g.home_team_id;
    const thirty = scorers.filter((r) => total(r) >= 30).length;
    const lean = a.three >= a.two && a.three >= a.ft ? `${a.three} of them on threes` : a.two >= a.ft ? `${a.two} of them on twos` : `${a.ft} of them at the line`;
    add("top-scorers", [
      thirty > 1 ? `${thirty} players scored 30 or more on ${weekday} night:` : `One player scored 30 or more on ${weekday} night:`,
      scorers.filter((r) => total(r) >= 30).slice(0, 5).map((r) => `${total(r)}: ${ctx.names.get(r.player)}, ${ctx.school(r.team)}`).join("\n"),
      `${ctx.names.get(a.player)!.split(" ").slice(1).join(" ")} got ${lean.replace("of them", `of his ${total(a)}`)} against ${ctx.school(opp)}.`,
    ], stackedCard({
      tag: `${weekday.toUpperCase()} NIGHT'S TOP SCORERS`,
      title: "Where the points came from",
      subtitle: `Share of each player's points · ${dayName}`,
      rows: scorers.slice(0, 8).map((r, i) => ({ label: ((nm) => (nm.length > 15 ? `${nm[0]}. ${nm.split(" ").slice(1).join(" ")}` : nm))(ctx.names.get(r.player)!), sub: `${total(r)} pts · ${short(ctx.school(r.team), 13)}`, parts: [r.three / total(r), r.two / total(r), r.ft / total(r)] as [number, number, number], lead: i === 0 })),
      partLabels: ["Threes", "Twos", "Free throws"],
      show: pct,
      footer: `Games between Division I teams. · ${site}`,
    }));
  }

  // ── One player's night against his own season ──
  type Line = { player: number; team: number; game: number; pts: number; tm: number; ta: number };
  const lines = new Map<string, Line>();
  // Every game in the play-by-play, so "the most this season" is checked against all of them.
  const anyGame = new Map(ev.games.map((g) => [g.id, g]));
  for (const g of ev.games)
    for (const p of tl.byGame.get(g.id) ?? []) {
      if (p.player_id == null) continue;
      const k = `${g.id}|${p.player_id}`;
      const r = lines.get(k) ?? { player: p.player_id, team: p.team_id, game: g.id, pts: 0, tm: 0, ta: 0 };
      if (p.made) r.pts += p.value;
      if (p.kind === "fg" && p.value === 3) (r.ta++, p.made && r.tm++);
      lines.set(k, r);
    }
  const allLines = [...lines.values()].filter((r) => ctx.names.has(r.player));
  const oppOf = (r: Line) => {
    const g = anyGame.get(r.game)!;
    return g.home_team_id === r.team ? g.away_team_id : g.home_team_id;
  };
  const best = allLines.filter((r) => nightIds.has(r.game)).sort((a, b) => b.pts - a.pts)[0];
  if (best && best.pts >= 30) {
    const mine = allLines.filter((r) => r.player === best.player).sort((a, b) => anyGame.get(a.game)!.start_date.localeCompare(anyGame.get(b.game)!.start_date));
    const before = mine.filter((r) => r !== best);
    const place = allLines.filter((r) => r.pts > best.pts).length + 1;
    const tiedTop = allLines.filter((r) => r.pts === best.pts).length;
    const prev = Math.max(0, ...before.map((r) => r.pts));
    const avg = before.length ? before.reduce((a, r) => a + r.pts, 0) / before.length : 0;
    if (before.length >= 4 && best.pts > prev)
      add("season-high", [
        `${ctx.names.get(best.player)} (${ctx.school(best.team)}) had not scored more than ${prev} in a game this season.`,
        `On ${weekday} night: ${best.pts}.`,
        place === 1 ? (tiedTop === 1 ? "It is the most points by any player in a game this season." : "Nobody has scored more in a game this season.") : place <= 10 ? `It is the ${ordinal(place)} most by any player in a game this season.` : `He averaged ${avg.toFixed(1)} in his first ${before.length} games.`,
      ], columnsCard({
        tag: `${ctx.school(best.team).toUpperCase()} · GAME BY GAME`,
        title: `${ctx.names.get(best.player)}: ${best.pts}`,
        subtitle: `His points in every game this season · through ${dayName}`,
        games: mine.map((r) => ({ label: ctx.school(oppOf(r)), value: r.pts, lead: r === best })),
        reference: { value: avg, label: `His average before ${weekday}: ${avg.toFixed(1)}` },
        footer: `Every game in the play-by-play, in order. · ${site}`,
      }));
  }

  // ── The night's three-point shooters, one dot a shot ──
  const bombers = allLines.filter((r) => nightIds.has(r.game) && r.tm >= 5).sort((a, b) => b.tm - a.tm || a.ta - b.ta);
  if (bombers[0] && bombers[0].tm >= 7 && bombers[0].tm > (bombers[1]?.tm ?? 0)) {
    const b = bombers[0];
    const place = allLines.filter((r) => r.tm > b.tm).length + 1;
    const tied = allLines.filter((r) => r.tm === b.tm).length;
    add("threes-one-dot-each", [
      `${ctx.names.get(b.player)} (${ctx.school(b.team)}) made ${b.tm} threes against ${ctx.school(oppOf(b))}, on ${b.ta} tries.`,
      place === 1 ? (tied === 1 ? "No player has made more in a game this season." : `No player has made more in a game this season; ${tied - 1} ${tied === 2 ? "other has" : "others have"} matched it.`) : place <= 10 ? `It is the ${ordinal(place)} most by any player in a game this season.` : `It was the most of ${weekday} night.`,
      ...(bombers[1] ? [`Next on ${weekday}: ${ctx.names.get(bombers[1].player)}, ${ctx.school(bombers[1].team)}, ${bombers[1].tm}/${bombers[1].ta}.`] : []),
    ], unitsCard({
      tag: "ONE DOT, ONE THREE",
      title: `${weekday} night from deep`,
      subtitle: `Every three taken by the night's top shooters · ${dayName}`,
      rows: bombers.slice(0, 8).map((r, i) => ({ label: ctx.names.get(r.player)!, sub: short(ctx.school(r.team), 13), full: r.tm, part: r.ta - r.tm, lead: i === 0 })),
      fullLabel: "Made",
      partLabel: "Missed",
      footer: `Players with 5+ made threes, games between Division I teams. · ${site}`,
    }));
  }

  // ── The games that went to the wire ──
  const tight = tonight.map((g) => {
    const x = sides(g);
    const flow = flowOf(g.id, x.win);
    let changes = 0;
    let lead = 0;
    for (const p of flow) {
      const now = Math.sign(p.margin);
      if (now !== 0 && lead !== 0 && now !== lead) changes++;
      if (now !== 0) lead = now;
    }
    return { g, ...x, flow, changes, ot: lengthOf(g.id) > 2400 };
  }).filter((x) => x.wp - x.lp <= 3 || x.ot).sort((a, b) => a.wp - a.lp - (b.wp - b.lp) || b.changes - a.changes);
  if (tight.length >= 4) {
    const ots = tight.filter((x) => x.ot).length;
    const one = tight.filter((x) => x.wp - x.lp === 1).length;
    const wild = [...tight].sort((a, b) => b.changes - a.changes)[0];
    const shown = tight.slice(0, 12);
    add("to-the-wire", [
      `${tight.length} games on ${weekday} night came down to one possession${ots ? " or overtime" : ""}.`,
      [one ? `${one} by a single point.` : "", ots ? `${ots} in overtime.` : ""].filter(Boolean).join(" "),
      `The lead changed hands ${wild.changes} times in ${ctx.school(wild.win)} ${wild.wp}, ${ctx.school(wild.lose)} ${wild.lp}.`,
    ].filter(Boolean), multiplesCard({
      tag: `${weekday.toUpperCase()}, ${dayName.toUpperCase()}`,
      title: "The games that went to the wire",
      subtitle: "The score margin in each, from the winner's side",
      games: shown.map((x) => ({ opponent: `${short(ctx.school(x.win), 11)} ${x.wp}-${x.lp}`, result: short(ctx.school(x.lose), 13), flow: x.flow, total: lengthOf(x.g.id), mark: x.ot })),
      markLabel: "Overtime",
      footer: `${shown.length < tight.length ? `The ${shown.length} closest of ${tight.length}. ` : ""}Games between Division I teams decided by 3 or fewer, or in overtime. · ${site}`,
    }));
  }

  const dir = join(process.cwd(), "tweet-previews", "night");
  if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  // The day goes first in the name, without leading digits a --only filter would catch.
  const stamp = `d${day.slice(5).replace("-", "")}`;
  // Mixed, so two posts about the same player never sit together.
  const ORDER = ["top-25-scores", "season-high", "hottest-team", "comeback", "to-the-wire", "threes-one-dot-each", "night-from-three", "top-scorers"];
  out.sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
  let i = 0;
  for (const d of out) {
    if (xLength(d.text) > 280) {
      console.log(`LEFT OUT ${d.slug}: ${xLength(d.text)} characters`);
      continue;
    }
    const base = join(dir, `${stamp}-${++i}-${d.slug}`);
    writeFileSync(`${base}.txt`, `${d.text}\n\nReply underneath:\n${SITE_URL}\n`);
    writeFileSync(`${base}.png`, toPng(d.svg));
    console.log(`\n--- ${base.split("/").pop()} (${xLength(d.text)})\n${d.text}`);
  }
  console.log(`\n${i} drafts written to ${dir}. Nothing posted.`);
}

/**
 * Tweet drafts from the niche finds (and a few from the other analyses
 * that haven't been used): a caption and a card each, written to
 * tweet-previews/niche/. Nothing is posted.
 *
 *   npm run analysis -- niche          # first: writes analysis-out/niche-*.csv
 *   npm run analysis -- niche-tweets
 *
 * Send them with scripts/analysis/post.ts --dir niche --gap 30 --post.
 * Same rules as the other drafts: makes/attempts with a slash, no link in
 * the post, shot making only, nothing unkind about a player by name.
 */

import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { barsCard, numberCard } from "../tweet/drafts";
import { toPng } from "../tweet/render";
import { SITE_URL, xLength } from "../tweet/x";
import { type Flow, courtCard, dumbbellCard, flowCard, multiplesCard, stackedCard, stripCard, unitsCard } from "./charts";
import { elapsed } from "./niche";
import { type Options, context, countedGames, events, timeline } from "./shared";
import { csv } from "./tweets";

type Row = Record<string, string>;
type Draft = { slug: string; text: string; svg: string };
const n = (r: Row, k: string) => Number(r[k]);
const site = "collegebasketballtalk.com";
const short = (team: string) => (team.length > 15 ? `${team.slice(0, 14)}.` : team);
const pct = (v: number) => `${Math.round(100 * v)}%`;
const span = (clock: string) => {
  const [m, s] = clock.split(":").map(Number);
  return `${m} ${m === 1 ? "minute" : "minutes"} ${s} seconds`;
};
const WORDS = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight"];

export async function nicheTweets(o: Options) {
  const s = o.season;
  const asOf = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
  const out: Draft[] = [];
  const add = (slug: string, lines: string[], svg: string) => out.push({ slug, text: [...lines, SITE_URL].join("\n\n"), svg });
  const notable = (r: Row) => r.notable === "true";

  // The charts read the games themselves, not only the tables.
  const ctx = context(s);
  const ev = await events(s);
  const tl = timeline(ev);
  const games = countedGames(ctx, ev, tl);
  const scoring = (gameId: number) => (tl.byGame.get(gameId) ?? []).filter((p) => p.made);
  const lengthOf = (gameId: number) => elapsed({ period: Math.max(2, ...(tl.byGame.get(gameId) ?? []).map((p) => p.period)), seconds: 0 });
  /** The margin after every score, from one team's side. */
  const flowOf = (gameId: number, teamId: number): Flow => {
    let m = 0;
    return scoring(gameId).map((p) => ({ t: elapsed(p), margin: (m += p.team_id === teamId ? p.value : -p.value) }));
  };
  /** Every unanswered run of a game: who, how many, when, and the margin it started from. */
  const runsOf = (gameId: number) => {
    const list: { team: number; pts: number; from: number; to: number; fromMargin: number }[] = [];
    for (const p of scoring(gameId)) {
      const t = elapsed(p);
      const cur = list[list.length - 1];
      if (cur && cur.team === p.team_id) (cur.pts += p.value), (cur.to = t);
      else list.push({ team: p.team_id, pts: p.value, from: t, to: t, fromMargin: p.margin });
    }
    return list;
  };
  const finalOf = (gameId: number, teamId: number) => {
    const g = games.get(gameId)!;
    const mine = g.home_team_id === teamId ? g.home_points! : g.away_points!;
    const theirs = g.home_team_id === teamId ? g.away_points! : g.home_points!;
    return { mine, theirs, text: `${mine > theirs ? "W" : "L"} ${mine}-${theirs}` };
  };

  // ── The longest unanswered run ──
  const runs = csv(`niche-${s}-runs.csv`);
  const big = runs.filter(notable);
  if (big[0] && n(big[0], "run") >= 25 && n(big[0], "run") > n(big[1], "run")) {
    const r = big[0];
    const overall = n(r, "run") >= n(runs[0], "run");
    add("unanswered-run", [
      `${r.team} scored ${r.run} straight points against ${r.opponent}, in ${span(r.minutes)}.`,
      overall ? "It is the longest unanswered run in college basketball this season." : "It is the longest unanswered run by a high-major or ranked team this season.",
    ], barsCard({
      title: "Longest unanswered runs",
      subtitle: `Consecutive points without the other team scoring · as of ${asOf}`,
      bars: big.slice(0, 8).map((x, i) => ({ label: x.team, sub: `vs ${short(x.opponent)}`, value: n(x, "run"), show: `${x.run}-0`, lead: i === 0 })),
      footer: `High-major or ranked teams, games between Division I teams. · ${site}`,
    }));
  }

  // ── A run from a long way down ──
  const back = big.filter((r) => n(r, "started_at_margin") <= -10 && r.won === "true" && n(r, "run") + n(r, "started_at_margin") > 0).sort((a, b) => n(a, "started_at_margin") - n(b, "started_at_margin"))[0];
  if (back) {
    const others = big.filter((r) => n(r, "started_at_margin") <= -8 && r.won === "true" && r !== back).sort((a, b) => n(b, "run") - n(a, "run")).slice(0, 5);
    add("run-from-behind", [
      `${back.team} trailed ${back.opponent} by ${-n(back, "started_at_margin")}.`,
      `It scored the next ${back.run} points, in ${span(back.minutes)}, and won.`,
    ], numberCard({
      tag: `${back.team.toUpperCase()} · ${back.record}`,
      title: `${back.team} against ${back.opponent}`,
      subtitle: `Consecutive points without the other team scoring · as of ${asOf}`,
      big: `${back.run}-0`,
      bigLabel: "The run",
      other: String(-n(back, "started_at_margin")),
      otherLabel: "The deficit when it started",
      rowsTitle: "Other runs from 8 or more down, in wins",
      rows: others.map((x) => [`${x.team} vs ${short(x.opponent)}`, `${x.run}-0`]),
      footer: `High-major or ranked teams, games between Division I teams. · ${site}`,
    }));
  }

  // ── The biggest deficit wiped out by one run ──
  const erased = [...games.keys()].flatMap((id) => runsOf(id).filter((r) => r.fromMargin < 0 && r.fromMargin + r.pts > 0).map((r) => ({ ...r, game: id }))).sort((a, b) => a.fromMargin - b.fromMargin);
  if (erased[0] && erased[0].fromMargin <= -12 && erased[0].fromMargin < erased[1].fromMargin) {
    const e = erased[0];
    const g = games.get(e.game)!;
    const opp = g.home_team_id === e.team ? g.away_team_id : g.home_team_id;
    const fin = finalOf(e.game, e.team);
    const took = `${Math.floor((e.to - e.from) / 60)}:${String(Math.floor((e.to - e.from) % 60)).padStart(2, "0")}`;
    add("erased-in-one-run", [
      `Down ${-e.fromMargin} to ${ctx.school(opp)}. Then ${e.pts} straight points.`,
      "No team this season has erased a bigger deficit in a single unanswered run.",
      `${ctx.school(e.team)} needed ${span(took)}${fin.mine > fin.theirs ? `, and won ${fin.mine}-${fin.theirs}` : ""}.`,
    ], flowCard({
      tag: "THE BIGGEST DEFICIT ERASED BY ONE RUN",
      title: `${ctx.school(e.team)} ${fin.mine}, ${ctx.school(opp)} ${fin.theirs}`,
      subtitle: `The score margin from tip to final · as of ${asOf}`,
      team: ctx.school(e.team),
      opponent: ctx.school(opp),
      flow: flowOf(e.game, e.team),
      total: lengthOf(e.game),
      mark: { from: e.from, to: e.to, label: `${e.pts}-0 in ${took}` },
      finalLabel: `${fin.mine > fin.theirs ? "Won" : "Lost"} by ${Math.abs(fin.mine - fin.theirs)}`,
      footer: `Games between Division I teams. · ${site}`,
    }));
  }

  // ── Field goal streaks: a player who hasn't missed ──
  const fgs = csv(`niche-${s}-streak-field-goals.csv`);
  const flawless = fgs.filter((r) => r.made === r.attempts && n(r, "attempts") >= 12).sort((a, b) => n(b, "attempts") - n(a, "attempts"))[0];
  if (fgs[0]) {
    const top = fgs[0];
    const lines = flawless
      ? [`${flawless.player} (${flawless.team}) has taken ${flawless.attempts} shots this season.`, `He has made ${flawless.made}.`, `The longest streak of made shots in the country this season: ${top.player}, ${top.team}, ${top.longest} in a row.`]
      : [`The longest streak of made shots in the country this season: ${top.player}, ${top.team}, ${top.longest} in a row.`];
    add("made-shot-streak", lines, barsCard({
      title: "Most made shots in a row",
      subtitle: `Consecutive field goals without a miss, across games · as of ${asOf}`,
      bars: fgs.slice(0, 8).map((x) => ({ label: x.player, sub: `${short(x.team)}${x.active === x.longest ? " · still going" : ""}`, value: n(x, "longest"), show: x.longest, lead: flawless ? x.player_id === flawless.player_id : x === top })),
      footer: `Division I, every game in the play-by-play. · ${site}`,
    }));
  }

  // ── Fouled shooting a three ──
  const four = csv(`niche-${s}-four-point.csv`);
  const fouled = [...four].sort((a, b) => n(b, "fouled_on_threes") - n(a, "fouled_on_threes"));
  if (fouled[0] && n(fouled[0], "fouled_on_threes") >= n(fouled[1], "fouled_on_threes") + 2) {
    const f = fouled[0];
    add("fouled-on-threes", [
      `${f.player} (${f.team}) has been fouled shooting a three ${f.fouled_on_threes} times this season.`,
      `Nobody else in the country has more than ${fouled[1].fouled_on_threes}.`,
      `He is ${f.ft_after_three_fouls} on those free throws.`,
    ], barsCard({
      title: "Fouled shooting a three",
      subtitle: `Trips to the line for three free throws · as of ${asOf}`,
      bars: fouled.slice(0, 8).map((x, i) => ({ label: x.player, sub: `${short(x.team)} · ${x.ft_after_three_fouls} FT`, value: n(x, "fouled_on_threes"), show: x.fouled_on_threes, lead: i === 0 })),
      footer: `Division I. · ${site}`,
    }));
  }

  // ── Four-point plays ──
  const fpp = [...four].sort((a, b) => n(b, "four_point_plays") - n(a, "four_point_plays"));
  if (fpp[0] && n(fpp[0], "four_point_plays") >= 4) {
    const most = n(fpp[0], "four_point_plays");
    const tied = fpp.filter((r) => n(r, "four_point_plays") === most);
    const next = fpp.find((r) => n(r, "four_point_plays") < most);
    if (tied.length <= 3)
      add("four-point-plays", [
        tied.length === 1 ? `${tied[0].player} (${tied[0].team}) has ${most} four-point plays this season, the most in the country.` : `${WORDS[tied.length]} players have ${most} four-point plays this season:`,
        ...(tied.length === 1 ? [] : [tied.map((r) => `${r.player} (${r.team})`).join("\n")]),
        `A made three, the foul, and the free throw.${next ? ` Nobody else has more than ${next.four_point_plays}.` : ""}`,
      ], unitsCard({
        tag: "ONE DOT, ONE PLAY",
        title: "Four-point plays",
        subtitle: `A made three with the foul · as of ${asOf}`,
        rows: fpp.slice(0, 8).map((x) => ({ label: x.player, sub: short(x.team), full: n(x, "four_point_plays"), part: Math.max(0, n(x, "threes_made_with_foul") - n(x, "four_point_plays")), lead: n(x, "four_point_plays") === most })),
        fullLabel: "Made the free throw",
        partLabel: "Missed it",
        footer: `Division I. · ${site}`,
      }));
  }

  // ── Free throw streaks ──
  const fts = csv(`niche-${s}-streak-free-throws.csv`);
  const going = [...fts].sort((a, b) => n(b, "active") - n(a, "active"));
  if (fts.length >= 3 && going[0]) {
    add("free-throw-streaks", [
      "The longest free throw streaks of the season:",
      fts.slice(0, 3).map((r) => `${r.longest}: ${r.player}, ${r.team}`).join("\n"),
      `The longest still going: ${going[0].player}, ${going[0].team}, ${going[0].active} in a row.`,
    ], barsCard({
      title: "Free throws made in a row, right now",
      subtitle: `Active streaks, across games, with the season's makes/attempts · as of ${asOf}`,
      bars: going.slice(0, 8).map((x, i) => ({ label: x.player, sub: `${short(x.team)} · ${x.made}/${x.attempts}`, value: n(x, "active"), show: x.active, lead: i === 0 })),
      footer: `Division I, every game in the play-by-play. · ${site}`,
    }));
  }

  // ── Threes in a row ──
  const th = csv(`niche-${s}-streak-threes.csv`);
  const hot = [...th].sort((a, b) => n(b, "active") - n(a, "active"))[0];
  if (hot && n(hot, "active") >= 9 && n(hot, "active") === n(th[0], "longest")) {
    add("threes-in-a-row", [
      `${hot.player} (${hot.team}) has made his last ${hot.active} threes.`,
      `It is the longest streak in the country this season, and it is still going.`,
    ], barsCard({
      title: "Most made threes in a row",
      subtitle: `Consecutive threes without a miss, across games · as of ${asOf}`,
      bars: th.slice(0, 8).map((x) => ({ label: x.player, sub: `${short(x.team)}${x.active === x.longest ? " · still going" : ""}`, value: n(x, "longest"), show: x.longest, lead: x.player_id === hot.player_id })),
      footer: `Division I, every game in the play-by-play. · ${site}`,
    }));
  }

  // ── Winners in the last five seconds ──
  const win = csv(`niche-${s}-game-winners.csv`);
  const count = new Map<string, Row[]>();
  for (const w of win) if (w.player) count.set(w.player_id, [...(count.get(w.player_id) ?? []), w]);
  const twice = [...count.values()].filter((l) => l.length >= 2);
  if (twice.length === 1) {
    const l = twice[0];
    add("last-second-winners", [
      `${win.length} games this season have been won by a go-ahead score in the final five seconds.`,
      `One player has done it ${l.length === 2 ? "twice" : `${l.length} times`}: ${l[0].player}, ${l[0].team}.`,
      l.map((w) => `A ${w.kind} to beat ${w.opponent}, ${w.final}`).join("\n"),
    ], numberCard({
      tag: "THE LAST FIVE SECONDS",
      title: "Won at the very end",
      subtitle: `Scores that put the winner ahead for good with 5 seconds or less left · as of ${asOf}`,
      big: String(win.length),
      bigLabel: "Games won that way",
      other: String(win.filter((w) => w.kind === "three").length),
      otherLabel: "Of them on a three",
      rowsTitle: "The most recent",
      rows: win.slice(-7).reverse().map((w) => [`${w.player.length + w.team.length > 27 ? w.player.split(" ").slice(1).join(" ") : w.player}, ${w.team}`, w.final]),
      footer: `Games between Division I teams. · ${site}`,
    }));
  }

  // ── Wire to wire ──
  const led = csv(`niche-${s}-time-led.csv`);
  const wire = [...led].sort((a, b) => n(b, "wire_to_wire_wins") - n(a, "wire_to_wire_wins"));
  if (wire[0] && n(wire[0], "wire_to_wire_wins") > n(wire[1], "wire_to_wire_wins")) {
    const w = wire[0];
    const wins = Number(w.record.split("-")[0]);
    add("wire-to-wire", [
      `${w.team} is ${w.record}.`,
      `In ${w.wire_to_wire_wins} of the ${wins} wins it never trailed, the most wire-to-wire wins in the country.`,
    ], multiplesCard({
      tag: `${w.team.toUpperCase()} · ${w.record}`,
      title: `${w.team}, game by game`,
      subtitle: `The score margin in every game · ${w.wire_to_wire_wins} wins without trailing, the most in Division I`,
      games: [...games.values()].filter((g) => g.home_team_id === n(w, "team_id") || g.away_team_id === n(w, "team_id")).sort((a, b) => a.start_date.localeCompare(b.start_date)).map((g) => {
        const id = n(w, "team_id");
        const flow = flowOf(g.id, id);
        const fin = finalOf(g.id, id);
        return { opponent: ctx.school(g.home_team_id === id ? g.away_team_id : g.home_team_id), result: fin.text, flow, total: lengthOf(g.id), mark: fin.mine > fin.theirs && flow.every((p) => p.margin >= 0) };
      }),
      markLabel: "Never trailed",
      footer: `Games between Division I teams, in order. As of ${asOf}. · ${site}`,
    }));
  }
  const front = led.filter(notable)[0];
  if (front) {
    const list = led.filter(notable).slice(0, 8);
    add("minutes-led", [
      `${front.team} has led for ${pct(n(front, "led_share"))} of its minutes this season, the most of any high-major or ranked team.`,
      `It has trailed for ${Math.round(n(front, "minutes_trailed"))} minutes in total, across ${front.games} games.`,
    ], stackedCard({
      tag: "WHERE THE MINUTES WENT",
      title: "Share of the season spent in front",
      subtitle: `Every minute played, split by the score · as of ${asOf}`,
      rows: list.map((x, i) => ({ label: x.team, sub: x.record, parts: [n(x, "led_share"), Math.max(0, 1 - n(x, "led_share") - n(x, "trailed_share")), n(x, "trailed_share")] as [number, number, number], lead: i === 0 })),
      partLabels: ["Led", "Tied", "Trailed"],
      show: pct,
      footer: `High-major or ranked teams, games between Division I teams. · ${site}`,
    }));
  }

  // ── Perfect games ──
  const perfect = csv(`niche-${s}-perfect-games.csv`).filter((r) => r.opponent_d1 === "true");
  if (perfect[0] && n(perfect[0], "fga") > n(perfect[1], "fga")) {
    const p = perfect[0];
    const hm = perfect.find((r) => notable(r) && r !== p);
    add("perfect-game", [
      `The most shots in a game without a miss this season: ${p.player} (${p.team}), ${p.fgm}/${p.fga} against ${p.opponent}.`,
      ...(hm ? [`On a high-major or ranked team: ${hm.player} (${hm.team}), ${hm.fgm}/${hm.fga} against ${hm.opponent}.`] : []),
    ], (() => {
      // His shots that night: the one game where this player took that many and made them all.
      const byGame = new Map<number, typeof ev.shots>();
      for (const x of ev.shots) if (x.player_id != null && ctx.names.get(x.player_id) === p.player && ctx.school(x.team_id) === p.team) byGame.set(x.game_id, [...(byGame.get(x.game_id) ?? []), x]);
      const night = [...byGame.values()].find((l) => l.length === n(p, "fga") && l.every((x) => x.made)) ?? [];
      const placed = night.filter((x) => x.x != null && x.y != null);
      const kind = (t: string) => night.filter((x) => x.play_type === t).length;
      return courtCard({
        tag: `${p.team.toUpperCase()} · AGAINST ${p.opponent.toUpperCase()}`,
        title: `${p.player} did not miss`,
        subtitle: `Every shot he took that night · the most without a miss this season`,
        shots: placed.map((x) => ({ x: x.x!, y: x.y!, made: x.made })),
        big: `${p.fgm}/${p.fga}`,
        bigLabel: "From the field",
        rows: [["Dunks", String(kind("DunkShot"))], ["Layups", String(kind("LayUpShot") + kind("TipShot"))], ["Jump shots", String(kind("JumpShot"))], ["Threes", p.threes], ["Next most this season", `${perfect[1].fgm}/${perfect[1].fga}`]],
        footer: `Shots from the same spot are spread apart so each one shows.${placed.length < night.length ? ` ${night.length - placed.length} shots have no location.` : ""} · ${site}`,
      });
    })());
  }

  // ── From the other analyses, not yet used ──
  const leaps = csv(`player-leaps-${s}.csv`);
  const diet = leaps.filter((r) => r.high_major === "true" && r.transfer === "true" && r.three_share_last !== "").sort((a, b) => n(b, "three_share_change") - n(a, "three_share_change"))[0];
  if (diet && n(diet, "three_share_change") >= 0.25) {
    add("shot-diet", [
      `${diet.player} took ${pct(n(diet, "three_share_last"))} of his shots from three at ${diet.team_last}.`,
      `At ${diet.team}: ${pct(n(diet, "three_share_now"))}.`,
      `He is ${diet.three_m_now}/${diet.three_a_now} from three this season.`,
    ], numberCard({
      tag: `${diet.team.toUpperCase()} · A NEW SHOT DIET`,
      title: diet.player,
      subtitle: `Share of his shots taken from three · as of ${asOf}`,
      big: pct(n(diet, "three_share_now")),
      bigLabel: `This season at ${diet.team}`,
      other: pct(n(diet, "three_share_last")),
      otherLabel: `Last season at ${diet.team_last}`,
      rowsTitle: "Then and now",
      rows: [
        ["Threes", `${diet.three_m_last}/${diet.three_a_last} → ${diet.three_m_now}/${diet.three_a_now}`],
        ["Threes a game", `${diet.threes_a_game_last} → ${diet.threes_a_game_now}`],
        ["Shots at the rim", `${pct(n(diet, "rim_share_last"))} → ${pct(n(diet, "rim_share_now"))}`],
        ["Points a game", `${diet.ppg_last} → ${diet.ppg_now}`],
      ],
      footer: `Transfers with 100+ shots last season and 60+ this season. · ${site}`,
    }));
  }

  const shifts = csv(`team-shifts-${s}.csv`).filter((r) => r.high_major === "true" || (r.our_rank !== "" && n(r, "our_rank") <= 25));
  const more = [...shifts].sort((a, b) => n(b, "three_change") - n(a, "three_change"));
  if (more[0] && n(more[0], "three_change") >= 0.1) {
    const t = more[0];
    add("more-threes-than-last-year", [
      `${t.team} took ${pct(n(t, "three_last"))} of its shots from three last season.`,
      `This season: ${pct(n(t, "three_now"))}.`,
      "No high-major or ranked team has changed where it shoots from more.",
    ], dumbbellCard({
      tag: "LAST SEASON TO THIS ONE",
      title: "A different team from three",
      subtitle: `Share of shots taken from three · as of ${asOf}`,
      rows: more.slice(0, 7).map((x, i) => ({ label: x.team, sub: `+${Math.round(100 * n(x, "three_change"))} points`, from: n(x, "three_last"), to: n(x, "three_now"), lead: i === 0 })),
      fromLabel: "Last season",
      toLabel: "This season",
      show: pct,
      footer: `The seven biggest rises among high-major or ranked teams. · ${site}`,
    }));
  }

  const ctxTeams = csv(`shot-context-${s}-teams.csv`).filter((r) => n(r, "quick_shots") >= 40);
  const quick = ctxTeams.filter((r) => r.high_major === "true" || (r.our_rank !== "" && n(r, "our_rank") <= 25)).sort((a, b) => n(b, "quick_pps") - n(a, "quick_pps"));
  const all = csv(`shot-context-${s}-teams.csv`);
  const d1 = all.reduce((a, r) => a + n(r, "quick_pps") * n(r, "quick_shots"), 0) / all.reduce((a, r) => a + n(r, "quick_shots"), 0);
  if (quick[0] && n(quick[0], "quick_pps") >= d1 + 0.25) {
    const q = quick[0];
    add("seven-seconds", [
      `${q.team} scores ${n(q, "quick_pps").toFixed(2)} points per shot when it shoots within seven seconds of the other team's shot.`,
      `The Division I average is ${d1.toFixed(2)}.`,
      "No high-major or ranked team is better on the run.",
    ], stripCard({
      tag: "ON THE RUN",
      title: "Seven seconds or less",
      subtitle: `Points per shot within 7 seconds of the other team's shot · as of ${asOf}`,
      points: quick.map((x) => ({ label: x.team, value: n(x, "quick_pps") })),
      name: 4,
      reference: { value: d1, label: "Division I average" },
      show: (v) => v.toFixed(2),
      footer: `High-major or ranked teams with 40+ such shots. · ${site}`,
    }));
  }

  const dir = join(process.cwd(), "tweet-previews", "niche");
  if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  // The order they go out in: mixed, so two streak posts don't sit together.
  const ORDER = ["unanswered-run", "made-shot-streak", "fouled-on-threes", "last-second-winners", "shot-diet", "free-throw-streaks", "run-from-behind", "four-point-plays", "wire-to-wire", "threes-in-a-row", "seven-seconds", "perfect-game", "more-threes-than-last-year", "minutes-led", "erased-in-one-run"];
  out.sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
  let i = 0;
  for (const d of out) {
    const text = d.text.replace(`\n\n${SITE_URL}`, "");
    if (xLength(text) > 280) {
      console.log(`LEFT OUT ${d.slug}: ${xLength(text)} characters`);
      continue;
    }
    const base = join(dir, `n${String(++i).padStart(2, "0")}-${d.slug}`);
    writeFileSync(`${base}.txt`, `${text}\n\nReply underneath:\n${SITE_URL}\n`);
    writeFileSync(`${base}.png`, toPng(d.svg));
    console.log(`\n--- ${base.split("/").pop()} (${xLength(text)})\n${text}`);
  }
  console.log(`\n${i} drafts written to ${dir}. Nothing posted.`);
}

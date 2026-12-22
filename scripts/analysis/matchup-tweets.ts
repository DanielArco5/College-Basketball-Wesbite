/**
 * Tweet drafts for one game, from the numbers `matchup` computed.
 *
 *   npm run analysis -- matchup --a "High Point" --b "LSU"     # first
 *   npm run analysis -- matchup-tweets --a "High Point" --b "LSU"
 *
 * Writes a caption and a card for each to tweet-previews/matchup/.
 * Nothing is posted. --a is the visitor, --b the home team.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { barsCard, numberCard } from "../tweet/drafts";
import { toPng } from "../tweet/render";
import { SITE_URL, xLength } from "../tweet/x";
import { OUT, option, ordinal, type Options } from "./shared";

type Stat = { value: number; percentile: number; rank: number; rank_low: number };
type Side = { team: string; tag: string; games: number; offense: Record<string, Stat>; defense: Record<string, Stat> };
type Rank = { player: string; team: string; value: string; rank: number; of: number };

export async function matchupTweets(_o: Options) {
  const slug = (n: string) => n.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const file = join(OUT, `matchup-${slug(option("--a") ?? "")}-${slug(option("--b") ?? "")}.json`);
  if (!existsSync(file)) throw new Error(`${file} is missing: run the matchup analysis first.`);
  const d = JSON.parse(readFileSync(file, "utf8")) as { teams_ranked: number; a: Side; b: Side; unbeaten: string[]; unbeaten_meetings: { date: string; home: string; away: string; records: string; combined: number }[]; segments: Record<string, number | string>[]; player_ranks: Record<string, Rank[]>; players: { name: string; team: string; rim: string; dunks: number; points: number }[] };
  const { a, b } = d;
  const N = d.teams_ranked;
  const site = "collegebasketballtalk.com";
  const pc = (v: number) => `${Math.round(100 * v)}%`;
  const rec = (s: Side) => s.tag.split(",")[0];
  const wins = (s: Side) => Number(rec(s).split("-")[0]);
  const fewest = (rankHigh: number) => N - rankHigh + 1;
  const who = (list: Rank[], team: string) => list.find((r) => r.team === team);
  const out: { slug: string; text: string; svg: string }[] = [];
  const add = (s: string, lines: string[], svg: string) => out.push({ slug: s, text: lines.join("\n\n"), svg });
  const sub = "Games between Division I teams";

  // 1. The hype post.
  const best = [...d.unbeaten_meetings].sort((x, y) => y.combined - x.combined)[0];
  const combined = wins(a) + wins(b);
  add("unbeatens", [
    `${rec(a)} ${a.team} at ${rec(b)} ${b.team}. Tonight.`,
    `${combined} wins, no losses${best && combined > best.combined ? ": the biggest meeting of unbeaten teams this season" : ""}.`,
    `There are ${d.unbeaten.length} unbeaten teams left in Division I. By midnight there will be ${d.unbeaten.length - 1} at most.`,
  ], numberCard({
    tag: `${a.team.toUpperCase()} AT ${b.team.toUpperCase()} · TONIGHT`,
    title: "Somebody's zero has to go",
    subtitle: `${rec(a)} ${a.team} at ${rec(b)} ${b.team}`,
    big: `${combined}-0`,
    bigLabel: "Combined record",
    other: String(d.unbeaten.length),
    otherLabel: "Unbeaten teams left in Division I",
    rowsTitle: "The unbeatens",
    rows: d.unbeaten.map((u) => [u.replace(/ \d+-0$/, ""), u.split(" ").pop()!]),
    footer: `Records through last night. · ${site}`,
  }));

  // 2. The home team has done this before.
  const ended = d.unbeaten_meetings.filter((m) => m.home === b.team || m.away === b.team).sort((x, y) => x.date.localeCompare(y.date));
  if (ended.length >= 2) {
    const their = ended.map((m) => ({ team: m.home === b.team ? m.away : m.home, record: m.records.split(" v ")[m.home === b.team ? 1 : 0] }));
    add("unbeaten-enders", [
      `${b.team} has already handed two unbeaten teams their first loss this season:`,
      their.map((t) => `${t.team} (${t.record})`).join("\n"),
      `${a.team} (${rec(a)}) is the third to try it.`,
    ], numberCard({
      tag: `${b.team.toUpperCase()} · ${rec(b)}`,
      title: `${b.team} against the unbeaten`,
      subtitle: "Opponents that came in 5-0 or better",
      big: `${their.length}-0`,
      bigLabel: "Record against unbeaten teams",
      other: rec(a),
      otherLabel: `${a.team}, tonight`,
      rowsTitle: "First losses handed out",
      rows: their.map((t) => [t.team, t.record]),
      footer: `${sub}. · ${site}`,
    }));
  }

  // 3. The rim.
  const ruzic = who(d.player_ranks.rim_fg_25, b.team);
  add("the-rim", [
    `${b.team} makes ${pc(b.offense.rim_fg.value)} of its shots at the rim, No. ${b.offense.rim_fg.rank} in Division I.${ruzic ? ` ${ruzic.player} is ${ruzic.value} there.` : ""}`,
    `${a.team} allows the ${ordinal(a.defense.rim_share.rank_low)}-fewest shots at the rim in the country. But teams that get there make ${pc(a.defense.rim_fg.value)}.`,
    "Watch the restricted area tonight.",
  ], numberCard({
    tag: `${a.team.toUpperCase()} AT ${b.team.toUpperCase()} · THE RIM`,
    title: "The game inside the game",
    subtitle: `Shots in the restricted area · games between Division I teams`,
    big: pc(b.offense.rim_fg.value),
    bigLabel: `${b.team} at the rim · No. ${b.offense.rim_fg.rank} of ${N}`,
    other: pc(a.defense.rim_fg.value),
    otherLabel: `What ${a.team} allows there`,
    rowsTitle: `${b.team} at the rim`,
    rows: d.players.filter((p) => p.team === b.team && Number(p.rim.split("/")[1]) >= 15).sort((x, y) => Number(y.rim.split("/")[0]) / Number(y.rim.split("/")[1]) - Number(x.rim.split("/")[0]) / Number(x.rim.split("/")[1])).slice(0, 6).map((p) => [p.name, p.rim]),
    footer: `${a.team}'s opponents take ${pc(a.defense.rim_share.value)} of their shots at the rim, ${ordinal(a.defense.rim_share.rank_low)} fewest of ${N}. · ${site}`,
  }));

  // 4. The two in-between scorers.
  const pa = d.player_ranks.paint_attempts;
  const [pA, pB] = [who(pa, a.team), who(pa, b.team)];
  const un = d.player_ranks.unassisted_makes;
  if (pA && pB && pA.rank <= 10 && pB.rank <= 10) {
    const [uA, uB] = [un.find((r) => r.player === pA.player), un.find((r) => r.player === pB.player)];
    const order = [pA, pB].sort((x, y) => x.rank - y.rank);
    add("in-between", [
      "Two of the five busiest in-between scorers in the country meet tonight.",
      `Shots in the paint, outside the restricted area:\n${order.map((p) => `${p.player}, ${p.team}: ${p.value.split("/")[1]} (No. ${p.rank} in D-I)`).join("\n")}`,
      uA && uB ? `Nobody sets them up: unassisted on ${uA.value} makes (${pA.player.split(" ").slice(-1)[0]}) and ${uB.value} (${pB.player.split(" ").slice(-1)[0]}).` : "",
    ].filter(Boolean), barsCard({
      title: "Floaters, runners and short jumpers",
      subtitle: `Shots in the paint outside the restricted area · games between Division I teams`,
      bars: order.map((p, i) => ({ label: p.player, sub: `${p.team} · made ${p.value.split("/")[0]}`, value: Number(p.value.split("/")[1]), show: `${p.value.split("/")[1]} · No. ${p.rank}`, lead: i === 0 })),
      footer: `Rank among ${pa[0].of.toLocaleString("en-US")} Division I players. · ${site}`,
    }));
  }

  // 5. Unbeaten without the three.
  if (a.offense.three_fg.rank > N * 0.8) {
    add("no-three-needed", [
      `${a.team} is ${rec(a)} and shoots ${pc(a.offense.three_fg.value)} from three. That is No. ${a.offense.three_fg.rank} of ${N} in Division I.`,
      `How: ${pc(a.offense.paint_share.value)} of its shots come in the paint, the ${ordinal(a.offense.paint_share.rank)} most in the country, and it makes ${pc(a.offense.paint_fg.value)} of them (No. ${a.offense.paint_fg.rank}).`,
      `${b.team}'s opponents shoot ${pc(b.defense.three_fg.value)} from three.`,
    ], numberCard({
      tag: `${a.team.toUpperCase()} · ${rec(a)}`,
      title: `${a.team}: unbeaten without the three`,
      subtitle: `Where the points come from · games between Division I teams`,
      big: pc(a.offense.three_fg.value),
      bigLabel: `From three · No. ${a.offense.three_fg.rank} of ${N}`,
      other: pc(a.offense.paint_fg.value),
      otherLabel: `In the paint · No. ${a.offense.paint_fg.rank}`,
      rowsTitle: `${a.team}'s offense, D-I rank`,
      rows: [
        ["Share of shots in the paint", `No. ${a.offense.paint_share.rank}`],
        ["What its shots are worth", `No. ${a.offense.shot_quality.rank}`],
        ["Dunks, share of shots", `No. ${a.offense.dunk_share.rank}`],
        ["Free throw rate", `No. ${a.offense.ft_rate.rank}`],
        ["Share of shots from mid-range", `No. ${a.offense.mid_share.rank}`],
        ["Three-point percentage", `No. ${a.offense.three_fg.rank}`],
      ],
      footer: `Paint: inside the lane, outside the restricted area. · ${site}`,
    }));
  }

  // 6. The home team's best five minutes.
  const segB = d.segments.map((s) => ({ stretch: String(s.stretch), net: Number(s[b.team]), rank: Number(s[`${b.team} rank`]) }));
  const top = [...segB].sort((x, y) => x.rank - y.rank)[0];
  const when: Record<string, string> = { "1H 20-15": "the first five minutes", "1H 15-10": "15:00 to 10:00 of the first half", "1H 10-5": "10:00 to 5:00 of the first half", "1H 5-0": "the last five minutes of the first half", "2H 20-15": "the first five minutes of the second half", "2H 15-10": "15:00 to 10:00 of the second half", "2H 10-5": "10:00 to 5:00 of the second half", "2H 5-0": "the last five minutes" };
  if (top.rank <= 10) {
    add("best-five-minutes", [
      `When ${b.team} wins games: ${when[top.stretch]}.`,
      `It outscores teams by ${top.net.toFixed(1)} points a game in that stretch alone, No. ${top.rank} in Division I.`,
      `In the first five minutes of games it is ${segB[0].net >= 0 ? "+" : ""}${segB[0].net.toFixed(1)} (No. ${segB[0].rank}).`,
    ], barsCard({
      title: `${b.team}, five minutes at a time`,
      subtitle: `Scoring margin per game in each stretch of regulation, with D-I rank · games between Division I teams`,
      bars: segB.map((x) => ({ label: x.stretch.replace("1H", "1st half").replace("2H", "2nd half").replace("-", ":00 to ") + ":00", sub: `No. ${x.rank}`, value: Math.max(0.05, x.net), show: `${x.net >= 0 ? "+" : ""}${x.net.toFixed(1)}`, lead: x === top })),
      footer: `Clock shown as time left in the half. · ${site}`,
    }));
  }

  // 7. What the two defenses take away.
  add("what-the-defenses-take-away", [
    `Teams shoot ${pc(a.defense.two_pt_jumper_fg.value)} on two-point jumpers against ${a.team}. ${a.defense.two_pt_jumper_fg.rank_low === 1 ? "That is the lowest in Division I." : `No. ${a.defense.two_pt_jumper_fg.rank_low} lowest in Division I.`}`,
    `Teams make ${pc(b.defense.layup_fg.value)} of their layups against ${b.team}. That is the ${ordinal(b.defense.layup_fg.rank_low)} lowest.`,
    "Two unbeaten teams, two different ways of taking away the easy two.",
  ], numberCard({
    tag: `${a.team.toUpperCase()} AT ${b.team.toUpperCase()} · DEFENSE`,
    title: "What each defense takes away",
    subtitle: `Opponents' shooting · games between Division I teams`,
    big: pc(a.defense.two_pt_jumper_fg.value),
    bigLabel: `Two-point jumpers vs ${a.team} · lowest of ${N}`,
    other: pc(b.defense.layup_fg.value),
    otherLabel: `Layups vs ${b.team} · ${ordinal(b.defense.layup_fg.rank_low)} lowest`,
    rowsTitle: "Opponents' points per shot",
    rows: [
      [`vs ${a.team}`, `${a.defense.pts_per_shot.value.toFixed(2)} · ${ordinal(a.defense.pts_per_shot.rank_low)} lowest`],
      [`vs ${b.team}`, `${b.defense.pts_per_shot.value.toFixed(2)} · ${ordinal(b.defense.pts_per_shot.rank_low)} lowest`],
      [`3P% vs ${a.team}`, pc(a.defense.three_fg.value)],
      [`3P% vs ${b.team}`, pc(b.defense.three_fg.value)],
    ],
    footer: `Rank among ${N} Division I teams. · ${site}`,
  }));

  // 8. One player.
  const pps = who(d.player_ranks.pps_60, b.team);
  const star = pps && d.players.find((p) => p.name === pps.player);
  if (pps && star && pps.rank <= 10) {
    add("points-per-shot", [
      `${pps.player} (${b.team}) scores ${pps.value} points every time he shoots.`,
      `That is No. ${pps.rank} of ${pps.of.toLocaleString("en-US")} Division I players with 60 or more shots.`,
      `${star.rim} at the rim. ${star.dunks} dunks.`,
    ], barsCard({
      title: "Points per shot",
      subtitle: `${a.team} and ${b.team} players with 60+ shots, and their D-I rank · field goals only`,
      bars: d.player_ranks.pps_60.map((r, i) => ({ label: r.player, sub: `${r.team} · No. ${r.rank}`, value: Number(r.value), show: r.value, lead: i === 0 })),
      footer: `Rank among ${pps.of.toLocaleString("en-US")} Division I players with 60+ shots. · ${site}`,
    }));
  }

  // 9. Shot selection.
  add("shot-selection", [
    `By what their shots are worth before they go in or not, ${a.team} (No. ${a.offense.shot_quality.rank}) and ${b.team} (No. ${b.offense.shot_quality.rank}) are two of the 20 best in Division I at finding good looks.`,
    `Neither settles: mid-range is ${pc(a.offense.mid_share.value)} of ${a.team}'s shots and ${pc(b.offense.mid_share.value)} of ${b.team}'s.`,
  ], numberCard({
    tag: `${a.team.toUpperCase()} AT ${b.team.toUpperCase()} · SHOT SELECTION`,
    title: "Two teams that don't take bad shots",
    subtitle: `Shot quality: what the shots are worth before the result · rank of ${N}`,
    big: `No. ${a.offense.shot_quality.rank}`,
    bigLabel: `${a.team} · shot quality`,
    other: `No. ${b.offense.shot_quality.rank}`,
    otherLabel: `${b.team} · shot quality`,
    rowsTitle: "Average shot distance, feet",
    rows: [
      [a.team, `${a.offense.avg_shot_distance.value.toFixed(1)} · ${ordinal(fewest(a.offense.avg_shot_distance.rank))} shortest`],
      [b.team, `${b.offense.avg_shot_distance.value.toFixed(1)} · ${ordinal(fewest(b.offense.avg_shot_distance.rank))} shortest`],
      [`${a.team} dunks, share of shots`, `No. ${a.offense.dunk_share.rank}`],
      [`${b.team} dunks, share of shots`, `No. ${b.offense.dunk_share.rank}`],
    ],
    footer: `${sub}. · ${site}`,
  }));

  const dir = join(process.cwd(), "tweet-previews", "matchup");
  if (existsSync(dir)) for (const f of readdirSync(dir)) rmSync(join(dir, f));
  mkdirSync(dir, { recursive: true });
  let i = 0;
  for (const t of out) {
    if (xLength(t.text) > 280) {
      console.log(`\nLEFT OUT ${t.slug}: ${xLength(t.text)} characters\n${t.text}`);
      continue;
    }
    const base = join(dir, `m${String(++i).padStart(2, "0")}-${t.slug}`);
    writeFileSync(`${base}.txt`, `${t.text}\n\nReply underneath:\n${SITE_URL}\n`);
    writeFileSync(`${base}.png`, toPng(t.svg));
    console.log(`\n--- ${base.split("/").pop()} (${xLength(t.text)})\n${t.text}`);
  }
  console.log(`\n${i} drafts written to ${dir}. Nothing posted.`);
}

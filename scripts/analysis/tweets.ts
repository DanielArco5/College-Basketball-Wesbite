/**
 * Tweet drafts from the analyses: a caption and a card for each, written
 * to tweet-previews/analysis/ to look over. Nothing is posted.
 *
 *   npm run analysis -- tweets
 *
 * Reads the CSVs in analysis-out/, so run the analyses first (and
 * only-finder for any player whose "only" posts are wanted). A draft
 * whose premise doesn't hold in today's numbers leaves itself out.
 * Then `/draft-tweet analysis/<name>` puts one in the X composer.
 *
 * Rules the captions keep: makes/attempts with a slash; no link in the
 * post (it goes in a reply); shot making, not rebounding; nothing unkind
 * about a player by name; no figure flagged as a small sample.
 */

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { barsCard, numberCard } from "../tweet/drafts";
import { toPng } from "../tweet/render";
import { SITE_URL, xLength } from "../tweet/x";
import { OUT, ordinal, type Options } from "./shared";

type Row = Record<string, string>;

/** A CSV file as rows; quoted cells may hold commas. */
export function csv(name: string): Row[] {
  const file = join(OUT, name);
  if (!existsSync(file)) return [];
  const lines = readFileSync(file, "utf8").trim().split("\n");
  const cells = (line: string) => {
    const out: string[] = [];
    let cur = "";
    let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (quoted) {
        if (c === '"' && line[i + 1] === '"') (cur += '"'), i++;
        else if (c === '"') quoted = false;
        else cur += c;
      } else if (c === '"') quoted = true;
      else if (c === ",") (out.push(cur), (cur = ""));
      else cur += c;
    }
    out.push(cur);
    return out;
  };
  const head = cells(lines[0] ?? "");
  return lines.slice(1).map((l) => Object.fromEntries(cells(l).map((v, i) => [head[i], v])));
}

const n = (r: Row, k: string) => Number(r[k]);
const notable = (r: Row) => r.high_major === "true" || (r.our_rank !== "" && n(r, "our_rank") <= 25) || (r.ap_rank ?? "") !== "";
const pct = (v: number) => `${Math.round(100 * v)}%`;
const last = (name: string) => name.replace(/ (Jr\.?|Sr\.?|II|III|IV)$/, "").split(" ").slice(-1)[0];
const site = "collegebasketballtalk.com";
/** Short enough to sit beside a name on a bar card. */
const short = (team: string) => (team.length > 13 ? `${team.slice(0, 12)}.` : team);
const cap = (t: string) => `${t[0].toUpperCase()}${t.slice(1)}`;

type Draft = { slug: string; text: string; svg: string };

export async function tweets(o: Options) {
  const s = o.season;
  const asOf = new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
  const out: Draft[] = [];
  /** 1 + how many are ahead, and whether anyone is level. */
  const place = (rows: Row[], key: string, me: Row) => {
    const rank = 1 + rows.filter((r) => n(r, key) > n(me, key)).length;
    const tied = rows.some((r) => r !== me && n(r, key) === n(me, key));
    return { rank, text: `${tied ? "tied for " : ""}${ordinal(rank)}` };
  };

  // ── Clutch: a player's line as ranks ──
  const cp = csv(`clutch-${s}-players.csv`);
  const ct = csv(`clutch-${s}-teams.csv`);
  const star = [...cp].filter((r) => n(r, "fga") >= 25).sort((a, b) => n(b, "clutch_pts") - n(a, "clutch_pts"))[0];
  if (star) {
    const team = ct.find((t) => t.team === star.team);
    const ranks = [
      { key: "clutch_pts", label: "points", show: star.clutch_pts },
      { key: "fgm", label: "field goals", show: star.fgm },
      { key: "three_m", label: "made threes", show: star.three_m },
      { key: "ftm", label: "free throws made", show: star.ftm },
    ].map((x) => ({ ...x, ...place(cp, x.key, star) })).filter((x) => x.rank <= 5).sort((a, b) => a.rank - b.rank);
    if (ranks.length >= 2 && team) {
      const board = [...cp].filter((r) => n(r, "fga") >= 12).sort((a, b) => n(b, "clutch_pts") - n(a, "clutch_pts")).slice(0, 8);
      out.push({
        slug: "clutch-player",
        text: [`${star.player} in the clutch this season:`, ranks.map((r) => `${r.text[0].toUpperCase()}${r.text.slice(1)} in ${r.label} (${r.show})`).join("\n"), `${star.team} is ${team.clutch_w}-${team.clutch_l} in clutch games.`, SITE_URL].join("\n\n"),
        svg: barsCard({
          title: "Clutch scoring",
          subtitle: `Last 5:00 or overtime, score within 5 · as of ${asOf}`,
          bars: board.map((r) => ({ label: r.player, sub: short(r.team), value: n(r, "clutch_pts"), show: `${r.clutch_pts} pts`, lead: r === star })),
          footer: `Division I, minimum 12 clutch shots. Bar: points. · ${site}`,
        }),
      });
    }
  }

  // ── Clutch: a team's record ──
  const closers = ct.filter((t) => notable(t) && n(t, "clutch_games") >= 5).sort((a, b) => n(b, "clutch_w") - n(a, "clutch_w") || n(a, "clutch_l") - n(b, "clutch_l"));
  const closer = closers[0];
  if (closer && n(closer, "clutch_w") >= 5) {
    const [w, l] = closer.record.split("-").map(Number);
    out.push({
      slug: "clutch-record",
      text: [`${closer.team} is ${closer.clutch_w}-${closer.clutch_l} in clutch games this season.`, `It is ${closer.record} overall. ${closer.clutch_w} of the ${w} wins were within 5 points in the last five minutes.`, SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${closer.record} · CLUTCH GAMES`,
        title: `${closer.team}: living in close games`,
        subtitle: `Games within 5 in the last 5:00 or overtime · as of ${asOf}`,
        big: `${closer.clutch_w}-${closer.clutch_l}`,
        bigLabel: "Record in clutch games",
        other: `${w - n(closer, "clutch_w")}-${l - n(closer, "clutch_l")}`,
        otherLabel: "Record in every other game",
        rowsTitle: "Most clutch wins, high-major or ranked",
        rows: closers.slice(0, 6).map((t) => [t.team, `${t.clutch_w}-${t.clutch_l}`]),
        footer: `Games between Division I teams. · ${site}`,
      }),
    });
  }

  // ── Clutch: free throws against the record ──
  const line = ct.filter((t) => notable(t) && n(t, "fta") >= 25).sort((a, b) => n(b, "ftm") / n(b, "fta") - n(a, "ftm") / n(a, "fta"))[0];
  if (line && n(line, "ftm") / n(line, "fta") >= 0.85) {
    const losing = n(line, "clutch_l") > n(line, "clutch_w");
    out.push({
      slug: "clutch-free-throws",
      text: [`${line.team} is ${line.ftm}/${line.fta} at the free throw line in clutch time this season. Best of any high-major.`, `${line.team} is ${line.clutch_w}-${line.clutch_l} in those games.`, ...(losing ? ["Free throws aren't the problem."] : []), SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${line.record} · CLUTCH TIME`,
        title: `${line.team} at the line, late and close`,
        subtitle: `Last 5:00 or overtime, score within 5 · as of ${asOf}`,
        big: `${line.ftm}/${line.fta}`,
        bigLabel: `Free throws (${pct(n(line, "ftm") / n(line, "fta"))})`,
        other: `${line.clutch_w}-${line.clutch_l}`,
        otherLabel: "Record in those games",
        footer: `High-major or ranked teams with 25+ clutch free throws. · ${site}`,
      }),
    });
  }

  // ── Player leap ──
  const leaps = csv(`player-leaps-${s}.csv`);
  const leap = leaps.filter((r) => r.high_major === "true" && n(r, "usage_change") >= 0.02 && r.rim_share_last !== "" && n(r, "fga_now") >= 100).sort((a, b) => n(b, "efg_change") - n(a, "efg_change"))[0];
  if (leap) {
    const where = leap.transfer === "true" ? [` at ${leap.team_last}`, ` at ${leap.team}`] : ["", ""];
    out.push({
      slug: "player-leap",
      text: [`${leap.player} last season${where[0]}: ${n(leap, "pts_per_shot_last").toFixed(2)} points per shot.`, `This season${where[1]}: ${n(leap, "pts_per_shot_now").toFixed(2)}.`, `He took ${pct(n(leap, "rim_share_last"))} of his shots at the rim then. Now ${pct(n(leap, "rim_share_now"))}.`, SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${leap.team.toUpperCase()} · THE LEAP`,
        title: leap.player,
        subtitle: `Points per shot, field goals only · as of ${asOf}`,
        big: n(leap, "pts_per_shot_now").toFixed(2),
        bigLabel: "This season",
        other: n(leap, "pts_per_shot_last").toFixed(2),
        otherLabel: `Last season${where[0]}`,
        rowsTitle: "Then and now",
        rows: [
          ["Points a game", `${leap.ppg_last} → ${leap.ppg_now}`],
          ["Shots at the rim", `${pct(n(leap, "rim_share_last"))} → ${pct(n(leap, "rim_share_now"))}`],
          ["Shots from three", `${pct(n(leap, "three_share_last"))} → ${pct(n(leap, "three_share_now"))}`],
          ["Usage", `${pct(n(leap, "usage_last"))} → ${pct(n(leap, "usage_now"))}`],
          ["Shots taken", `${leap.fga_last} → ${leap.fga_now}`],
        ],
        footer: `Players with 100+ shots in each season. · ${site}`,
      }),
    });
  }

  // ── Luck ledger ──
  const luck = csv(`luck-ledger-${s}-teams.csv`).sort((a, b) => n(b, "offense_gap") - n(a, "offense_gap"));
  const kept = csv(`luck-ledger-${s}-persistence.csv`).find((r) => r.side === "off");
  if (luck[0] && kept) {
    const t = luck[0];
    out.push({
      slug: "luck-ledger",
      text: [`${t.team} has scored ${Math.round(n(t, "offense_gap"))} more points than its shots are worth this season, the most in the country.`, `Last year, teams like that kept about ${pct(n(kept, "share_kept"))} of it.`, SITE_URL].join("\n\n"),
      svg: barsCard({
        title: "Points above what the shots were worth",
        subtitle: `Field goal points minus what the shots were worth, offense · as of ${asOf}`,
        bars: luck.slice(0, 8).map((r, i) => ({ label: r.team, sub: `${r.record} · worth ${Math.round(n(r, "expected"))}`, value: n(r, "offense_gap"), show: `+${Math.round(n(r, "offense_gap"))}`, lead: i === 0 })),
        footer: `Expected points: our shot-quality model. Games between Division I teams. · ${site}`,
      }),
    });
  }

  // ── Trailing at halftime ──
  const gs = csv(`game-state-${s}.csv`);
  const back = gs.filter(notable).sort((a, b) => n(b, "wins_trailing_at_half") - n(a, "wins_trailing_at_half") || n(a, "trailed_at_half") - n(b, "trailed_at_half"))[0];
  if (back && n(back, "wins_trailing_at_half") >= 3) {
    const all = n(back, "wins_trailing_at_half") === n(back, "trailed_at_half");
    out.push({
      slug: "halftime-comebacks",
      text: [`${back.team} has trailed at halftime ${back.trailed_at_half} times this season.`, `It has won ${all ? "all " : ""}${back.wins_trailing_at_half} of them.`, `No high-major or ranked team has more wins after trailing at the break.`, SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${back.record} · AFTER THE BREAK`,
        title: `${back.team}: never out of it`,
        subtitle: `Games against Division I teams · as of ${asOf}`,
        big: back.trail_at_half,
        bigLabel: "When trailing at halftime",
        other: back.lead_at_half,
        otherLabel: "When leading at halftime",
        rowsTitle: "This season",
        rows: [["Biggest comeback", `down ${back.biggest_comeback}`], ["Leading with 5:00 left", back.lead_with_5], ["Record", back.record]],
        footer: `Halftime scores from the play-by-play. · ${site}`,
      }),
    });
  }

  // ── Duo ──
  const pairs = csv(`duos-${s}-passer-scorer.csv`).sort((a, b) => n(b, "baskets") - n(a, "baskets"));
  if (pairs[0]) {
    const p = pairs[0];
    out.push({
      slug: "duo",
      text: [`The most productive duo in college basketball: ${p.passer} to ${p.scorer} (${p.team}), ${p.baskets} baskets.`, `${pct(n(p, "share_of_scorer_makes"))} of ${last(p.scorer)}'s made shots start with one passer.`, SITE_URL].join("\n\n"),
      svg: barsCard({
        title: "Passer to scorer",
        subtitle: `Baskets one player has assisted for one teammate · as of ${asOf}`,
        bars: pairs.slice(0, 8).map((r, i) => ({ label: `${last(r.passer)} to ${last(r.scorer)}`, sub: short(r.team), value: n(r, "baskets"), show: r.baskets, lead: i === 0 })),
        footer: `Division I. An assist is only recorded on a made shot. · ${site}`,
      }),
    });
  }

  // ── Better against the best ──
  const opp = csv(`opponent-splits-${s}-players.csv`);
  const riser = opp.filter((r) => notable(r) && n(r, "top50_games") >= 3 && n(r, "others_games") >= 3 && n(r, "top50_shots") >= 25 && n(r, "ppg") >= 10).sort((a, b) => n(b, "top50_ppg_minus_others") - n(a, "top50_ppg_minus_others"))[0];
  if (riser && n(riser, "top50_ppg_minus_others") >= 5) {
    out.push({
      slug: "better-against-the-best",
      text: [`${riser.player} (${riser.team}) averages ${n(riser, "others_ppg").toFixed(1)} points against teams outside our top 50.`, `Against the top 50: ${n(riser, "top50_ppg").toFixed(1)}, on ${riser.top50_fg} shooting.`, SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${riser.team.toUpperCase()} · BY OPPONENT`,
        title: `${riser.player}: better against the best`,
        subtitle: `Points a game by the opponent's place in our ratings · as of ${asOf}`,
        big: n(riser, "top50_ppg").toFixed(1),
        bigLabel: `Against the top 50 (${riser.top50_games} games)`,
        other: n(riser, "others_ppg").toFixed(1),
        otherLabel: `Against everyone else (${riser.others_games} games)`,
        footer: `Players averaging 20+ minutes, 3+ games each way. · ${site}`,
      }),
    });
  }

  // ── A change of pace ──
  const shifts = csv(`team-shifts-${s}.csv`);
  const pace = shifts.filter((r) => notable(r) && r.pace_change !== "").sort((a, b) => Math.abs(n(b, "pace_change")) - Math.abs(n(a, "pace_change")))[0];
  if (pace && Math.abs(n(pace, "pace_change")) >= 5) {
    out.push({
      slug: "change-of-pace",
      text: [`${pace.team} played ${n(pace, "pace_last").toFixed(1)} possessions a game last season.`, `This season: ${n(pace, "pace_now").toFixed(1)}.`, `No high-major or ranked team has changed its pace more.`, SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${pace.record} · A DIFFERENT TEAM`,
        title: `${pace.team}: ${n(pace, "pace_change") > 0 ? "playing faster" : "slowing down"}`,
        subtitle: `Possessions a game · as of ${asOf}`,
        big: n(pace, "pace_now").toFixed(1),
        bigLabel: "This season",
        other: n(pace, "pace_last").toFixed(1),
        otherLabel: "Last season",
        rowsTitle: "Share of shots, then and now",
        rows: (["rim", "mid", "three"] as const).filter((z) => pace[`${z}_last`] !== "").map((z) => [{ rim: "At the rim", mid: "Mid-range", three: "From three" }[z], `${pct(n(pace, `${z}_last`))} → ${pct(n(pace, `${z}_now`))}`]),
        footer: `Possessions estimated from the box score. · ${site}`,
      }),
    });
  }

  // ── And-ones ──
  const sc = csv(`shot-context-${s}-players.csv`).filter(notable).sort((a, b) => n(b, "and_ones") - n(a, "and_ones"));
  if (sc[0] && n(sc[0], "and_ones") >= 8) {
    const p = sc[0];
    const tie = sc.filter((r) => r.and_ones === p.and_ones);
    out.push({
      slug: "and-ones",
      text: tie.length > 1
        ? [`${tie.length === 2 ? "Two" : tie.length} players on high-major teams have ${p.and_ones} and-ones this season:`, tie.map((r) => `${r.player} (${r.team})`).join("\n"), `Nobody else has more than ${sc[tie.length]?.and_ones}.`, SITE_URL].join("\n\n")
        : [`${p.player} (${p.team}) has ${p.and_ones} and-ones this season.`, `No player on a high-major or ranked team has more.`, SITE_URL].join("\n\n"),
      svg: barsCard({
        title: "And-ones",
        subtitle: `Made baskets with a free throw to follow · as of ${asOf}`,
        bars: sc.slice(0, 8).map((r, i) => ({ label: r.player, sub: short(r.team), value: n(r, "and_ones"), show: r.and_ones, lead: i < tie.length })),
        footer: `High-major and ranked teams, games between Division I teams. · ${site}`,
      }),
    });
  }

  // ── The "only" posts, for every player the only-finder has been run on ──
  for (const file of existsSync(OUT) ? readdirSync(OUT).filter((f) => f.startsWith("only-") && f.endsWith(`-${s}-clubs.csv`)) : []) {
    const base = file.replace(/-clubs\.csv$/, "");
    const clubs = csv(file);
    const ranks = csv(`${base}-ranks.csv`);
    const value = (key: string) => ranks.find((r) => r.key === key)?.value ?? "";
    const isPlayer = ranks.some((r) => r.key === "ppg");
    // A club any fan can read: scoring with a shooting percentage.
    const club = clubs.find((c) => c.count === "1" && ["ppg + three_pct", "ppg + ft_pct", "ppg + fg_pct"].includes(c.stats));
    if (isPlayer && club) {
      const who = club.members.replace(/\s*\((.*)\)$/, ", $1");
      const second = club.stats.split(" + ")[1];
      const label = { three_pct: "from three", ft_pct: "at the line", fg_pct: "from the field" }[second]!;
      out.push({
        slug: `${base.replace(`-${s}`, "")}`,
        text: [`The only player in the country averaging ${club.thresholds.replace(" a game and ", " on ").replace("points on", "points on")}:`, `${who}. ${value("ppg")} a game, ${value(second)} ${label}.`, SITE_URL].join("\n\n"),
        svg: numberCard({
          tag: "THE ONLY ONE",
          title: who,
          subtitle: `${club.thresholds} · as of ${asOf}`,
          big: value("ppg"),
          bigLabel: "Points a game",
          other: value(second),
          otherLabel: `${label[0].toUpperCase()}${label.slice(1)}`,
          rowsTitle: "Rank in Division I",
          rows: ranks.filter((r) => n(r, "d1_rank") <= 25).slice(0, 5).map((r) => [r.stat.replace(/ \(.*\)$/, ""), ordinal(n(r, "d1_rank"))]),
          footer: `Players with 150+ minutes; percentages need a minimum of attempts. · ${site}`,
        }),
      });
    }
    const top = ranks.filter((r) => r.high_major_rank !== "" && n(r, "high_major_rank") <= 3).slice(0, 4);
    const name = (club?.members ?? clubs[0]?.members.split("; ")[0] ?? "").replace(/\s*\(.*\)$/, "");
    if (isPlayer && top.length >= 3 && name) {
      out.push({
        slug: `${base.replace(`-${s}`, "")}-ranks`,
        text: [`${name} among high-major players this season:`, top.map((r) => `${ordinal(n(r, "high_major_rank"))} in ${r.stat.replace(/ \(.*\)$/, "").replace("points a game", "points per game")}`).join("\n"), SITE_URL].join("\n\n"),
        svg: barsCard({
          title: `${name} this season`,
          subtitle: `Rank among high-major players · as of ${asOf}`,
          bars: top.map((r, i) => ({ label: cap(r.stat.replace(/ \(.*\)$/, "")), sub: r.value, value: 4 - Math.min(3, n(r, "high_major_rank")), show: ordinal(n(r, "high_major_rank")), lead: i === 0 })),
          footer: `High-major players with 150+ minutes. · ${site}`,
        }),
      });
    }
  }

  // ── Write them ──
  const dir = join(process.cwd(), "tweet-previews", "analysis");
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  let i = 0;
  for (const d of out) {
    const text = d.text.split("\n").filter((l) => !l.startsWith(SITE_URL)).join("\n").replace(/\n{3,}/g, "\n\n").trim();
    if (xLength(text) > 280) {
      console.log(`\nLEFT OUT ${d.slug}: ${xLength(text)} characters`);
      continue;
    }
    const name = `${String(++i).padStart(2, "0")}-${d.slug}`;
    writeFileSync(join(dir, `${name}.png`), toPng(d.svg));
    writeFileSync(join(dir, `${name}.txt`), `${text}\n\nReply underneath:\n${SITE_URL}\n`);
    console.log(`\n── ${name} (${xLength(text)}/280) ──\n${text}`);
  }
  console.log(`\n${i} drafts written to ${dir}. Nothing posted. To look at one in the composer: /draft-tweet analysis/<name>`);
}

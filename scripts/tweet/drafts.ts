/**
 * Drafts, by hand only: a batch of one-number findings from the site's
 * own export, each as a caption and a card, written to a folder to read
 * and post by hand. Nothing here is ever sent.
 *
 *   npm run tweet -- drafts          # writes tweet-previews/drafts/
 *
 * Run after `npm run export-data`; no database calls. Every finding is
 * recomputed from data/<season>/, so yesterday's draft never carries
 * yesterday's numbers. A finding whose premise no longer holds (a team
 * lost, a count fell to nothing) leaves itself out.
 *
 * Rules the captions keep: one number against one comparison; nothing
 * unkind about a player by name; nothing the data can't see.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { FG, MUTED, PANEL, RULE, W, clip, esc, frame, onDark } from "./render";
import { threesPost } from "./finding";
import { SITE_URL } from "./x";

const ORANGE = "#F29A30";
const GREY = "#6F6255";

export type Draft = { slug: string; text: string; svg: string; note?: string };

type Bar = { label: string; sub?: string; value: number; show?: string; lead?: boolean };

/** Horizontal bars, the leader in orange. */
function barsCard(o: { title: string; subtitle: string; bars: Bar[]; footer: string }) {
  // Few bars are drawn taller and sit in the middle of the card.
  const rowH = Math.min(78, Math.floor(460 / o.bars.length));
  const top = 150 + (460 - rowH * o.bars.length) / 2;
  const x0 = 470;
  const full = W - 56 - 110 - x0;
  const max = Math.max(...o.bars.map((b) => b.value)) || 1;
  const rows = o.bars.map((b, i) => {
    const y = top + i * rowH;
    const w = Math.max(4, (full * b.value) / max);
    return `<text x="56" y="${y + rowH * 0.6}" font-size="${b.lead ? 24 : 21}" font-weight="${b.lead ? 700 : 500}" fill="${FG}">${esc(clip(b.label, 26))}</text>
      ${b.sub ? `<text x="${x0 - 20}" y="${y + rowH * 0.58}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(b.sub)}</text>` : ""}
      <rect x="${x0}" y="${y + 5}" width="${w.toFixed(1)}" height="${rowH - 14}" rx="5" fill="${b.lead ? ORANGE : GREY}"/>
      <text x="${(x0 + w + 14).toFixed(1)}" y="${y + rowH * 0.62}" font-size="${b.lead ? 26 : 21}" font-weight="700" fill="${b.lead ? ORANGE : FG}">${esc(b.show ?? String(b.value))}</text>`;
  });
  return frame(
    `<text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">${esc(o.title)}</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">${esc(o.subtitle)}</text>
    ${rows.join("\n")}`,
    o.footer,
  );
}

/** One big number against one comparison, with a short list beside it. */
function numberCard(o: {
  tag: string;
  title: string;
  subtitle: string;
  big: string;
  bigLabel: string;
  other: string;
  otherLabel: string;
  rows?: [string, string][];
  rowsTitle?: string;
  footer: string;
}) {
  const split = o.rows?.length ? 600 : W - 56;
  const rows = (o.rows ?? []).map(([label, value], i) => {
    const y = 236 + i * 52;
    return `<line x1="${split + 60}" x2="${W - 84}" y1="${y - 34}" y2="${y - 34}" stroke="${RULE}"/>
      <text x="${split + 60}" y="${y}" font-size="21" fill="${FG}">${esc(clip(label, 30))}</text>
      <text x="${W - 84}" y="${y}" font-size="23" font-weight="700" fill="${FG}" text-anchor="end">${esc(value)}</text>`;
  });
  return frame(
    `<text x="56" y="40" font-size="15" font-weight="700" letter-spacing="2" fill="${ORANGE}">${esc(o.tag)}</text>
    <text x="56" y="84" font-size="40" font-weight="700" fill="${FG}">${esc(clip(o.title, 44))}</text>
    <text x="56" y="116" font-size="21" fill="${MUTED}">${esc(o.subtitle)}</text>
    <rect x="56" y="150" width="${split - 56}" height="460" rx="14" fill="${PANEL}"/>
    <text x="88" y="196" font-size="15" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${esc(o.bigLabel.toUpperCase())}</text>
    <text x="84" y="330" font-size="140" font-weight="700" fill="${ORANGE}">${esc(o.big)}</text>
    <line x1="88" x2="${split - 32}" y1="386" y2="386" stroke="${RULE}"/>
    <text x="88" y="430" font-size="15" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${esc(o.otherLabel.toUpperCase())}</text>
    <text x="86" y="530" font-size="92" font-weight="700" fill="${FG}">${esc(o.other)}</text>
    ${o.rows?.length ? `<rect x="${split + 28}" y="150" width="${W - 56 - split - 28}" height="460" rx="14" fill="${PANEL}"/>
    <text x="${split + 60}" y="186" font-size="15" font-weight="700" letter-spacing="1.5" fill="${MUTED}">${esc((o.rowsTitle ?? "").toUpperCase())}</text>` : ""}
    ${rows.join("\n")}`,
    o.footer,
  );
}

const pct = (v: number, places = 0) => `${(100 * v).toFixed(places)}%`;
const words = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];
const word = (n: number) => words[n] ?? String(n);

export function drafts(season: number): Draft[] {
  const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), "data", String(season), f), "utf8"));
  const school = new Map((read("teams.json") as { id: number; school: string }[]).map((t) => [t.id, t.school]));
  const rated = read("ratings.json").formula.rows as { team_id: number; school: string; wins: number; losses: number; rk: number }[];
  const record = new Map(rated.map((r) => [r.team_id, r]));
  const quality = read("quality.json").teams as {
    team_id: number;
    offense: { qualityRating: number; makingRating: number };
  }[];
  const tend = read("tend.json") as {
    league: { team: Record<string, number> };
    teams: Record<string, { games: number; v: Record<string, [number, number]> }>;
    players: Record<string, { minutes: number; v: Record<string, [number, number]> }>;
  };
  const games = read("games.json") as Record<string, {
    date: string; opponent: string; opponentId: number | null; result?: string;
    taken: number[]; allowed: number[]; box?: number[] | null; oppBox?: number[] | null;
  }[]>;
  const box = read("box.json") as {
    player_id: number; team_id: number; games: number | null; points: number | null;
    fgm: number | null; fga: number | null; three_m: number | null; three_a: number | null; ftm: number | null; fta: number | null;
  }[];
  const names = new Map((read("totals.json").players as { player_id: number; player_name: string }[]).map((p) => [p.player_id, p.player_name]));
  const eff = read("eff.json").players as Record<string, { ppp: number | null }>;
  const through = new Date(read("meta.json").generatedAt as string);
  const asOf = through.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });
  const site = "collegebasketballtalk.com";
  const zones = (id: number) => {
    const rows = read(`zones/team-${id}.json`).offense as { zone: string; attempts: number; makes: number }[];
    const z = new Map(rows.map((r) => [r.zone, r]));
    return { mid: z.get("mid_range")?.attempts ?? 0, rim: z.get("restricted_area") ?? { attempts: 0, makes: 0 }, all: rows.reduce((n, r) => n + r.attempts, 0) };
  };
  const out: Draft[] = [];

  // ── Unbeaten on its shot-making, and unbeaten in spite of it ──
  const looks = [...quality].sort((a, b) => b.offense.qualityRating - a.offense.qualityRating);
  const unbeaten = rated.filter((r) => r.losses === 0 && r.wins >= 7);
  const grade = (id: number) => quality.find((q) => q.team_id === id)?.offense;
  const lucky = unbeaten
    .map((r) => ({ r, g: grade(r.team_id) }))
    .filter((x) => x.g && x.r.rk <= 25 && x.g.qualityRating < 45 && x.g.makingRating - x.g.qualityRating >= 25)
    .sort((a, b) => a.g!.qualityRating - b.g!.qualityRating)[0];
  if (lucky) {
    const { r, g } = lucky;
    out.push({
      slug: `unbeaten-on-makes-${r.school}`,
      text: [`${r.school} is ${r.wins}-0 while taking worse shots than most of Division I.`, `The looks: ${Math.round(g!.qualityRating)} out of 100.\nWhat it does with them: ${Math.round(g!.makingRating)}.`, "Elite at hard shots, or a correction waiting to happen?", SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${r.wins}-0 · NO. ${r.rk} IN OUR RATINGS`,
        title: `${r.school}: making shots it shouldn't`,
        subtitle: `Offense, 0 to 100, 50 is the Division I average · as of ${asOf}`,
        big: String(Math.round(g!.makingRating)),
        bigLabel: "Shot making",
        other: String(Math.round(g!.qualityRating)),
        otherLabel: "Shot quality (the looks)",
        footer: `Looks: what the shots are worth before the result. Makes: scoring beyond that. · ${site}`,
      }),
    });
  }
  const due = unbeaten
    .map((r) => ({ r, g: grade(r.team_id) }))
    .filter((x) => x.g && looks[0].team_id === x.r.team_id && x.g.makingRating < 60)[0];
  if (due) {
    const { r, g } = due;
    out.push({
      slug: `unbeaten-and-due-${r.school}`,
      text: [`The scariest ${r.wins}-0 team in the country hasn't shot well yet.`, `${r.school} gets the best looks in Division I (${Math.round(g!.qualityRating)} out of 100) and is only average at making them (${Math.round(g!.makingRating)}).`, "What happens when they start falling?", SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: `${r.wins}-0 · NO. ${r.rk} IN OUR RATINGS`,
        title: `${r.school}: best shots in Division I`,
        subtitle: `Offense, 0 to 100, 50 is the Division I average · as of ${asOf}`,
        big: String(Math.round(g!.qualityRating)),
        bigLabel: "Shot quality (the looks) · No. 1",
        other: String(Math.round(g!.makingRating)),
        otherLabel: "Shot making",
        rows: looks.slice(0, 6).map((q, i) => [`${i + 1}. ${school.get(q.team_id) ?? ""}`, String(Math.round(q.offense.qualityRating))]),
        rowsTitle: "Best looks in Division I",
        footer: `Looks: what the shots are worth before the result. Makes: scoring beyond that. · ${site}`,
      }),
    });
  }

  // ── The mid-range gap ──
  const mids = Object.entries(tend.teams)
    .filter(([id, t]) => t.games >= 5 && t.v.mid && record.has(Number(id)))
    .map(([id]) => ({ id: Number(id), name: school.get(Number(id)) ?? "", ...zones(Number(id)) }));
  if (mids.length > 10) {
    const most = [...mids].sort((a, b) => b.mid - a.mid)[0];
    const fewest = [...mids].sort((a, b) => a.mid / a.all - b.mid / b.all).slice(0, 3);
    const sum = fewest.reduce((n, t) => n + t.mid, 0);
    out.push({
      slug: "mid-range-gap",
      text: [`${most.name} has taken ${most.mid} mid-range shots this season.`, `${fewest[0].name}, ${fewest[1].name} and ${fewest[2].name} have taken ${sum}. Combined.`, "Same sport. Allegedly.", SITE_URL].join("\n\n"),
      svg: barsCard({
        title: "Same sport, different shot",
        subtitle: `Mid-range attempts this season, as of ${asOf}`,
        bars: [
          { label: most.name, sub: `${pct(most.mid / most.all)} of its shots`, value: most.mid, lead: true },
          ...fewest.map((t) => ({ label: t.name, sub: `${pct(t.mid / t.all, 1)} of its shots`, value: t.mid })),
        ],
        footer: `The most in Division I, and the three teams that shoot it least. · ${site}`,
      }),
    });
  }

  // ── The glass ──
  const boards = Object.entries(tend.teams)
    .filter(([id, t]) => t.v.oreb && record.has(Number(id)))
    .map(([id, t]) => ({ name: school.get(Number(id)) ?? "", v: t.v.oreb[0] }))
    .sort((a, b) => b.v - a.v);
  if (boards.length && tend.league.team.oreb) {
    const [best] = boards;
    out.push({
      slug: `offensive-rebounds-${best.name}`,
      text: [`A ${best.name} miss is close to a coin flip for a second chance.`, `It gets back ${pct(best.v)} of its own misses. The Division I average is ${pct(tend.league.team.oreb)}.`, "You have to stop them twice.", SITE_URL].join("\n\n"),
      svg: numberCard({
        tag: "OFFENSIVE REBOUND RATE",
        title: `${best.name} misses, ${best.name} ball`,
        subtitle: `Share of its own misses a team rebounds · as of ${asOf}`,
        big: pct(best.v),
        bigLabel: best.name,
        other: pct(tend.league.team.oreb),
        otherLabel: "Division I average",
        rows: boards.slice(0, 6).map((b, i) => [`${i + 1}. ${b.name}`, pct(b.v, 1)]),
        rowsTitle: "Best in Division I",
        footer: `From players' box-score lines. · ${site}`,
      }),
    });
  }

  // ── More threes than twos ──
  const threes = Object.entries(tend.teams)
    .filter(([id, t]) => t.v.three && record.has(Number(id)))
    .map(([id, t]) => ({ name: school.get(Number(id)) ?? "", v: t.v.three[0] }))
    .sort((a, b) => b.v - a.v);
  const over = threes.filter((t) => t.v > 0.5);
  if (over.length) {
    out.push({
      slug: "more-threes-than-twos",
      text: [`We live in a world where ${over.length} Division I teams shoot more threes than twos.`, `${over[0].name} leads the way: ${pct(over[0].v, 1)} of its shots come from deep.`, SITE_URL].join("\n\n"),
      svg: barsCard({
        title: `${over.length} teams, more threes than twos`,
        subtitle: `Share of shots from three, as of ${asOf} · Division I average ${pct(tend.league.team.three ?? 0, 1)}`,
        bars: over.slice(0, 9).map((t, i) => ({ label: t.name, value: t.v, show: pct(t.v, 1), lead: i === 0 })),
        footer: `The ${Math.min(9, over.length)} highest of ${over.length} teams above 50%. · ${site}`,
      }),
    });
  }

  // ── Scored the most and lost ──
  const losses = Object.entries(games).flatMap(([id, gs]) =>
    gs.filter((g) => g.opponentId != null && g.box && g.result?.startsWith("L")).map((g) => ({ team: school.get(Number(id)) ?? "", g })),
  ).sort((a, b) => b.g.box![2] - a.g.box![2]);
  if (losses.length >= 5) {
    const [top] = losses;
    out.push({
      slug: "most-points-in-a-loss",
      text: [`Imagine scoring ${top.g.box![2]} and losing.`, `${top.team} doesn't have to. ${top.g.result!.slice(2).split("-").reverse().join("-")}, ${top.g.opponent}.`, SITE_URL].join("\n\n"),
      svg: barsCard({
        title: "Most points in a loss this season",
        subtitle: `Games between Division I teams, as of ${asOf}`,
        bars: losses.slice(0, 6).map((l, i) => ({ label: l.team, sub: `${l.g.result} vs ${clip(l.g.opponent, 18)}`, value: l.g.box![2], lead: i === 0 })),
        footer: site,
      }),
    });
  }

  // ── Efficient at high usage ──
  const club = Object.entries(tend.players)
    .map(([id, p]) => ({ name: names.get(Number(id)) ?? "", team: school.get(box.find((b) => b.player_id === Number(id))?.team_id ?? -1) ?? "", usage: p.v.usage?.[0] ?? 0, ppp: eff[id]?.ppp ?? 0, minutes: p.minutes }))
    .filter((p) => p.name && p.minutes >= 200 && p.usage >= 0.28 && p.ppp >= 1.2)
    .sort((a, b) => b.usage - a.usage);
  if (club.length >= 2 && club.length <= 8) {
    out.push({
      slug: "high-usage-and-efficient",
      text: ["Carrying an offense is supposed to cost you efficiency.", `${word(club.length)} players use 28% of their team's possessions and still score 1.20 a trip:`, club.map((p) => `${p.name} (${p.team})`).join("\n"), SITE_URL].join("\n\n"),
      svg: barsCard({
        title: `A club of ${word(club.length).toLowerCase()}`,
        subtitle: `Usage 28%+ and 1.20+ points per possession, 200+ minutes · as of ${asOf}`,
        bars: club.map((p, i) => ({ label: p.name, sub: `${clip(p.team, 16)} · ${p.ppp.toFixed(2)} per poss.`, value: p.usage, show: pct(p.usage, 1), lead: i === 0 })),
        footer: `Bar: usage rate. · ${site}`,
      }),
    });
  }

  // ── 50/40/90 ──
  const sharp = box
    .filter((b) => (b.fga ?? 0) >= 60 && (b.three_a ?? 0) >= 25 && (b.fta ?? 0) >= 20 && b.fgm! / b.fga! >= 0.5 && b.three_m! / b.three_a! >= 0.4 && b.ftm! / b.fta! >= 0.9 && names.has(b.player_id))
    .sort((a, b) => (b.points ?? 0) - (a.points ?? 0));
  if (sharp.length >= 2 && sharp.length <= 12) {
    const p = sharp[0];
    out.push({
      slug: "50-40-90",
      text: ["50/40/90 is the rarest shooting line in basketball.", `${word(sharp.length)} players are on pace for it.`, `The leading scorer among them is ${names.get(p.player_id)} (${school.get(p.team_id)}): ${p.points} points on ${Math.round((100 * p.fgm!) / p.fga!)}/${Math.round((100 * p.three_m!) / p.three_a!)}/${Math.round((100 * p.ftm!) / p.fta!)}.`, SITE_URL].join("\n\n"),
      svg: barsCard({
        title: "50/40/90 watch",
        subtitle: `50% from the field, 40% from three, 90% at the line · as of ${asOf}`,
        bars: sharp.slice(0, 9).map((b, i) => ({
          label: names.get(b.player_id) ?? "",
          sub: `${clip(school.get(b.team_id) ?? "", 14)} · ${Math.round((100 * b.fgm!) / b.fga!)}/${Math.round((100 * b.three_m!) / b.three_a!)}/${Math.round((100 * b.ftm!) / b.fta!)}`,
          value: b.points ?? 0,
          show: `${b.points} pts`,
          lead: i === 0,
        })),
        footer: `Minimum 60 field goal attempts, 25 threes and 20 free throws. Bar: points. · ${site}`,
      }),
    });
  }

  // ── The AP top 12: the three lately against the three all season ──
  // The poll is typed in by hand (scripts/tweet/ap-poll.json) each Monday;
  // a poll more than a week old leaves this draft out.
  const pollFile = join(process.cwd(), "scripts", "tweet", "ap-poll.json");
  const poll = existsSync(pollFile) ? (JSON.parse(readFileSync(pollFile, "utf8")) as { released: string; top: string[] }) : null;
  if (poll && through.getTime() - new Date(`${poll.released}T12:00:00-05:00`).getTime() < 7.5 * 86400000) {
    const LAST = 3;
    const teamRows = read("teams.json") as { id: number; school: string; primary_color: string | null; color_override: string | null }[];
    const trend = poll.top.flatMap((name, i) => {
      const t = teamRows.find((x) => x.school === name);
      const played = t ? (games[String(t.id)] ?? []).filter((g) => g.taken[1] > 0) : [];
      if (!t || played.length < LAST + 3) return [];
      const sum = (list: typeof played) => list.reduce((n, g) => [n[0] + g.taken[2], n[1] + g.taken[3]], [0, 0]);
      const [m, a] = sum(played.slice(0, LAST));
      const [sm, sa] = sum(played);
      if (a < 40 || !sa) return [];
      return [{ rank: i + 1, school: name, color: t.color_override ?? t.primary_color, m, a, recent: m / a, season: sm / sa, record: record.get(t.id) }];
    });
    if (trend.length === poll.top.length) {
      const by = [...trend].sort((x, y) => y.recent - y.season - (x.recent - x.season));
      const [hot, cold] = [by[0], by[by.length - 1]];
      const up = trend.filter((t) => t.recent > t.season).length;
      const line = (t: (typeof trend)[number]) => `No. ${t.rank} ${t.school}, ${t.m}/${t.a} (${pct(t.recent)}) in its last ${word(LAST).toLowerCase()}. Season: ${pct(t.season)}`;
      const half = Math.ceil(trend.length / 2);
      const colW = (W - 56 * 2 - 28) / 2;
      const rowH = 74;
      const top = 176;
      const cell = (t: (typeof trend)[number], n: number) => {
        const x = 56 + (n >= half ? colW + 28 : 0);
        const y = top + (n % half) * rowH;
        const d = Math.round(100 * t.recent) - Math.round(100 * t.season);
        const tone = d > 0 ? ORANGE : d < 0 ? "#6FA8DC" : MUTED;
        return `${n % half ? `<line x1="${x + 18}" x2="${x + colW - 18}" y1="${y}" y2="${y}" stroke="${RULE}"/>` : ""}
        <text x="${x + 44}" y="${y + 45}" font-size="24" font-weight="700" fill="${MUTED}" text-anchor="end">${t.rank}</text>
        <rect x="${x + 56}" y="${y + 16}" width="6" height="${rowH - 32}" rx="3" fill="${onDark(t.color)}"/>
        <text x="${x + 76}" y="${y + 36}" font-size="23" font-weight="700" fill="${FG}">${esc(clip(t.school, 16))}</text>
        <text x="${x + 76}" y="${y + 59}" font-size="15" fill="${MUTED}">${t.m}/${t.a} last ${LAST}${t.record ? ` · ${t.record.wins}-${t.record.losses}` : ""}</text>
        <text x="${x + colW - 208}" y="${y + 46}" font-size="22" fill="${MUTED}" text-anchor="end">${pct(t.season)}</text>
        <text x="${x + colW - 112}" y="${y + 46}" font-size="26" font-weight="700" fill="${FG}" text-anchor="end">${pct(t.recent)}</text>
        <text x="${x + colW - 20}" y="${y + 46}" font-size="24" font-weight="700" fill="${tone}" text-anchor="end">${d > 0 ? "▲ +" : d < 0 ? "▼ −" : ""}${Math.abs(d)}</text>`;
      };
      const head = (x: number) => `<rect x="${x}" y="${top - 38}" width="${colW}" height="${38 + half * rowH}" rx="14" fill="${PANEL}"/>
        <text x="${x + 76}" y="${top - 12}" font-size="13" font-weight="700" letter-spacing="1.5" fill="${MUTED}">AP RANK · TEAM</text>
        <text x="${x + colW - 208}" y="${top - 12}" font-size="13" font-weight="700" letter-spacing="1.5" fill="${MUTED}" text-anchor="end">SEASON</text>
        <text x="${x + colW - 112}" y="${top - 12}" font-size="13" font-weight="700" letter-spacing="1.5" fill="${MUTED}" text-anchor="end">LAST ${LAST}</text>
        <text x="${x + colW - 20}" y="${top - 12}" font-size="13" font-weight="700" letter-spacing="1.5" fill="${MUTED}" text-anchor="end">CHANGE</text>`;
      out.push({
        slug: "ap-top-12-threes",
        text: [`Is the three falling for the AP top ${trend.length}? ${word(up)} of ${word(trend.length).toLowerCase()} are shooting it better over their last ${word(LAST).toLowerCase()} games than on the season.`, `Heating up: ${line(hot)}.`, `Cooling off: ${line(cold)}.`, SITE_URL].join("\n\n"),
        svg: frame(
          `<text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">The AP top ${trend.length}: is the three falling?</text>
          <text x="56" y="106" font-size="21" fill="${MUTED}">Three-point % over each team's last ${word(LAST).toLowerCase()} games against its season · as of ${asOf}</text>
          ${head(56)}${head(56 + colW + 28)}
          ${trend.map(cell).join("\n")}`,
          `AP poll of ${new Date(`${poll.released}T12:00:00-05:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}. Change in percentage points. Three games is a small sample. · ${site}`,
        ),
      });
    }
  }

  // ── One player against whole teams (scripts/tweet/finding.ts) ──
  const one = threesPost(season);
  if (!("skip" in one)) out.push({ slug: "one-player-whole-teams", text: one.text, svg: one.svgs[0] });

  return out;
}

/**
 * A one-off finding, by hand only: how the teams that shoot the most
 * mid-range jumpers have done against the teams that shoot the fewest.
 *
 * Reads the site's own export (data/<season>/tend.json and ratings.json),
 * so run it after `npm run export-data`; no database calls.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BG, FG, MUTED, PANEL, clip, esc, frame, W } from "./render";
import { SITE_URL } from "./x";

const GROUP = 20;
const SHOWN = 5;
const MIN_GAMES = 5;
const COLD = "#E94039";
const HOT = "#4DCF6E";

type Team = { school: string; wins: number; losses: number; mid: number; offRank: number };

export function midRangePost(season: number) {
  const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), "data", String(season), f), "utf8"));
  const tend = read("tend.json") as { teams: Record<string, { games: number; v: Record<string, [number, number]> }> };
  const rows = read("ratings.json").formula.rows as {
    team_id: number; school: string; wins: number; losses: number; ranks: { offense: number };
  }[];
  const byId = new Map(rows.map((r) => [String(r.team_id), r]));

  const teams: Team[] = [];
  for (const [id, t] of Object.entries(tend.teams)) {
    const r = byId.get(id);
    if (!r || t.games < MIN_GAMES || !t.v.mid) continue;
    teams.push({ school: r.school, wins: r.wins, losses: r.losses, mid: t.v.mid[0], offRank: r.ranks.offense });
  }
  teams.sort((a, b) => b.mid - a.mid);
  const most = teams.slice(0, GROUP);
  const fewest = teams.slice(-GROUP).reverse();
  const record = (g: Team[]) => `${g.reduce((n, t) => n + t.wins, 0)}-${g.reduce((n, t) => n + t.losses, 0)}`;
  const share = (t: Team) => `${(100 * t.mid).toFixed(t.mid < 0.1 ? 1 : 0)}%`;

  const best = [...fewest].sort((a, b) => a.offRank - b.offRank)[0];
  const text = [
    `The ${GROUP} D1 teams that shoot the most mid-range jumpers are a combined ${record(most)}.`,
    `The ${GROUP} that shoot the fewest are ${record(fewest)}.`,
    `Same sport, mirror-image records.`,
    `${best.school} takes ${share(best)} of its shots from mid-range and has the No. ${best.offRank} offense in the country.`,
    SITE_URL,
  ].join("\n\n");

  const colW = (W - 56 * 2 - 32) / 2;
  const top = 138;
  const panel = (x: number, title: string, accent: string, g: Team[]) => {
    const list = g.slice(0, SHOWN).map((t, i) => {
      const y = top + 250 + i * 44;
      return `<text x="${x + 28}" y="${y}" font-size="22" fill="${FG}">${esc(clip(t.school, 24))}</text>
        <text x="${x + colW - 150}" y="${y}" font-size="20" fill="${MUTED}" text-anchor="end">${t.wins}-${t.losses}</text>
        <text x="${x + colW - 28}" y="${y}" font-size="22" font-weight="700" fill="${accent}" text-anchor="end">${share(t)}</text>`;
    });
    return `<rect x="${x}" y="${top}" width="${colW}" height="${470}" rx="14" fill="${PANEL}"/>
      <rect x="${x}" y="${top}" width="${colW}" height="52" rx="14" fill="${accent}"/>
      <rect x="${x}" y="${top + 30}" width="${colW}" height="22" fill="${accent}"/>
      <text x="${x + 28}" y="${top + 35}" font-size="21" font-weight="700" letter-spacing="2" fill="${BG}">${title}</text>
      <text x="${x + 28}" y="${top + 150}" font-size="92" font-weight="700" fill="${accent}">${record(g)}</text>
      <text x="${x + 28}" y="${top + 186}" font-size="18" fill="${MUTED}">combined record, ${GROUP} teams</text>
      <text x="${x + colW - 28}" y="${top + 214}" font-size="14" letter-spacing="1" fill="${MUTED}" text-anchor="end">SHARE OF SHOTS FROM MID-RANGE</text>
      ${list.join("\n")}`;
  };
  const svg = frame(
    `<text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">Long twos, short records</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">Division I teams by how often they shoot from mid-range, 2026-27</text>
    ${panel(56, "MOST MID-RANGE", COLD, most)}
    ${panel(56 + colW + 32, "FEWEST MID-RANGE", HOT, fewest)}`,
    `${teams.length} Division I teams with ${MIN_GAMES}+ games  ·  collegebasketballtalk.com`,
  );

  const summary = [`most: ${record(most)}`, ...most.map((t) => `  ${share(t)} ${t.school} ${t.wins}-${t.losses}`),
    `fewest: ${record(fewest)}`, ...fewest.map((t) => `  ${share(t)} ${t.school} ${t.wins}-${t.losses}`)].join("\n");
  return { text, svgs: [svg], summary };
}

// ── One player against whole teams ─────────────────────────────────────

const ORANGE = "#F29A30";
const TEAM_BAR = "#6F6255";

/**
 * By hand only: the player with the most made threes in Division I, and
 * every team that has made fewer. Skips itself when no team has.
 */
export function threesPost(season: number) {
  const read = (f: string) => JSON.parse(readFileSync(join(process.cwd(), "data", String(season), f), "utf8"));
  const schools = new Map((read("teams.json") as { id: number; school: string }[]).map((t) => [t.id, t.school]));
  const rated = new Map(
    (read("ratings.json").formula.rows as { team_id: number; games: number }[]).map((r) => [r.team_id, r.games]),
  );
  // Official box scores, not the shot data: a game without shot tracking
  // would leave a team's threes short and the claim wrong.
  const box = read("box.json") as {
    player_id: number; team_id: number; games: number | null; three_m: number | null; three_a: number | null;
  }[];
  const names = new Map(
    (read("totals.json").players as { player_id: number; player_name: string }[]).map((p) => [p.player_id, p.player_name]),
  );
  const through = new Date(read("meta.json").generatedAt as string);
  through.setUTCDate(through.getUTCDate() - 1);
  const asOf = through.toLocaleDateString("en-US", { month: "long", day: "numeric", timeZone: "America/New_York" });

  // A mid-season transfer has a row per team; his threes are all of them.
  const made = new Map<number, { team: number; makes: number; attempts: number; games: number }>();
  const teamMade = new Map<number, number>();
  for (const r of box) {
    const m = made.get(r.player_id) ?? { team: r.team_id, makes: 0, attempts: 0, games: 0 };
    m.makes += r.three_m ?? 0;
    m.attempts += r.three_a ?? 0;
    m.games += r.games ?? 0;
    made.set(r.player_id, m);
    teamMade.set(r.team_id, (teamMade.get(r.team_id) ?? 0) + (r.three_m ?? 0));
  }
  const [id, line] = [...made].filter(([p]) => names.has(p)).sort((a, b) => b[1].makes - a[1].makes || a[1].attempts - b[1].attempts)[0];
  const best = { ...line, name: names.get(id)! };
  const games = best.games;
  // Only teams the site rates: all of Division I.
  const fewer = [...teamMade]
    .filter(([t, n]) => rated.has(t) && n < best.makes)
    .map(([t, n]) => ({ school: schools.get(t) ?? "", makes: n, games: rated.get(t) ?? 0 }))
    .sort((a, b) => b.makes - a.makes || a.school.localeCompare(b.school));
  if (!fewer.length) return { skip: `no Division I team has made fewer threes than ${best.name}` };

  const school = schools.get(best.team) ?? "";
  const count = fewer.length === 1 ? "One Division I team has" : `${numberWord(fewer.length)} Division I teams have`;
  const text = [
    `${best.name} (${school}) has made ${best.makes} threes in ${games} games.`,
    `${count} made fewer.`,
    `Not ${fewer.length} players. ${fewer.length === 1 ? "A whole team" : `${fewer.length} teams`}.`,
    SITE_URL,
  ].join("\n\n");

  // The player, then as many teams as fit, most threes first.
  const SHOW = 10;
  const shown = fewer.slice(0, SHOW);
  const top = 150;
  const rowH = 43;
  const x0 = 470;
  const full = W - 56 - 90 - x0;
  const bar = (i: number, label: string, sub: string, n: number, color: string, bold: boolean) => {
    const y = top + i * rowH;
    return `<text x="56" y="${y + 24}" font-size="${bold ? 24 : 21}" font-weight="${bold ? 700 : 500}" fill="${FG}">${esc(clip(label, 24))}</text>
      <text x="${x0 - 20}" y="${y + 23}" font-size="15" fill="${MUTED}" text-anchor="end">${esc(sub)}</text>
      <rect x="${x0}" y="${y + 4}" width="${Math.max(4, (full * n) / best.makes).toFixed(1)}" height="${rowH - 14}" rx="5" fill="${color}"/>
      <text x="${(x0 + (full * n) / best.makes + 14).toFixed(1)}" y="${y + 25}" font-size="${bold ? 26 : 21}" font-weight="700" fill="${bold ? color : FG}">${n}</text>`;
  };
  const svg = frame(
    `<text x="56" y="68" font-size="40" font-weight="700" fill="${FG}">One player, ${numberWord(fewer.length).toLowerCase()} team${fewer.length === 1 ? "" : "s"}</text>
    <text x="56" y="106" font-size="21" fill="${MUTED}">Made threes this season, through ${asOf}</text>
    ${bar(0, best.name, `${school} · ${games} games`, best.makes, ORANGE, true)}
    ${shown.map((t, i) => bar(i + 1, t.school, `${t.games} games`, t.makes, TEAM_BAR, false)).join("\n")}`,
    (fewer.length > SHOW ? `The ${SHOW} closest of ${fewer.length} teams with fewer.  ·  ` : "Every Division I team with fewer.  ·  ") +
      "collegebasketballtalk.com",
  );
  const summary = [`${best.name} (${school}): ${best.makes}/${best.attempts} from three in ${games} games`,
    `${fewer.length} teams with fewer:`, ...fewer.map((t) => `  ${t.makes}  ${t.school} (${t.games} games)`)].join("\n");
  return { text, svgs: [svg], summary };
}

function numberWord(n: number) {
  return ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"][n] ?? String(n);
}

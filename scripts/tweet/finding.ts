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

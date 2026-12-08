import { conferenceOf } from "@/lib/conferences";
import { LIVE_SEASON, SEASONS, accentFor, getRatings, getTeamGames, getTeamZones, getTeams, seasonLabel, type Season } from "@/lib/static-data";
import type { Zone } from "@/lib/court";
import { LAB_ZONES, type LabFile, type LabTeam, type LabZone } from "./types";

/**
 * The Shot Lab's data: every team's shots by zone, taken and allowed, in
 * one small file per season (app/lab-data/[name]/route.ts), so two teams
 * can be laid over each other in the browser. Build time only.
 */

const ZONES: Record<LabZone, Zone[]> = {
  rim: ["restricted_area"],
  paint: ["paint_non_ra"],
  mid: ["mid_range"],
  cornerL: ["corner_3_left"],
  cornerR: ["corner_3_right"],
  arc: ["wing_3_left", "top_3", "wing_3_right"],
};

export const labName = (s: number) => `zones-${s}.json`;

export function labFile(name: string): LabFile | null {
  const s = SEASONS.find((x) => labName(x) === name);
  if (!s) return null;
  const teams: LabTeam[] = [];
  const total = LAB_ZONES.map(() => [0, 0]);
  for (const t of getTeams(s)) {
    const z = getTeamZones(s, t.id);
    const side = (rows: typeof z.offense) => {
      const by = new Map(rows.map((r) => [r.zone, r]));
      return LAB_ZONES.map((k) => ZONES[k].reduce((n, zone) => [n[0] + (by.get(zone)?.attempts ?? 0), n[1] + (by.get(zone)?.makes ?? 0)], [0, 0]));
    };
    const off = side(z.offense);
    const def = side(z.defense);
    if (!off.some((c) => c[0]) || !def.some((c) => c[0])) continue;
    off.forEach((c, i) => {
      total[i][0] += c[0];
      total[i][1] += c[1];
    });
    teams.push([t.id, t.school, conferenceOf(t.id, s, t.conference) ?? "", accentFor(t), getTeamGames(s, t.id).length, ...off.flat(), ...def.flat(), t.alt_color ?? ""]);
  }
  if (!teams.length) return null;
  const all = total.reduce((n, c) => n + c[0], 0);
  const round = (v: number) => Math.round(v * 10000) / 10000;
  return {
    season: s,
    league: total.map((c): [number, number] => [round(c[0] / all), round(c[1] / Math.max(c[0], 1))]),
    teams: teams.sort((a, b) => String(a[1]).localeCompare(String(b[1]))),
  };
}

export const labNames = () => SEASONS.map((s) => labName(s)).filter((n) => labFile(n));

/** The seasons the page offers, and the two teams it opens on: our top two. */
export function labSeasons() {
  const names = new Set(labNames());
  const seasons = SEASONS.filter((s: Season) => names.has(labName(s))).map((s) => ({
    season: s as number,
    label: seasonLabel(s),
    live: s === LIVE_SEASON,
    url: `/lab-data/${labName(s)}`,
  }));
  const rows = (getRatings(LIVE_SEASON)?.formula as { rows?: { rk: number; team_id: number }[] } | undefined)?.rows ?? [];
  const top = [...rows].sort((a, b) => a.rk - b.rk);
  return { seasons, start: [top[0]?.team_id ?? 0, top[1]?.team_id ?? 0] as [number, number] };
}

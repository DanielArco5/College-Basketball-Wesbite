import { conferenceOf } from "@/lib/conferences";
import {
  LIVE_SEASON,
  SEASONS,
  getPlayer,
  getRoster,
  getTeam,
  getTeams,
  getTendencies,
  playerIds,
  seasonLabel,
  type Season,
} from "@/lib/static-data";
import { PLAYER_TENDENCIES, TEAM_TENDENCIES, GROUP_LABEL, type Score, type Tendency } from "@/lib/tendencies";
import { playerTable, teamTable, RANKED_MINUTES } from "@/app/charts/percentiles";
import type { Sheet, SheetColumn, SheetRow } from "./types";

/**
 * The leaderboard tables: every qualified player and team with every
 * number on the Tendencies block and on the percentile bars. Built once,
 * at build time, and written out as one JSON file per table
 * (app/sheets/[name]/route.ts) that the page fetches when it is opened,
 * so a few thousand rows aren't baked into the HTML.
 */

export type SheetKind = "player" | "team" | "defense";
export type SheetSet = "tendencies" | "percentiles";

const POSITION: Record<string, string> = { G: "Guard", F: "Forward", C: "Center" };
const round = (v: number) => Math.round(v * 10000) / 10000;
const n = (v: number | null | undefined) => (v == null ? -1 : v);

function positions(s: Season) {
  const out = new Map<number, string>();
  for (const t of getTeams(s)) for (const p of getRoster(s, t.id)) if (p.position) out.set(p.player_id, POSITION[p.position] ?? p.position);
  return out;
}

function playerRow(s: Season, id: number, pos: Map<number, string>, pages: Set<number>) {
  const p = getPlayer(s, id);
  if (!p) return null;
  const team = getTeam(s, p.teamId);
  return [id, p.name, team?.school ?? p.team ?? "", (team && conferenceOf(team.id, s, team.conference)) ?? "", pos.get(id) ?? "", pages.has(id) ? 1 : 0];
}

function teamRow(s: Season, id: number) {
  const t = getTeam(s, id);
  if (!t) return null;
  const conf = conferenceOf(t.id, s, t.conference) ?? "";
  return [id, t.school, conf, conf, "", 1];
}

function tendencyColumn(t: Tendency): SheetColumn {
  return {
    key: t.key,
    label: t.label,
    group: GROUP_LABEL[t.group],
    low: false,
    format: t.pct ? { mult: 100, places: t.places ?? 1, suffix: "%" } : { mult: t.scale ?? 1, places: t.places ?? 1, suffix: "" },
    title: [t.of[0].toUpperCase() + t.of.slice(1), t.floor ? `Needs ${t.floor}+ ${t.floorOf}` : "", t.note ?? ""].filter(Boolean).join(". "),
  };
}

function tendencies(s: Season, kind: SheetKind): Sheet | null {
  const file = getTendencies(s);
  if (!file || kind === "defense") return null;
  const list = (kind === "player" ? PLAYER_TENDENCIES : TEAM_TENDENCIES).filter((t) => file.ranked[kind][t.key]);
  const cells = (v: Record<string, Score>) => list.flatMap((t) => (v[t.key] ? [round(v[t.key][0]), v[t.key][1]] : [-1, -1]));
  const rows: SheetRow[] = [];
  if (kind === "player") {
    const pos = positions(s);
    const pages = playerIds();
    for (const [key, p] of Object.entries(file.players)) {
      const head = playerRow(s, Number(key), pos, pages);
      if (head) rows.push([...head, p.games, Math.round(p.minutes), Math.round(p.fga), ...cells(p.v)]);
    }
  } else {
    for (const [key, t] of Object.entries(file.teams)) {
      const head = teamRow(s, Number(key));
      if (head) rows.push([...head, t.games, -1, -1, ...cells(t.v)]);
    }
  }
  return { columns: list.map(tendencyColumn), rows };
}

function percentiles(s: Season, kind: SheetKind): Sheet | null {
  const t = kind === "player" ? playerTable(s) : teamTable(s, kind === "defense" ? "defense" : "offense");
  const pos = kind === "player" ? positions(s) : new Map<number, string>();
  const pages = playerIds();
  const rows = t.rows.flatMap((r): SheetRow[] => {
    const head = kind === "player" ? playerRow(s, r.id, pos, pages) : teamRow(s, r.id);
    return head ? [[...head, n(r.games), n(r.minutes), n(r.fga), ...r.cells.flatMap((c) => (c ? [round(c[0]), c[1]] : [-1, -1]))]] : [];
  });
  if (!rows.length) return null;
  return {
    columns: t.columns.map((c) => ({
      key: c.key,
      label: c.label,
      group: c.group,
      low: c.low,
      format: c.format,
      title: [c.low ? "Lower is better" : "", c.floor ? `Needs ${c.floor}` : ""].filter(Boolean).join(". "),
    })),
    rows,
  };
}

const KINDS: Record<SheetSet, SheetKind[]> = { tendencies: ["player", "team"], percentiles: ["player", "team", "defense"] };

export const sheetName = (set: SheetSet, kind: SheetKind, s: number) => `${set}-${kind}-${s}.json`;

/** One table, by its file name; null for a name that isn't one. */
export function sheet(name: string): Sheet | null {
  const m = /^(tendencies|percentiles)-(player|team|defense)-(\d{4})\.json$/.exec(name);
  const s = SEASONS.find((x) => m && x === Number(m[3]));
  if (!m || !s) return null;
  return (m[1] === "tendencies" ? tendencies : percentiles)(s, m[2] as SheetKind);
}

/** Every table that exists, for the route to write out. */
export function sheetNames(): string[] {
  return (Object.keys(KINDS) as SheetSet[]).flatMap((set) =>
    KINDS[set].flatMap((kind) => SEASONS.map((s) => sheetName(set, kind, s)).filter((name) => sheet(name))),
  );
}

/** What a page needs to offer its tables: the seasons, and each one's file per kind. */
export function sheetSeasons(set: SheetSet) {
  const names = new Set(sheetNames());
  return SEASONS.flatMap((s) => {
    const urls = Object.fromEntries(
      KINDS[set].filter((k) => names.has(sheetName(set, k, s))).map((k) => [k, `/sheets/${sheetName(set, k, s)}`]),
    );
    return Object.keys(urls).length ? [{ season: s as number, label: seasonLabel(s), live: s === LIVE_SEASON, urls }] : [];
  });
}

export const PLAYER_FLOOR = `${RANKED_MINUTES}+ minutes`;

import { conferenceOf } from "@/lib/conferences";
import { withAboveBreak } from "@/lib/court";
import {
  LIVE_SEASON,
  SEASONS,
  accentFor,
  getEfficiency,
  getLeagueJumpers,
  getLeagueTotals,
  getPlayer,
  getPlayerBox,
  getPlayerGames,
  getPlayerQuality,
  getQuality,
  getPlayerTotals,
  getPlayerZones,
  getRoster,
  getTeam,
  getTeamBox,
  getTeamGames,
  getTeamQuality,
  getTeamShooters,
  getTeamTotals,
  getTeamZones,
  getTendencies,
  playerIds,
  seasonLabel,
  seasonsFor,
  type Season,
  type Totals,
  type ZoneStat,
} from "@/lib/static-data";
import type { Line } from "@/lib/efficiency";
import type { SeasonData } from "./ChartView";
import type { EffView } from "./Efficiency";
import type { GameRow } from "./GameLog";
import type { QualityLine } from "./QualityStrip";
import { playerSliders, teamSliders } from "./percentiles";
import { GROUP_LABEL, PLAYER_TENDENCIES, TEAM_TENDENCIES, show, type Group, type Score, type Tendency } from "@/lib/tendencies";
import type { TendencySet } from "./Tendencies";
import { boardHref } from "@/app/tendencies/href";
import { currentFormula } from "@/lib/rankings";
import type { RosterPlayer, RosterSeason, RosterStats } from "./Roster";

/**
 * Turns the exported JSON into the props a chart page hands its client
 * view. Runs at build time only; the view never sees lib/static-data.
 */

const TOTAL_KEYS = [
  "attempts",
  "makes",
  "three_attempts",
  "three_makes",
  "untracked_attempts",
  "jumper_attempts",
  "jumper_makes",
] as const;

/** Only what the chart draws: the exported rows also carry ids and names. */
function slim(rows: ZoneStat[]): ZoneStat[] {
  return withAboveBreak(rows).map((z) => ({
    zone: z.zone,
    attempts: z.attempts,
    makes: z.makes,
    raw_fg_pct: z.raw_fg_pct,
    fg_pct: z.fg_pct,
    league_fg_pct: z.league_fg_pct,
    fg_pct_vs_league: z.fg_pct_vs_league,
    color_bucket: z.color_bucket,
    ...(z.attempt_share === undefined ? {} : { attempt_share: z.attempt_share }),
  }));
}

function pickTotals(row: Totals): Totals {
  return Object.fromEntries(TOTAL_KEYS.map((k) => [k, row[k] ?? 0])) as Totals;
}

/** A copy of `row` without the named fields. */
function without<T extends object, K extends keyof T>(row: T, ...keys: K[]): Omit<T, K> {
  const out = { ...row };
  for (const k of keys) delete out[k];
  return out;
}

const slug = (conference: string) => conference.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** The shot-quality strip for a player's season, if he has enough shots to rate. */
function playerQuality(s: Season, id: number): QualityLine | null {
  const file = getQuality(s);
  const q = getPlayerQuality(s, id);
  if (!file || !q) return null;
  return {
    kind: "player",
    rating: q.rating,
    qualityRating: q.qualityRating,
    makingRating: q.makingRating,
    perShot: q.quality,
    leaguePerShot: file.league.quality,
    shots: q.shots,
    rank: q.rank,
    of: file.players.filter((p) => p.rank).length,
    minAttempts: file.minAttempts,
    added: q.added,
  };
}

/** The same for one side of a team. */
function teamQuality(s: Season, id: number, side: "offense" | "defense"): QualityLine | null {
  const file = getQuality(s);
  const q = getTeamQuality(s, id);
  if (!file || !q) return null;
  const line = q[side];
  return {
    kind: side,
    rating: line.rating,
    qualityRating: line.qualityRating,
    makingRating: line.makingRating,
    perShot: line.quality,
    leaguePerShot: file.league.quality,
    shots: line.shots,
    rank: line.rank,
    of: file.teams.length,
    minAttempts: 0,
    added: null,
  };
}

/** The rows of a Tendencies block, grouped as the page reads. */
function tendencyGroups(
  list: Tendency[],
  groups: Group[],
  mine: Record<string, Score>,
  league: Record<string, number>,
  kind: "player" | "team",
  season: number,
): TendencySet["groups"] {
  return groups
    .map((g) => ({
      label: GROUP_LABEL[g],
      rows: list.flatMap((t) => {
        const v = mine[t.key];
        if (t.group !== g || !v) return [];
        const composite = t.key === "pressure";
        return [{
          label: t.label,
          pct: v[1],
          raw: composite ? "" : show(t, v[0]),
          d1: composite || league[t.key] == null ? "" : show(t, league[t.key]),
          of: t.of,
          note: t.note ?? null,
          href: boardHref(kind, t.key, season),
        }];
      }),
    }))
    .filter((g) => g.rows.length);
}

function playerTendencies(s: Season, id: number): TendencySet | null {
  const file = getTendencies(s);
  const p = file?.players[id];
  if (!file || !p) return null;
  const groups = tendencyGroups(PLAYER_TENDENCIES, ["diet", "creation", "profile"], p.v, file.league.player, "player", s);
  if (!groups.length) return null;
  const n = (v: number) => Math.round(v).toLocaleString("en-US");
  return {
    groups,
    counts: `${n(p.fga)} FGA · ${n(p.fgm)} FGM · ${n(p.minutes)} minutes · ${p.games} games`,
    against: "Division I players with 100 or more minutes",
    notes: [
      "Each rate is pulled toward the Division I rate before it is ranked, more so on few attempts, so the percentile and the rate beside it can disagree for a small sample. A row is left out until he has enough attempts for it.",
      ...(p.v.pressure
        ? ["Rim pressure is not a count of drives: nothing in the data records one. It reads a back-to-the-basket scorer as an attacker, misses the guard who drives to pass, and, since assists are only recorded on makes, says least about players who get to the rim and miss."]
        : []),
    ],
  };
}

function teamTendencies(s: Season, id: number, side: "offense" | "defense"): TendencySet | null {
  const file = getTendencies(s);
  const t = file?.teams[id];
  if (!file || !t) return null;
  const groups = tendencyGroups(
    TEAM_TENDENCIES,
    side === "defense" ? ["forced"] : ["diet", "profile", "creation"],
    t.v,
    file.league.team,
    "team",
    s,
  );
  if (!groups.length) return null;
  return {
    groups,
    counts: `${t.games} games`,
    against: "Division I teams",
    notes:
      side === "defense"
        ? [`Not opponent-adjusted: these are what ${t.games} opponents did against this team, and a schedule of three-happy teams will look like a defense that gives up threes.`]
        : ["Rebound and turnover figures come from players' box-score lines, which leave out rebounds and turnovers credited to the team."],
  };
}

/** Division I totals for the shot-mix tiles, two-point jumpers included. */
function leagueTotals(s: Season) {
  const league = getLeagueTotals(s);
  return league && { ...league, ...getLeagueJumpers(s) };
}

/** Fewest minutes for a usage rate (Roster.tsx prints the same number). */
const USAGE_MINUTES = 100;
const usageCache = new Map<string, Map<number, number>>();

/**
 * Usage rate, 0 to 1: the share of his team's plays a player ended (a
 * shot, a turnover or a trip to the line) while he was on the floor. The
 * standard box-score formula, so it compares with other sites:
 *
 *   (FGA + 0.44 FTA + TO) x (team minutes / 5)
 *   -------------------------------------------
 *   minutes x team (FGA + 0.44 FTA + TO)
 *
 * Null under 100 minutes: a few garbage-time shots would otherwise read
 * as the highest usage on the team.
 */
function usageOf(s: Season, teamId: number | undefined, playerId: number): number | null {
  if (teamId == null) return null;
  const key = `${s}:${teamId}`;
  let team = usageCache.get(key);
  if (!team) {
    usageCache.set(key, (team = new Map()));
    const rows = getTeamBox(s, teamId);
    const used = (r: (typeof rows)[number]) => (r.fga ?? 0) + 0.44 * (r.fta ?? 0) + (r.turnovers ?? 0);
    const all = rows.reduce((n, r) => n + used(r), 0);
    const minutes = rows.reduce((n, r) => n + (r.minutes ?? 0), 0);
    for (const r of rows) {
      if (!all || (r.minutes ?? 0) < USAGE_MINUTES) continue;
      team.set(r.player_id, (used(r) * (minutes / 5)) / ((r.minutes ?? 0) * all));
    }
  }
  return team.get(playerId) ?? null;
}

/** One line of the efficiency file, with the Division I figures beside it. */
function effView(s: Season, line: Line | null | undefined): EffView | null {
  const league = getEfficiency(s)?.league;
  if (!line || !league || !line.possessions) return null;
  return {
    ppp: line.ppp,
    leaguePpp: league.ppp,
    possessions: line.possessions,
    points: line.points,
    ftm: line.ftm,
    fta: line.fta,
    leagueFtPct: league.fta ? league.ftm / league.fta : null,
    turnovers: line.to,
    leagueToRate: league.possessions ? (100 * league.to) / league.possessions : null,
    ftSource: line.ftSource,
    ftRate: line.ftRate,
    endings: line.endings,
    trips: line.trips,
    plays: line.plays,
    leaguePlays: league.plays,
    assisted: line.assisted,
    shotMakes: line.shotMakes,
  };
}

const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/New_York" }) : "";

/** A player's games, newest first, with his own shooting line in each. */
function gamesForPlayer(s: Season, id: number): GameRow[] {
  const metaOf = new Map<number, Map<number, ReturnType<typeof getTeamGames>[number]>>();
  const rows = getPlayerGames(s, id).flatMap(([game, teamId, fgm, fga, threeM, threeA, expected, ftm, fta, points]) => {
    let games = metaOf.get(teamId);
    if (!games) metaOf.set(teamId, (games = new Map(getTeamGames(s, teamId).map((g) => [g.id, g]))));
    const g = games.get(game);
    if (!g) return [];
    return [{
      iso: g.date ?? "",
      row: {
        id: game,
        date: shortDate(g.date),
        opponent: g.opponent,
        opponentHref: g.opponentId ? `/team/${g.opponentId}#${s}` : null,
        home: g.home,
        result: g.result,
        fgm,
        fga,
        threeM,
        threeA,
        expected,
        ftm: fta == null || fta < 0 ? null : ftm,
        fta: fta == null || fta < 0 ? null : fta,
        points: points == null || points < 0 ? null : points,
        possessions: null,
      } satisfies GameRow,
    }];
  });
  return rows.sort((a, b) => b.iso.localeCompare(a.iso) || b.row.id - a.row.id).map((r) => r.row);
}

/** A team's games for one side of the ball, as the game log shows them. */
function gamesFor(s: Season, id: number, side: "offense" | "defense"): GameRow[] {
  return getTeamGames(s, id).map((g) => {
    const [fgm, fga, threeM, threeA, expected] = side === "defense" ? g.allowed : g.taken;
    const box = (side === "defense" ? g.oppBox : g.box) ?? null;
    return {
      ftm: box ? box[0] : null,
      fta: box ? box[1] : null,
      points: box ? box[2] : null,
      possessions: box ? box[3] : null,
      id: g.id,
      date: shortDate(g.date),
      opponent: g.opponent,
      opponentHref: g.opponentId ? `/team/${g.opponentId}#${s}` : null,
      home: g.home,
      result: g.result,
      fgm,
      fga,
      threeM,
      threeA,
      expected,
    };
  });
}

/** A player's name and each season he has a chart for, newest first. */
export function playerPage(id: number): { name: string; seasons: SeasonData[] } | null {
  const seasons = seasonsFor(id);
  if (seasons.length === 0) return null;

  let name = "";
  const data = seasons.map((s): SeasonData => {
    // A mid-season transfer has a row per team: the totals are added
    // together, and the page shows the team he shot most for.
    const rows = getPlayerTotals(s, id);
    const main = [...rows].sort((a, b) => b.attempts - a.attempts || a.team_id - b.team_id)[0];
    const listed = getPlayer(s, id);
    name ||= main?.player_name ?? listed?.name ?? "";
    const teamId = main?.team_id ?? listed?.teamId ?? -1;
    const team = getTeam(s, teamId);
    const totals = rows.length
      ? pickTotals(
          rows.reduce((sum, r) => {
            for (const k of TOTAL_KEYS) sum[k] += r[k] ?? 0;
            return sum;
          }, pickTotals({} as Totals)),
        )
      : null;

    return {
      season: s,
      label: seasonLabel(s),
      live: s === LIVE_SEASON,
      zones: slim(getPlayerZones(s, id)),
      totals,
      league: leagueTotals(s),
      sub: team ? { label: team.school, href: `/team/${team.id}#${s}` } : null,
      accent: accentFor(team),
      sliders: playerSliders(s, id),
      tendencies: playerTendencies(s, id),
      quality: playerQuality(s, id),
      eff: effView(s, getEfficiency(s)?.players[id]),
      usage: usageOf(s, team?.id, id),
      box: getPlayerBox(s, id).map((row) => without(row, "player_id", "team_id")),
      games: gamesForPlayer(s, id),
      // A player's shots already carry their game; no second file.
      gamesUrl: null,
      // One file per team holds all its players' shots, keyed by id.
      shotsUrl: `/data/${s}/shots/players-${teamId}.json`,
      shotsKey: String(id),
    };
  });

  return { name: name || "Shot chart", seasons: data };
}

/**
 * A team's wins and losses in a season, overall and against its own
 * conference, counted from its finished games. A conference game is any
 * game against a team in the same conference that season, so a league
 * tournament game counts too. Null before the team has a result.
 */
let live: Map<number, { conf_wins?: number; conf_losses?: number }> | null = null;
const liveRows = () => (live ??= new Map(currentFormula().rows.map((r) => [r.team_id, r])));

function recordOf(s: Season, id: number, conference: string | null): SeasonData["record"] {
  let wins = 0;
  let losses = 0;
  let confWins = 0;
  let confLosses = 0;
  for (const g of getTeamGames(s, id)) {
    const won = g.result?.startsWith("W");
    if (!won && !g.result?.startsWith("L")) continue;
    const opp = g.opponentId === null ? undefined : getTeam(s, g.opponentId);
    const league = !!conference && !!opp && conferenceOf(opp.id, s, opp.conference) === conference;
    if (won) {
      wins++;
      if (league) confWins++;
    } else {
      losses++;
      if (league) confLosses++;
    }
  }
  if (!(wins + losses)) return null;
  // This season the conference record is the league's own count, the one
  // the conference standings page shows: an early-season meeting of two
  // league members that doesn't count in the standings isn't in it.
  const row = s === LIVE_SEASON ? liveRows().get(id) : undefined;
  if (row && typeof row.conf_wins === "number" && typeof row.conf_losses === "number") {
    return { wins, losses, confWins: row.conf_wins, confLosses: row.conf_losses };
  }
  return { wins, losses, confWins, confLosses };
}

/**
 * A team's name and each season it has a chart for on one side of the
 * ball, newest first. A team with no zone rows at all (new to Division I,
 * nothing tracked yet) still gets its newest season, which renders the
 * empty state.
 */
export function teamPage(
  id: number,
  side: "offense" | "defense",
): { name: string; seasons: SeasonData[] } | null {
  const known = SEASONS.filter((s) => getTeam(s, id));
  if (known.length === 0) return null;
  const charted = known.filter((s) => getTeamZones(s, id)[side].length > 0);
  const seasons = charted.length ? charted : known.slice(0, 1);

  const data = seasons.map((s): SeasonData => {
    const team = getTeam(s, id)!;
    const conference = conferenceOf(team.id, s, team.conference);
    const totals = getTeamTotals(s, id, side);
    return {
      season: s,
      label: seasonLabel(s),
      live: s === LIVE_SEASON,
      zones: slim(getTeamZones(s, id)[side]),
      totals: totals && pickTotals(totals),
      league: leagueTotals(s),
      sub: conference ? { label: conference, href: `/rankings/conferences#${slug(conference)}` } : null,
      record: recordOf(s, id, conference),
      accent: accentFor(team),
      sliders: teamSliders(s, id, side),
      tendencies: teamTendencies(s, id, side),
      quality: teamQuality(s, id, side),
      eff: effView(s, getEfficiency(s)?.teams[id]?.[side]),
      usage: null,
      box: [],
      games: gamesFor(s, id, side),
      gamesUrl: `/data/${s}/games/team-${id}.json`,
      shotsUrl: `/data/${s}/shots/team-${side === "defense" ? "def-" : ""}${id}.json`,
    };
  });

  return { name: getTeam(known[0], id)!.school, seasons: data };
}

const POSITION: Record<string, string> = { Guard: "G", Forward: "F", Center: "C" };

/**
 * A team's roster for each season. A season with roster rows (2026-27,
 * from the CBBD rosters scripts/project-2027.ts saves) lists everyone on
 * it; a season without (2025-26) lists everyone who took a shot for the
 * team. Each name links to the player's page, opened on his most recent
 * season with shots: this one if he has any, otherwise the one before,
 * wherever he played it. Players without a page aren't linked.
 */
export function rostersFor(teamId: number): RosterSeason[] {
  const pages = playerIds();
  const link = (id: number, season: number) => (pages.has(id) ? `/player/${id}#${season}` : null);

  return SEASONS.map((season): RosterSeason => {
    const label = seasonLabel(season);
    const listed = getRoster(season, teamId);
    const shooters = getTeamShooters(season, teamId);

    const stats = new Map<number, RosterStats>();
    for (const row of getTeamBox(season, teamId)) {
      const clean = Object.fromEntries(
        Object.entries(without(row, "player_id", "team_id")).map(([k, v]) => [k, v ?? 0]),
      ) as RosterStats;
      if (clean.games) stats.set(row.player_id, clean);
    }
    // Most minutes first; anyone without a box line keeps the order below.
    const byMinutes = (a: { id: number }, b: { id: number }) =>
      (stats.get(b.id)?.minutes ?? -1) - (stats.get(a.id)?.minutes ?? -1);

    if (!listed.length) {
      const players = [...shooters]
        .sort((a, b) => b.attempts - a.attempts)
        .map((p) => ({
          id: p.player_id,
          name: p.player_name,
          jersey: null,
          position: null,
          href: link(p.player_id, season),
          note: `${p.attempts} FGA · ${p.attempts ? ((100 * p.makes) / p.attempts).toFixed(1) : "0.0"}%`,
          stats: stats.get(p.player_id) ?? null,
          usage: usageOf(season, teamId, p.player_id),
        }))
        .sort(byMinutes);
      return { season, label, players };
    }

    // Last season's shots, for anyone on this roster: returning players
    // and transfers have a chart there; freshmen don't.
    const before = SEASONS.find((s) => s === season - 1) as Season | undefined;
    const now = new Map(shooters.map((p) => [p.player_id, p]));

    const players = listed
      .map((p): RosterPlayer & { rank: number[] } => {
        const cur = now.get(p.player_id);
        // A mid-season transfer has a row per team; keep the bigger one.
        const old = before
          ? [...getPlayerTotals(before, p.player_id)].sort((a, b) => b.attempts - a.attempts)[0]
          : undefined;
        let href: string | null = null;
        let note = "No D1 shots yet";
        if (cur) {
          href = link(p.player_id, season);
          note = `${cur.attempts} FGA`;
        } else if (old) {
          href = link(p.player_id, season - 1);
          note =
            old.team_id === teamId
              ? `${old.attempts} FGA last season`
              : `Transfer from ${getTeam(before!, old.team_id)?.school ?? "another D1 team"}`;
        }
        return {
          id: p.player_id,
          name: p.name,
          jersey: p.jersey,
          position: p.position ? (POSITION[p.position] ?? p.position) : null,
          href,
          note,
          stats: stats.get(p.player_id) ?? null,
          usage: usageOf(season, teamId, p.player_id),
          rank: [cur?.attempts ?? -1, old?.attempts ?? -1],
        };
      })
      // This season's shooters, then last season's, then newcomers.
      .sort((a, b) => b.rank[0] - a.rank[0] || b.rank[1] - a.rank[1] || a.name.localeCompare(b.name))
      .map((p): RosterPlayer => without(p, "rank"))
      .sort(byMinutes);
    return { season, label, players };
  });
}

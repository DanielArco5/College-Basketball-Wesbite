/**
 * Pulls everything the site needs out of Supabase and writes it to
 * local JSON. Run once a night, before `next build`.
 *
 *   npx tsx scripts/export-data.ts
 *
 * WHY THIS EXISTS: a static build of ~5,000 pages must not make ~5,000
 * database queries. This makes a few dozen bulk reads instead, and
 * the build then reads local files and never touches the network. It
 * also means the site can be rebuilt when Supabase is paused, asleep,
 * or out of credits, as long as the JSON from the last run is there.
 *
 * One season per run, picked with EXPORT_SEASON (default 2026). Each
 * season is written to its own folder and only that folder is cleared.
 *
 * Output, read at build time through lib/static-data.ts:
 *   data/<season>/meta.json              counts, generated-at
 *   data/<season>/teams.json             every D1 team
 *   data/<season>/players.json           picker list, 20+ attempts
 *   data/<season>/totals.json            season shot totals: D1, teams, players
 *   data/<season>/box.json               box-score seasons, D1 players
 *   data/<season>/rosters.json           listed rosters (seasons that have them)
 *   data/<season>/zones/player-<id>.json zone stats per player
 *   data/<season>/zones/team-<id>.json   offensive + defensive zone stats
 *   data/<season>/games.json             each team's games: date, opponent, result,
 *                                        and both sides' shooting lines
 *   data/<season>/quality.json           shot-quality ratings, teams and players,
 *                                        and the fitted model (lib/shot-quality.ts)
 *
 * Live season only:
 *   data/<season>/ratings.json           the blended Top 25: newest row of
 *                                        formula_snapshots, plus hand picks
 *   data/<season>/wire.json              Live Wire, in display order
 *   data/<season>/ap.json                this week's AP poll, from ESPN
 *
 * Served to the browser as-is, fetched on demand:
 *   public/data/<season>/picker.json           names for the search box
 *   public/data/<season>/wire.json             the ticker (live season only)
 *   public/data/<season>/shots/players-<teamId>.json a team's players' shots,
 *                                                    keyed by player id; each is
 *                                                    [x, y, made, value x 100]
 *   public/data/<season>/games/team-<id>.json        every game's shots, both sides,
 *                                                    keyed by game id
 *   public/data/<season>/shots/team-<id>.json        shots taken
 *   public/data/<season>/shots/team-def-<id>.json    shots allowed
 */

// Rows come back from PostgREST untyped, and each is only regrouped and
// written out again.
/* eslint-disable @typescript-eslint/no-explicit-any */

import { mkdirSync, writeFileSync, rmSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { getScoreboardWire } from "../lib/scoreboard";
import { makeChance } from "../lib/shot-quality";
import { buildQuality } from "../lib/shot-quality-build";
import { LIVE_SEASON, type ApPoll, type WireEntry } from "../lib/static-data";
import { INJURY_DAYS, MAX_INJURIES, MAX_OTHER, orderWire } from "../lib/wire";
import { fetchSeasonShots } from "./shots";

const SEASON = Number(process.env.EXPORT_SEASON ?? 2026);

const URL = process.env.SUPABASE_URL;
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!URL || !KEY) {
  console.error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY.");
  process.exit(1);
}

const db = createClient(URL, KEY, { auth: { persistSession: false } });

// Each season gets its own folder, so exporting one season leaves the
// others in place.
const OUT = `data/${SEASON}`;
const PUB = `public/data/${SEASON}`;

/**
 * PostgREST caps a response at 1,000 rows by default. Anything that can
 * exceed that has to be paged, or you silently export a truncated site.
 * This is the single most likely way for this script to be quietly
 * wrong, so every bulk read goes through here. Every caller sorts by
 * something unique, or rows can shuffle across a page boundary and be
 * dropped or doubled.
 */
async function fetchAll<T>(
  table: string,
  columns: string,
  apply: (q: any) => any = (q) => q,
  pageSize = 1000
): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const data = await retry<T[]>(table, () =>
      apply(db.from(table).select(columns).range(from, from + pageSize - 1))
    );
    if (!data || data.length === 0) break;
    rows.push(...(data as T[]));
    if (data.length < pageSize) break;
  }
  return rows;
}

/**
 * One request, tried again if it fails. This runs unattended right after
 * the shot-chart views are refreshed, when the database can be slow or
 * drop a connection for a minute or two; one bad request out of several
 * hundred shouldn't cost the whole export.
 */
const WAITS_S = [5, 20, 60, 120];

async function retry<T>(
  what: string,
  request: () => PromiseLike<{ data: T | null; error: { message: string } | null }>
): Promise<T | null> {
  for (let attempt = 0; ; attempt++) {
    let message: string;
    try {
      const { data, error } = await request();
      if (!error) return data;
      message = error.message;
    } catch (e) {
      message = e instanceof Error ? e.message : String(e);
    }
    if (attempt >= WAITS_S.length) throw new Error(`${what}: ${message}`);
    console.log(`  ${what}: ${message}; trying again in ${WAITS_S[attempt]}s`);
    await new Promise((r) => setTimeout(r, WAITS_S[attempt] * 1000));
  }
}

function write(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value));
}

const TOTALS = "attempts, makes, three_attempts, three_makes, untracked_attempts, jumper_attempts, jumper_makes";

async function main() {
  const started = Date.now();

  // Clear and recreate, so a team or player that disappears upstream
  // doesn't leave a stale page behind in the next build.
  rmSync(OUT, { recursive: true, force: true });
  rmSync(PUB, { recursive: true, force: true });
  mkdirSync(`${OUT}/zones`, { recursive: true });
  mkdirSync(`${PUB}/shots`, { recursive: true });

  // ── Teams ────────────────────────────────────────────────────────
  const teamRows = await fetchAll<any>(
    "teams",
    "id, source_id, school, mascot, conference, primary_color, alt_color, color_override, logo_url",
    (q) => q.eq("is_d1", true).order("school").order("id")
  );
  // source_id (ESPN's id) is only needed below, to match the AP poll.
  const teams = teamRows.map((row) => {
    const t = { ...row };
    delete t.source_id;
    return t;
  });
  write(`${OUT}/teams.json`, teams);
  const teamName = new Map<number, string>(teams.map((t) => [t.id, t.school]));
  console.log(`teams: ${teams.length}`);

  // ── Season totals ────────────────────────────────────────────────
  // Every field goal, located or not: the header line and the shot-mix
  // panel. Players on non-D1 opponents have rows too, but no page.
  const playerTotals = (
    await fetchAll<any>(
      "player_season_totals",
      `player_id, player_name, team_id, ${TOTALS}`,
      (q) => q.eq("season", SEASON).order("player_id").order("team_id")
    )
  ).filter((p) => teamName.has(p.team_id));
  const teamTotals = await fetchAll<any>("team_season_totals", `team_id, ${TOTALS}`, (q) =>
    q.eq("season", SEASON).order("team_id")
  );
  const defenseTotals = await fetchAll<any>("team_defense_season_totals", `team_id, ${TOTALS}`, (q) =>
    q.eq("season", SEASON).order("team_id")
  );
  const { data: league, error: leagueErr } = await db
    .from("d1_season_totals")
    .select("attempts, makes, three_attempts, three_makes")
    .eq("season", SEASON)
    .maybeSingle();
  if (leagueErr) throw new Error(`d1_season_totals: ${leagueErr.message}`);
  write(`${OUT}/totals.json`, {
    league,
    players: playerTotals,
    teams: teamTotals.filter((t) => teamName.has(t.team_id)),
    defense: defenseTotals.filter((t) => teamName.has(t.team_id)),
  });
  console.log(`totals: ${playerTotals.length} players, ${teamTotals.length} teams`);

  // ── Players for the picker ───────────────────────────────────────
  // Name order, as the search box lists them. A mid-season transfer has
  // a row per team and is listed under each.
  const players = playerTotals
    .filter((p) => p.attempts >= 20)
    .sort((a, b) => a.player_name.localeCompare(b.player_name) || a.player_id - b.player_id);
  write(
    `${OUT}/players.json`,
    players.map((p) => ({
      id: p.player_id,
      name: p.player_name,
      team: teamName.get(p.team_id) ?? "",
      teamId: p.team_id,
      att: p.attempts,
    }))
  );
  // The same list for the browser's search box, as compact rows.
  write(`${PUB}/picker.json`, {
    players: players.map((p) => [p.player_id, p.player_name, teamName.get(p.team_id) ?? ""]),
    teams: teams.map((t) => [t.id, t.school, t.conference ?? ""]),
  });
  console.log(`players: ${players.length}`);

  // ── Box-score seasons and rosters ────────────────────────────────
  const box = (
    await fetchAll<any>(
      "player_box_seasons",
      "player_id, team_id, games, starts, minutes, points, oreb, dreb, rebounds, assists, steals, blocks, turnovers, fouls, fgm, fga, two_m, two_a, three_m, three_a, ftm, fta",
      (q) => q.eq("season", SEASON).order("player_id").order("team_id")
    )
  ).filter((r) => teamName.has(r.team_id));
  write(`${OUT}/box.json`, box);

  const listed = await fetchAll<any>(
    "player_seasons",
    "player_id, team_id, jersey, position, players(name)",
    (q) => q.eq("season", SEASON).order("player_id")
  );
  write(
    `${OUT}/rosters.json`,
    listed
      .filter((r) => teamName.has(r.team_id))
      .map(({ players: p, ...r }) => ({ ...r, name: p?.name ?? "Unknown" }))
  );
  console.log(`box seasons: ${box.length}, roster rows: ${listed.length}`);

  // ── Live season only: rankings, wire, AP poll ────────────────────
  if (SEASON === LIVE_SEASON) {
    await exportRanking();
    await exportWire();
    await exportAp(teamRows);
  }

  // ── Zone stats, bulk then grouped ────────────────────────────────
  // One query for every player's zones, then split in memory. Doing it
  // per player would be ~4,850 round trips, which is the behaviour this
  // whole exercise exists to eliminate.
  const playerZones = await fetchAll<any>(
    "player_zone_stats",
    "*",
    (q) => q.eq("season", SEASON).order("player_id").order("zone")
  );
  const byPlayer = new Map<number, any[]>();
  for (const z of playerZones) {
    const list = byPlayer.get(z.player_id) ?? [];
    list.push(z);
    byPlayer.set(z.player_id, list);
  }
  for (const [id, zones] of byPlayer) {
    write(`${OUT}/zones/player-${id}.json`, zones);
  }
  console.log(`player zones: ${playerZones.length} rows, ${byPlayer.size} players`);

  const teamZones = await fetchAll<any>("team_zone_stats", "*", (q) =>
    q.eq("season", SEASON).order("team_id").order("zone")
  );
  const teamDef = await fetchAll<any>("team_defense_zone_stats", "*", (q) =>
    q.eq("season", SEASON).order("team_id").order("zone")
  );
  const defByTeam = new Map<number, any[]>();
  for (const z of teamDef) {
    const list = defByTeam.get(z.team_id) ?? [];
    list.push(z);
    defByTeam.set(z.team_id, list);
  }
  const offByTeam = new Map<number, any[]>();
  for (const z of teamZones) {
    const list = offByTeam.get(z.team_id) ?? [];
    list.push(z);
    offByTeam.set(z.team_id, list);
  }
  for (const t of teams) {
    write(`${OUT}/zones/team-${t.id}.json`, {
      offense: offByTeam.get(t.id) ?? [],
      defense: defByTeam.get(t.id) ?? [],
    });
  }
  console.log(`team zones: ${teamZones.length} off, ${teamDef.length} def`);

  // ── Shots: quality ratings and locations ─────────────────────────
  // The big one: every field goal of the season, read once. All of them
  // feed the shot-quality model (a shot with no recorded location still
  // has a type and a result); the located ones are also written out for
  // the "Every shot" view.
  const shotRows = await fetchSeasonShots(db, SEASON);

  // The team each player shot most for: where his shots are filed below,
  // and the team beside his name in the ratings. The same rule the page
  // uses to pick his team (app/charts/build.ts).
  const mainTeam = new Map<number, { team_id: number; attempts: number; name: string }>();
  for (const p of playerTotals) {
    const best = mainTeam.get(p.player_id);
    if (!best || p.attempts > best.attempts || (p.attempts === best.attempts && p.team_id < best.team_id)) {
      mainTeam.set(p.player_id, { team_id: p.team_id, attempts: p.attempts, name: p.player_name });
    }
  }

  // Fit the model, value every shot, rate every team and player.
  const { file: quality, model } = buildQuality(shotRows, {
    season: SEASON,
    d1: new Set(teamName.keys()),
    players: mainTeam,
  });
  write(`${OUT}/quality.json`, quality);
  console.log(
    `quality: model on ${quality.shots} shots, ${quality.rated} rated; ${quality.teams.length} teams, ` +
      `${quality.players.filter((p) => p.rank).length} players ranked (min ${quality.minAttempts} shots); ` +
      `tested within ${quality.checks.calibrationGap} points`
  );

  // Located shots as flat rows: [x, y, made, value]. Rounding to one
  // decimal is well inside the accuracy of courtside-recorded
  // coordinates, and it roughly thirds the file size against an array of
  // objects. The value is the shot's expected points x 100.
  //
  // Only players above the picker threshold get a file — nobody can
  // navigate to the others. Teams get two: shots taken, shots allowed.
  const wanted = new Set(players.map((p) => p.player_id));
  const shotsByPlayer = new Map<number, number[][]>();
  const shotsByTeam = new Map<number, number[][]>();
  const shotsAgainst = new Map<number, number[][]>();
  const add = (into: Map<number, number[][]>, id: number, row: number[]) => {
    const list = into.get(id);
    if (list) list.push(row);
    else into.set(id, [row]);
  };
  // And game by game: one team's side of one game. Every field goal
  // counts toward the line; only located ones can be drawn.
  type GameSide = { fgm: number; fga: number; tm: number; ta: number; xp: number; shots: number[][] };
  const sides = new Map<string, GameSide>();
  const gamesOf = new Map<number, Map<number, number>>(); // team -> game -> opponent
  const sideOf = (game: number, team: number) => {
    const key = `${game}|${team}`;
    let g = sides.get(key);
    if (!g) sides.set(key, (g = { fgm: 0, fga: 0, tm: 0, ta: 0, xp: 0, shots: [] }));
    return g;
  };
  let total = 0;
  for (const s of shotRows) {
    const value = s.score_value === 3 ? 3 : 2;
    const chance = makeChance(model, {
      type: s.play_type,
      value,
      made: s.made,
      x: s.x,
      y: s.y,
      secondsLeft: s.seconds_remaining,
    });
    const side = sideOf(s.game_id, s.team_id);
    side.fga++;
    side.xp += chance * value;
    if (s.made) side.fgm++;
    if (value === 3) {
      side.ta++;
      if (s.made) side.tm++;
    }
    for (const [me, them] of [[s.team_id, s.opponent_id], [s.opponent_id, s.team_id]]) {
      if (!teamName.has(me)) continue;
      let mine = gamesOf.get(me);
      if (!mine) gamesOf.set(me, (mine = new Map()));
      mine.set(s.game_id, them);
    }
    if (s.zone === null || s.x === null || s.y === null) continue;
    const row = [
      Math.round(s.x * 10) / 10,
      Math.round(s.y * 10) / 10,
      s.made ? 1 : 0,
      Math.round(100 * chance * value),
    ];
    if (s.player_id && wanted.has(s.player_id)) add(shotsByPlayer, s.player_id, row);
    if (teamName.has(s.team_id)) add(shotsByTeam, s.team_id, row);
    if (teamName.has(s.opponent_id)) add(shotsAgainst, s.opponent_id, row);
    side.shots.push(row);
    total++;
  }

  // ── Game by game ─────────────────────────────────────────────────
  // For each team: a list of its games for the page (data/, read at
  // build time) and one file of every game's shots, both sides, fetched
  // when someone opens a game.
  const gameRows = await fetchAll<any>(
    "games",
    "id, start_date, home_team_id, away_team_id, home_points, away_points, status",
    (q) => q.eq("season", SEASON).order("id")
  );
  const gameOf = new Map<number, any>(gameRows.map((g) => [g.id, g]));
  // Opponents outside Division I need a name too.
  const everyTeam = await fetchAll<any>("teams", "id, school", (q) => q.order("id"));
  const anyName = new Map<number, string>(everyTeam.map((t) => [t.id, t.school]));
  const lineOf = (g: GameSide | undefined) =>
    g ? [g.fgm, g.fga, g.tm, g.ta, Math.round(g.xp * 10) / 10] : [0, 0, 0, 0, 0];
  const gameLists: Record<number, unknown[]> = {};
  mkdirSync(`${PUB}/games`, { recursive: true });
  let gameCount = 0;
  for (const [team, mine] of gamesOf) {
    const list = [...mine]
      .map(([game, opponent]) => {
        const meta = gameOf.get(game);
        const home = meta ? meta.home_team_id === team : null;
        const final = meta?.status === "final" && meta.home_points != null && meta.away_points != null;
        const us = final ? (home ? meta.home_points : meta.away_points) : null;
        const them = final ? (home ? meta.away_points : meta.home_points) : null;
        return {
          id: game,
          date: (meta?.start_date as string | undefined) ?? null,
          opponent: anyName.get(opponent) ?? "Unknown",
          // Only a Division I opponent has a page to link to.
          opponentId: teamName.has(opponent) ? opponent : null,
          home,
          result: final ? `${us > them ? "W" : "L"} ${us}-${them}` : null,
          // Made, attempted, threes made, threes attempted, expected points.
          taken: lineOf(sides.get(`${game}|${team}`)),
          allowed: lineOf(sides.get(`${game}|${opponent}`)),
        };
      })
      .sort((a, b) => (b.date ?? "").localeCompare(a.date ?? "") || b.id - a.id);
    gameLists[team] = list;
    const shots: Record<number, { taken: number[][]; allowed: number[][] }> = {};
    for (const [game, opponent] of mine) {
      shots[game] = {
        taken: sides.get(`${game}|${team}`)?.shots ?? [],
        allowed: sides.get(`${game}|${opponent}`)?.shots ?? [],
      };
    }
    write(`${PUB}/games/team-${team}.json`, shots);
    gameCount += list.length;
  }
  write(`${OUT}/games.json`, gameLists);
  console.log(`games: ${gameCount} team-games for ${gamesOf.size} teams`);

  // Players' shots go in one file per team rather than one per player:
  // thousands of small files would push the site past the host's file
  // limit. A player who changed teams mid-season is filed, with all his
  // shots, under the team he shot most for.
  const byMainTeam = new Map<number, Record<number, number[][]>>();
  for (const [id, shots] of shotsByPlayer) {
    const team = mainTeam.get(id)!.team_id;
    const bundle = byMainTeam.get(team) ?? {};
    bundle[id] = shots;
    byMainTeam.set(team, bundle);
  }
  for (const [team, bundle] of byMainTeam) {
    write(`${PUB}/shots/players-${team}.json`, bundle);
  }
  // Teams take thousands of shots a season; the chart can't usefully
  // draw more than a few thousand dots, so cap it rather than ship a
  // megabyte nobody can read.
  for (const [id, shots] of shotsByTeam) {
    write(`${PUB}/shots/team-${id}.json`, shots.slice(0, 4000));
  }
  for (const [id, shots] of shotsAgainst) {
    write(`${PUB}/shots/team-def-${id}.json`, shots.slice(0, 4000));
  }
  console.log(
    `shots: ${total} rows → ${shotsByPlayer.size} players in ${byMainTeam.size} files, ${shotsByTeam.size} + ${shotsAgainst.size} team files`
  );

  // ── Meta ─────────────────────────────────────────────────────────
  const { data: counts } = await db
    .from("site_counts")
    .select("*")
    .eq("season", SEASON)
    .maybeSingle();

  write(`${OUT}/meta.json`, {
    season: SEASON,
    generatedAt: new Date().toISOString(),
    counts: counts ?? null,
    teams: teams.length,
    players: players.length,
  });

  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`\ndone in ${secs}s — now run \`next build\`, which reads these files and never calls Supabase.`);
}

/**
 * The published rankings: the blended Top 25 that `npm run rank` writes
 * to formula_snapshots (one row per day; the newest wins), and the active
 * hand picks from top25_overrides. Not team_ratings: that view is the
 * raw shot-quality rating, which the site doesn't publish.
 *
 * Nothing is written when no snapshot exists, and the site falls back to
 * the copy bundled in lib/formula-2027.json.
 */
async function exportRanking() {
  const { data: snap, error } = await db
    .from("formula_snapshots")
    .select("day, data")
    .eq("season", SEASON)
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error(`formula_snapshots: ${error.message}`);
  if (!snap) {
    console.log("ratings: no snapshot for this season, nothing written");
    return;
  }
  // A missing overrides table just means no hand picks.
  const { data: overrides } = await db
    .from("top25_overrides")
    .select("school, rank, note, created_at")
    .eq("is_active", true);
  write(`${OUT}/ratings.json`, { formula: snap.data, overrides: overrides ?? [] });
  console.log(
    `ratings: snapshot of ${snap.day}, ${snap.data?.rows?.length ?? 0} teams, ${(overrides ?? []).length} hand picks`
  );
}

/** Live Wire in display order: scores, the week's injuries, the rest. */
async function exportWire() {
  const since = new Date(Date.now() - INJURY_DAYS * 86_400_000).toISOString();
  const columns = "id, kind, headline, url, published_at, source";
  const [games, injuries, latest] = await Promise.all([
    getScoreboardWire(),
    db
      .from("live_wire_entries")
      .select(columns)
      .eq("is_live", true)
      .eq("kind", "injury")
      .gte("published_at", since)
      .order("published_at", { ascending: false })
      .limit(20),
    db
      .from("live_wire_entries")
      .select(columns)
      .eq("is_live", true)
      .order("published_at", { ascending: false })
      .limit(MAX_INJURIES + MAX_OTHER),
  ]);
  if (latest.error) throw new Error(`live_wire_entries: ${latest.error.message}`);
  const wire = orderWire(
    games,
    (injuries.data ?? []) as WireEntry[],
    (latest.data ?? []) as WireEntry[]
  );
  write(`${OUT}/wire.json`, wire);
  // The ticker on every page fetches this copy; the build reads the other
  // for the home page's Live Wire tab.
  write(`${PUB}/wire.json`, wire);
  console.log(`wire: ${wire.length} items, ${games.length} from the scoreboard`);
}

/**
 * This week's AP poll from ESPN's public rankings feed (no key). ESPN's
 * team ids are our teams.source_id. If ESPN can't be reached nothing is
 * written, and the site shows no live poll rather than a broken one.
 */
async function exportAp(teamRows: { id: number; school: string; source_id: string | number | null }[]) {
  const FEED = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/rankings";
  type Feed = {
    rankings?: {
      type: string;
      occurrence?: { displayValue?: string };
      ranks: { current: number; recordSummary?: string; team: { id: string; location: string } }[];
    }[];
  };
  try {
    const res = await fetch(FEED, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`ESPN answered ${res.status}`);
    const ap = ((await res.json()) as Feed).rankings?.find((r) => r.type === "ap");
    if (!ap) throw new Error("no AP poll in the feed");

    const byEspn = new Map(teamRows.map((t) => [String(t.source_id), t]));
    const poll: ApPoll = {
      season: SEASON,
      label: ap.occurrence?.displayValue ?? "Latest",
      rows: ap.ranks.map((r) => {
        const t = byEspn.get(r.team.id);
        return {
          rank: r.current,
          school: t?.school ?? r.team.location,
          team_id: t?.id ?? null,
          record: r.recordSummary ?? null,
        };
      }),
    };
    write(`${OUT}/ap.json`, poll);
    console.log(`ap: ${poll.label}, ${poll.rows.length} teams`);
  } catch (e) {
    console.log(`ap: skipped (${e instanceof Error ? e.message : e})`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

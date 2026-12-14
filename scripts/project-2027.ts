/**
 * Our own 2026-27 preseason ranking. No outside rankings go into it.
 *
 *   npx tsx --env-file=.env.local scripts/project-2027.ts           # cached payloads
 *   npx tsx --env-file=.env.local scripts/project-2027.ts --refresh # re-fetch (3 calls)
 *
 * What it weighs, and how heavily (see WEIGHTS): a power rating (net
 * efficiency and competition), then style tilts for offensive
 * efficiency, offensive rebounding, turnover margin, three-point
 * shooting and defense. Roster continuity isn't scored. On top of that, an
 * identity bonus lifts teams that are elite at one thing: scoring, or
 * winning the margins on the glass and in turnovers.
 *
 * Steps:
 *   1. 2025-26 team stats for every D1 team, from CollegeBasketballData's
 *      season box-score totals (spot-checked against official ACC and Big
 *      East figures: turnover margin and 3PT totals match).
 *   2. Every stat adjusted for competition: a team's number is corrected
 *      by how its opponents allowed (or produced) that stat on average,
 *      iterated until it settles. Opponents come from the games table.
 *   3. Projected onto 2026-27 rosters through the players: each returning
 *      player and transfer brings his own offensive rating, rebounding,
 *      turnovers and shooting, weighted by minutes and corrected for the
 *      schedule his old team played. Minutes nobody on the roster played
 *      last season (freshmen, internationals, non-D1) are filled at half
 *      the program's edge. Defense and forced turnovers, which box scores
 *      can't pin on individuals, carry over by roster continuity.
 *   4. Competition counts twice: once inside every stat (step 2), and
 *      again as its own component, the strength of the team's conference.
 *   5. Each component becomes a z-score across D1, weighted, summed.
 *   6. Once 2026-27 games are played, NCAA.com's official totals
 *      (scripts/ncaa-stats.ts) fill the stat columns. Display only.
 *   7. Blended with KenPom, Torvik and ESPN's preseason ranks. Steps 1-7
 *      are the preseason projection: the ranking itself until enough
 *      games exist, and afterwards just inputs to step 8.
 *   8. The rating model (lib/team-model.ts). Each team's factors (the
 *      preseason pieces, experience, size, continuity, and this season's
 *      scoring margin, turnovers, rebounding, free throws and shot
 *      quality, each adjusted for schedule) get weights fitted to predict
 *      every game from what was known before it tipped. No hand weights.
 *   9. Records from ESPN's final scores, for the page only.
 *   Each row also carries yesterday's rank, a rank trend, and its last
 *   and next game, for the page.
 *
 * Payloads are cached in scripts/.cache (gitignored). Writes
 * player_seasons rows for 2027, lib/formula-2027.json, lib/conferences-2027.json
 * (the 2026-27 alignment), and today's row in
 * formula_snapshots, which the site reads (the JSON is its fallback).
 * --no-publish skips the snapshot and the roster rows, for trying out a
 * change locally without touching the database. --quality rebuilds the
 * shot-quality ratings from the season's shots instead of reading the
 * export's copy (data/2027/quality.json).
 * The method text in app/rankings/Formula.tsx describes this file; keep
 * the two in step.
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { EXTERNAL_DEPTH, EXTERNAL_SOURCES } from "../lib/external-ranks";
import { buildQuality, type QualityFile } from "../lib/shot-quality-build";
import { rateTeams, type Matchup } from "../lib/shot-quality";
import { chooseK, fitOnce, ridge, standardize, type ModelGame } from "../lib/team-model";
import { fetchSeasonShots } from "./shots";

const SEASON_FROM = 2026;
const SEASON_TO = 2027;
const CACHE = "scripts/.cache";

/**
 * Share of the base score. Must sum to 1. Two layers: a power rating
 * built the way the major rankings build theirs (net efficiency and the
 * competition it came against, plus last season's winning, 67%), then
 * style tilts toward defense, efficient offense and offensive rebounding
 * (33%). The identity bonus below is added on top.
 *
 * Roster experience (minutes back, plus part credit for transfers) was a
 * 3% component until 2026-11-16; it was dropped and its share went to
 * net efficiency. It's still computed and saved on each row, unscored.
 */
const WEIGHTS = {
  net: 0.35,
  competition: 0.25,
  winning: 0.07,
  defense: 0.1,
  offense: 0.09,
  recruits: 0.07,
  oreb: 0.05,
  turnovers: 0.01,
  three: 0.01,
} as const;

/**
 * Value of one incoming 2026 recruit by national ranking (CBBD
 * /recruiting/players). A team's class is the sum, capped at
 * RECRUIT_CAP, so a loaded class helps without a lottery pick outweighing
 * a whole returning roster.
 */
function recruitValue(ranking: number | null, stars: number | null) {
  if (ranking && ranking <= 5) return 1;
  if (ranking && ranking <= 10) return 0.8;
  if (ranking && ranking <= 25) return 0.55;
  if (ranking && ranking <= 50) return 0.35;
  if (ranking && ranking <= 100) return 0.2;
  return (stars ?? 0) >= 4 ? 0.1 : 0.03;
}
const RECRUIT_CAP = 2.5;

/**
 * Identity bonus: a team far above the field at one thing gets lifted
 * even if its overall numbers are ordinary. Three identities count: an
 * elite offense, an elite defense, and winning the margins (offensive
 * rebounding and turnover margin together). Each z-score point past the threshold adds
 * IDENTITY_BONUS to the score. Only the stronger identity counts.
 */
const IDENTITY_THRESHOLD = 2.5;
const IDENTITY_BONUS = 0.3;

// ── Tuning. Each one is described in the page's methodology. ─────────

/** Minutes of league-average play blended into each player's rates. */
const SHRINK_MINUTES = 300;
/** Three-point attempts of league-average shooting blended into a roster. */
const SHRINK_THREES = 200;
/** Share of a program's edge credited to minutes no known player fills. */
const PROGRAM_CARRYOVER = 0.8;
/**
 * Team-level stats (defense, forced turnovers) keep this much of last
 * season's edge with nobody back. Defense is the most coach-driven part
 * of the game, so the system carries a lot of it...
 */
const CONTINUITY_BASE = 0.65;
/** ...plus this much more in proportion to returning minutes. */
const CONTINUITY_RETURN = 0.3;
/**
 * Share of the net-efficiency component taken from last season's
 * adjusted net, the team as it actually played, rather than the roster
 * projection. Programs that were good tend to stay good in ways a box
 * score can't see: coaching, recruiting, development.
 */
const PRIOR_WEIGHT = 0.5;
/** Credit, relative to a returner, for minutes a transfer played elsewhere in D1. */
const TRANSFER_CREDIT = 0.5;
/**
 * Share of the final score taken from KenPom, Torvik and ESPN's preseason
 * ranks (lib/external-ranks.ts). Their ranks are put on our scale by
 * position: the team they rank k-th gets the score our k-th best team
 * has. Fades out team by team as real 2026-27 numbers come in: a team
 * whose real numbers count for half has half the outside weight left.
 */
const EXTERNAL_WEIGHT = 0.6;
/** Rounds of opponent adjustment. Converges well before this. */
const ADJUST_ROUNDS = 12;
const RANKED = 25;
const HONORABLE = 10;
/** NCAA.com's 2026-27 totals, written by scripts/ncaa-stats.ts. */
const IN_SEASON_FILE = process.env.IN_SEASON_FILE ?? `${CACHE}/ncaa-team-${SEASON_TO}.json`;
/** ESPN's 2026-27 final scores, written by scripts/game-results.ts. */
const RESULTS_FILE = process.env.RESULTS_FILE ?? `${CACHE}/results-${SEASON_TO}.json`;

/** Spread of D1 team ratings, in points per 100 possessions (preseason scale only). */
const EM_SD = 12;
/** Games needed before the model's weights can be fitted at all. */
const MIN_MODEL_GAMES = 150;
/**
 * One blowout shouldn't outweigh three ordinary games. Margins are capped
 * at this percentile of the season's own margins, so the cap follows the
 * data instead of being a number we picked.
 */
const MARGIN_PERCENTILE = 0.975;
/**
 * The method this model replaced (preseason rating counted as ten games,
 * a fixed home edge), kept only to score it on the same held-out games.
 */
const PRIOR_GAMES = 10;
const EM_HOME_EDGE = 3.5;
/**
 * How much the record counts, at most: the share of the final rating
 * taken from wins above expectation once a team has played many games.
 * This and RESULTS_GAMES are the two settings here that are a judgment
 * and not a fit. A model built only to predict the next game has no
 * reason to care who actually won; a ranking does.
 *
 * Raised from 0.35 (Dec 5, 2026): at that level a 4-4 team could sit in
 * the top 50 on its preseason picture and conference alone. The model
 * itself is untouched, so its held-out error is the same.
 */
const RESULTS_SHARE = 0.5;
/**
 * How fast the record comes to count: it has half its full share after
 * this many games. It used to wait on the preseason picture fading
 * (PRIOR_GRID), which a month in still left the record a small part of
 * the rating.
 */
const RESULTS_GAMES = 4;
/**
 * Quality wins count on a curve: a win's credit q (1 minus the chance a
 * borderline Top 25 team wins that game) becomes q x (1 + QUALITY_CURVE x q).
 * Beating a weak team (q near 0) is worth what it was; beating a very good
 * one (q near 1) is worth up to twice as much, and the bonus grows faster
 * the better the opponent. Losses are not curved. A judgment, like
 * RESULTS_SHARE (owner's call, Dec 14, 2026: competition should count for
 * more and the best wins should separate teams).
 */
const QUALITY_CURVE = 1;
/**
 * Where a game was played, counted a second time on top of the home edge
 * inside the win chance: a road win is worth more than the same win on a
 * neutral floor, a home win less; a home loss costs more, a road loss less.
 */
const SITE_WEIGHT = {
  win: { home: 0.85, neutral: 1, road: 1.2 },
  loss: { home: 1.2, neutral: 1, road: 0.85 },
} as const;
/** The "borderline Top 25 team" results are measured against: the average of these ranks. */
const BUBBLE_RANKS = [21, 30] as const;
/** Candidates for how many games the preseason picture is worth; the best predictor wins. */
const PRIOR_GRID = [1, 2, 3, 4, 6, 8, 12, 16, 24, 36];
/**
 * Roster continuity loses this share of its pull with every game a team
 * plays, on top of the fade every preseason fact gets: who came back says
 * the most about a team on opening night, and a little less each time
 * the group that is actually there has played together. Small by design
 * (the owner asked for 1 to 2 percent a game): after 10 games continuity
 * keeps 86% of its say, after 30 games 64%.
 */
const CONTINUITY_FADE = 0.015;
/** Shot-quality ratings: the export's copy, or this script's own. */
const QUALITY_FILES = [`data/${SEASON_TO}/quality.json`, `${CACHE}/quality-${SEASON_TO}.json`];
/** Days of rank history kept for the trend line. */
const TREND_DAYS = 30;

/**
 * CBBD's 2027 rosters drop departed players but, for most teams, don't
 * yet list newcomers. These incoming transfers come from ESPN's AP
 * preseason poll breakdown (Oct 19, 2026). Roster facts only; no rankings
 * are taken from it. Matched to 2025-26 player stats by name and school.
 *   https://www.espn.com/mens-college-basketball/story/_/id/50191393
 */
const ROSTER_ADDITIONS: Record<string, [player: string, from: string][]> = {
  Florida: [["Denzel Aberdeen", "Kentucky"]],
  Duke: [["John Blackwell", "Wisconsin"], ["Drew Scharnowski", "Belmont"]],
  UConn: [["Nik Khamenia", "Duke"], ["Na'jai Hines", "Seton Hall"]],
  Illinois: [["Stefan Vaaks", "Providence"]],
  Arizona: [["Derek Dixon", "North Carolina"], ["RJ Godfrey", "Clemson"]],
  "Michigan State": [["Anton Bonke", "Charlotte"]],
  Texas: [["Isaiah Johnson", "Colorado"], ["Elyjah Freeman", "Auburn"], ["David Punch", "TCU"]],
  Tennessee: [
    ["Terrence Hill Jr.", "VCU"], ["Tyler Lundblade", "Belmont"], ["Juke Harris", "Wake Forest"],
    ["Jalen Haralson", "Notre Dame"], ["Miles Rubin", "Loyola Chicago"],
  ],
  Virginia: [["Jurian Dixon", "UC Irvine"]],
  Houston: [["Dedan Thomas Jr.", "LSU"], ["Delrecco Gillespie", "Kent State"]],
  Louisville: [
    ["Seth Trimble", "North Carolina"], ["Karter Knox", "Arkansas"],
    ["Alvaro Folgueiras", "Iowa"], ["Flory Bidunga", "Kansas"],
  ],
  Arkansas: [["Jeremiah Wilkinson", "Georgia"], ["Cooper Bowser", "Furman"]],
  "St. John's": [["Tounde Yessoufou", "Baylor"], ["Keyshawn Hall", "Auburn"]],
  Miami: [["Acaden Lewis", "Villanova"], ["Somto Cyril", "Georgia"]],
  Gonzaga: [["Xaivian Lee", "Florida"], ["Chauncey Wiggins", "Florida State"], ["Massamba Diop", "Arizona State"]],
  Michigan: [["J.P. Estrella", "Tennessee"], ["Moustapha Thiam", "Cincinnati"]],
  Kansas: [["Leroy Blyden Jr.", "Toledo"], ["Keanu Dawes", "Utah"]],
  "Iowa State": [["Tre Singleton", "Northwestern"]],
  "Texas Tech": [["Cruz Davis", "Hofstra"], ["Darrion Williams", "NC State"], ["Jamichael Stillwell", "UCF"]],
  Alabama: [["Drew Fielder", "Boise State"], ["Brandon Garrison", "Kentucky"]],
  USC: [["KJ Lewis", "Georgetown"], ["Eric Reibe", "UConn"]],
  UCLA: [["Jaylen Petty", "Texas Tech"]],
  Kentucky: [["Milan Momcilovic", "Iowa State"], ["Zoom Diallo", "Washington"], ["Alex Wilkins", "Furman"]],
  Vanderbilt: [["Berke Buyuktuncel", "Nebraska"], ["Bangot Dak", "Colorado"], ["Ace Glass", "Washington State"]],
  BYU: [["Collin Chandler", "Kentucky"], ["Jake Wahlin", "Clemson"], ["Jaxon Kohler", "Michigan State"]],
};

/** Confirmed out for 2026-27; they count for nobody. [player, 2025-26 school] */
const OUT_FOR_SEASON: [player: string, school: string][] = [
  ["Solo Ball", "UConn"], // wrist surgery, medical redshirt (UConn, Apr 20)
  ["Donnie Freeman", "Syracuse"], // Achilles, St. John's transfer (Jul 2)
];

/**
 * Our own calls, in rating points (per 100 possessions) off a team's
 * preseason rating, with the reason shown on the page. They sit in the
 * preseason, so they fade as real games take over, the same as the rest
 * of the projection; nothing here pins a rank.
 */
const ADJUSTMENTS: Record<string, { points: number; why: string }> = {
  Arizona: {
    points: -3.4,
    why: "Roster turnover: about a quarter of last season's scoring is back, and none of its top three scorers",
  },
  Gonzaga: {
    points: -1.6,
    why: "Roster turnover in its lead scorers",
  },
};

const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

// ── CBBD payload shapes (only the fields used) ────────────────────────

type BoxSide = {
  possessions: number;
  points: { total: number };
  threePointFieldGoals: { made: number; attempted: number };
  rebounds: { offensive: number; defensive: number };
  turnovers: { total: number };
};

type Recruit = {
  name: string;
  stars: number | null;
  ranking: number | null;
  committedTo: { id: number; name: string } | null;
};

type TeamSeason = {
  teamId: number;
  games: number;
  wins: number;
  losses: number;
  totalMinutes: number;
  teamStats: BoxSide;
  opponentStats: BoxSide;
};

type PlayerSeason = {
  teamId: number;
  athleteId: number;
  name: string;
  minutes: number;
  turnovers: number;
  usage: number | null;
  offensiveRating: number | null;
  offensiveReboundPct: number | null;
  threePointFieldGoals: { made: number; attempted: number };
};

type Player = PlayerSeason & { fromTeam: number };

type RosterTeam = {
  teamId: number;
  team: string;
  conference: string | null;
  players: {
    id: number;
    name: string;
    startSeason: number | null;
    jersey?: string | null;
    position?: string | null;
    height?: number | null;
    weight?: number | null;
  }[];
};

/** Offense and its defensive mirror, for one stat. */
type Pair = { off: number; def: number };

type Factors = {
  eff: Pair; // points per 100 possessions scored / allowed
  oreb: Pair; // OREB% gained / OREB% conceded to opponents
  tov: Pair; // turnovers per 100 possessions committed / forced
  three: Pair; // 3PT% made / allowed
};

const FACTOR_KEYS = ["eff", "oreb", "tov", "three"] as const;
type FactorKey = (typeof FACTOR_KEYS)[number];
type WeightKey = keyof typeof WEIGHTS;

async function main() {
  const refresh = process.argv.includes("--refresh");
  const [rosters, teamSeasons, playerSeasons, recruits] = await Promise.all([
    cached<RosterTeam[]>("rosters-2027.json", "/teams/roster", { season: SEASON_TO }, refresh),
    cached<TeamSeason[]>("team-stats-2026.json", "/stats/team/season", { season: SEASON_FROM }, refresh),
    cached<PlayerSeason[]>("player-stats-2026.json", "/stats/player/season", { season: SEASON_FROM }, refresh),
    // The 2026 class, the freshmen of 2026-27.
    cached<Recruit[]>("recruits-2026.json", "/recruiting/players", { year: 2026 }, refresh),
  ]);

  // The season before last, only for how much Division I basketball each
  // player had behind him coming into this one.
  const playerSeasonsBefore = await cached<PlayerSeason[]>(
    "player-stats-2025.json", "/stats/player/season", { season: SEASON_FROM - 1 }, refresh,
  );

  const teams = await selectAll<{
    id: number;
    school: string;
    conference: string | null;
    primary_color: string | null;
    color_override: string | null;
  }>("teams", "id, school, conference, primary_color, color_override", "id", { is_d1: true });
  const colorOf = new Map(teams.map((t) => [t.id, t.color_override ?? t.primary_color]));

  // Each team's incoming class, best recruits first.
  const classOf = new Map<number, Recruit[]>();
  for (const r of recruits) {
    const id = r.committedTo?.id;
    if (id) classOf.set(id, [...(classOf.get(id) ?? []), r]);
  }
  for (const list of classOf.values()) list.sort((a, b) => (a.ranking ?? 999) - (b.ranking ?? 999));
  const recruitScore = (id: number) =>
    Math.min(RECRUIT_CAP, (classOf.get(id) ?? []).reduce((t, r) => t + recruitValue(r.ranking, r.stars), 0));
  const games = await selectAll<{ home_team_id: number; away_team_id: number }>(
    "games", "id, home_team_id, away_team_id", "id", { season: SEASON_FROM },
  );

  // The teams table holds 2025-26 conferences. Every step below is about
  // 2026-27 (who a team will play, whose numbers it's measured against),
  // so the 2026-27 alignment from the rosters replaces them: Gonzaga is a
  // Pac-12 team here, not WCC. A team leaving Division I has none.
  const conf2027 = new Map(rosters.map((t) => [t.teamId, t.conference ?? null]));
  const d1 = new Map(
    teams.map((t) => [
      t.id,
      { ...t, conference: conf2027.has(t.id) ? conf2027.get(t.id)! : t.conference },
    ]),
  );
  saveConferences(rosters, new Set(teams.map((t) => t.conference ?? "")), d1);
  const box = new Map(
    teamSeasons
      .filter((t) => d1.has(t.teamId) && t.teamStats.possessions > 0)
      .map((t) => [t.teamId, t]),
  );

  // ── 1. Raw 2025-26 factors ─────────────────────────────────────────
  const raw = new Map<number, Factors>();
  for (const [id, t] of box) raw.set(id, factorsOf(t));

  // ── 2. Adjust for competition ─────────────────────────────────────
  const schedule = new Map<number, number[]>();
  for (const g of games) {
    if (!box.has(g.home_team_id) || !box.has(g.away_team_id)) continue;
    schedule.set(g.home_team_id, [...(schedule.get(g.home_team_id) ?? []), g.away_team_id]);
    schedule.set(g.away_team_id, [...(schedule.get(g.away_team_id) ?? []), g.home_team_id]);
  }

  // Offense and defense share one average per stat (every point scored
  // is a point allowed), taken across both sides.
  const league = {} as Record<FactorKey, number>;
  for (const k of FACTOR_KEYS) {
    league[k] = mean([...raw.values()].flatMap((f) => [f[k].off, f[k].def]));
  }

  // Additive adjustment, the same shape as adjusted efficiency: a team's
  // offense is corrected by how far its opponents' defenses sat from
  // average, and vice versa, repeated until the numbers stop moving.
  let adj = new Map([...raw].map(([id, f]) => [id, structuredClone(f)]));
  for (let round = 0; round < ADJUST_ROUNDS; round++) {
    const next = new Map<number, Factors>();
    for (const [id, f] of raw) {
      const opps = (schedule.get(id) ?? []).map((o) => adj.get(o)!).filter(Boolean);
      const out = structuredClone(f);
      if (opps.length) {
        for (const k of FACTOR_KEYS) {
          out[k].off = f[k].off - (mean(opps.map((o) => o[k].def)) - league[k]);
          out[k].def = f[k].def - (mean(opps.map((o) => o[k].off)) - league[k]);
        }
      }
      next.set(id, out);
    }
    // Re-anchor on the D1 average. Without this the whole league drifts a
    // little every round, and the drift lands on every team's numbers.
    for (const k of FACTOR_KEYS) {
      const offShift = mean([...next.values()].map((f) => f[k].off)) - league[k];
      const defShift = mean([...next.values()].map((f) => f[k].def)) - league[k];
      for (const f of next.values()) {
        f[k].off -= offShift;
        f[k].def -= defShift;
      }
    }
    adj = next;
  }

  // Conference strength: the average adjusted net efficiency of the
  // other teams in a team's conference, i.e. who it will mostly play.
  const confNet = new Map<string, { id: number; net: number }[]>();
  for (const [id, f] of adj) {
    const conf = d1.get(id)?.conference;
    if (!conf) continue;
    confNet.set(conf, [...(confNet.get(conf) ?? []), { id, net: f.eff.off - f.eff.def }]);
  }
  const competitionOf = (id: number) => {
    const others = (confNet.get(d1.get(id)?.conference ?? "") ?? []).filter((t) => t.id !== id);
    return others.length ? mean(others.map((t) => t.net)) : 0;
  };

  // ── 3. Project onto 2026-27 rosters ───────────────────────────────
  const d1Rosters = rosters.filter((t) => d1.has(t.teamId) && t.players.length);
  if (!process.argv.includes("--no-publish")) await saveRosters(d1Rosters);

  // A player who switched teams mid-season has a row per team; keep the
  // team where he played most.
  const players = new Map<number, Player>();
  for (const p of playerSeasons) {
    if (!box.has(p.teamId) || p.minutes <= 0) continue;
    const prev = players.get(p.athleteId);
    if (!prev || p.minutes > prev.minutes) players.set(p.athleteId, { ...p, fromTeam: p.teamId });
  }

  const schoolId = new Map(teams.map((t) => [t.school, t.id]));
  const findPlayer = (name: string, school: string) =>
    [...players.values()].find((p) => p.name === name && p.fromTeam === schoolId.get(school));

  const sidelined = new Set<number>();
  for (const [name, school] of OUT_FOR_SEASON) {
    const p = findPlayer(name, school);
    if (p) sidelined.add(p.athleteId);
    else console.warn(`  out-for-season not matched: ${name} (${school})`);
  }

  const added = new Map<number, number[]>();
  for (const [school, list] of Object.entries(ROSTER_ADDITIONS)) {
    const id = schoolId.get(school);
    if (!id) {
      console.warn(`  unknown school in additions: ${school}`);
      continue;
    }
    for (const [name, from] of list) {
      const p = findPlayer(name, from);
      if (p) added.set(id, [...(added.get(id) ?? []), p.athleteId]);
      else console.warn(`  addition not matched: ${name} (${from} -> ${school})`);
    }
  }

  // League baselines for the player-level rates.
  const allP = [...players.values()];
  const lg = {
    ortg: weighted(allP, (p) => p.offensiveRating ?? 0, (p) => p.minutes * (p.usage ?? 0)),
    orebPct: weighted(allP, (p) => p.offensiveReboundPct ?? 0, (p) => p.minutes),
    tovPerMin: sum(allP.map((p) => p.turnovers)) / sum(allP.map((p) => p.minutes)),
    three:
      sum(allP.map((p) => p.threePointFieldGoals.made)) /
      sum(allP.map((p) => p.threePointFieldGoals.attempted)),
  };

  // Player box-score rates and team rates sit on slightly different
  // scales; calibrate so a team's own players, summed the same way,
  // land on the team's real numbers.
  const calib = calibrate(box, players, raw, lg);

  const rows = [];
  for (const t of d1Rosters) {
    const tb = box.get(t.teamId);
    const a = adj.get(t.teamId);
    const r = raw.get(t.teamId);
    if (!tb || !a || !r) continue;

    const teamMinutes = tb.totalMinutes * 5;
    const hasNewcomers = t.players.some((p) => p.startSeason === SEASON_TO);
    const ids = new Set([...t.players.map((p) => p.id), ...(added.get(t.teamId) ?? [])]);

    let known = 0;
    let returningMin = 0;
    let transferMin = 0;
    let ortgW = 0;
    let ortgSum = 0;
    let orebSum = 0;
    let tovSum = 0;
    let threeMade = 0;
    let threeAtt = 0;
    let threeSched = 0;
    const transfersIn: { name: string; from: string; minutes: number }[] = [];

    for (const id of ids) {
      if (sidelined.has(id)) continue;
      const p = players.get(id);
      if (!p) continue;

      // Schedule correction carried from the player's old team.
      const fromAdj = adj.get(p.fromTeam)!;
      const fromRaw = raw.get(p.fromTeam)!;
      const share = p.minutes / teamMinutes;
      const shrink = p.minutes / (p.minutes + SHRINK_MINUTES);

      known += share;
      if (p.fromTeam === t.teamId) returningMin += p.minutes;
      else {
        transferMin += p.minutes;
        transfersIn.push({
          name: p.name,
          from: d1.get(p.fromTeam)?.school ?? "non-D1",
          minutes: p.minutes,
        });
      }

      const ortg =
        (lg.ortg + shrink * ((p.offensiveRating ?? lg.ortg) - lg.ortg)) * calib.eff +
        (fromAdj.eff.off - fromRaw.eff.off);
      const w = share * (p.usage ?? 20);
      ortgW += w;
      ortgSum += w * ortg;

      const orebPct = lg.orebPct + shrink * ((p.offensiveReboundPct ?? lg.orebPct) - lg.orebPct);
      orebSum += share * ((orebPct / 100) * calib.oreb + (fromAdj.oreb.off - fromRaw.oreb.off));

      const tovRate = lg.tovPerMin + shrink * (p.turnovers / p.minutes - lg.tovPerMin);
      tovSum += share * (tovRate * calib.tov + (fromAdj.tov.off - fromRaw.tov.off));

      const att = p.threePointFieldGoals.attempted;
      threeMade += p.threePointFieldGoals.made;
      threeAtt += att;
      threeSched += att * (fromAdj.three.off - fromRaw.three.off);
    }

    // More proven minutes than one team can play: scale to a full team.
    const scale = known > 1 ? 1 / known : 1;
    const knownShare = Math.min(known, 1);
    const unknown = 1 - knownShare;
    const returning = Math.min(returningMin / teamMinutes, 1);
    // Experience: minutes back, plus half credit for minutes proven
    // elsewhere in Division I. A team rebuilt with established transfers
    // isn't the same as one rebuilt with unknowns.
    const experience = Math.min((returningMin + TRANSFER_CREDIT * transferMin) / teamMinutes, 1);
    const fill = (k: FactorKey) => league[k] + PROGRAM_CARRYOVER * (a[k].off - league[k]);
    const carry = (k: FactorKey) =>
      league[k] + (a[k].def - league[k]) * (CONTINUITY_BASE + CONTINUITY_RETURN * returning);

    const proj = {
      offense: knownShare * (ortgW ? ortgSum / ortgW : league.eff) + unknown * fill("eff"),
      oreb: orebSum * scale + unknown * fill("oreb"),
      tovCommitted: tovSum * scale + unknown * fill("tov"),
      tovForced: carry("tov"),
      three:
        (threeMade + lg.three * SHRINK_THREES) / (threeAtt + SHRINK_THREES) +
        (threeAtt ? threeSched / threeAtt : 0),
      defense: carry("eff"),
      competition: competitionOf(t.teamId),
      lastNet: a.eff.off - a.eff.def,
      winPct: tb.wins / Math.max(tb.wins + tb.losses, 1),
    };

    const team = d1.get(t.teamId)!;
    rows.push({
      team_id: t.teamId,
      school: team.school,
      conference: team.conference,
      proj,
      returning,
      experience,
      incomplete: !hasNewcomers && !added.has(t.teamId),
      transfers_in: transfersIn
        .sort((x, y) => y.minutes - x.minutes)
        .slice(0, 3)
        .map(({ name, from }) => ({ name, from })),
    });
  }

  // ── 4. Score ───────────────────────────────────────────────────────
  // Every component oriented so higher is better before z-scoring.
  const parts: Record<WeightKey, number[]> = {
    net: rows.map(
      (r) => (1 - PRIOR_WEIGHT) * (r.proj.offense - r.proj.defense) + PRIOR_WEIGHT * r.proj.lastNet,
    ),
    offense: rows.map((r) => r.proj.offense),
    oreb: rows.map((r) => r.proj.oreb),
    turnovers: rows.map((r) => r.proj.tovForced - r.proj.tovCommitted),
    three: rows.map((r) => r.proj.three),
    defense: rows.map((r) => -r.proj.defense),
    competition: rows.map((r) => r.proj.competition),
    // Last season's win percentage: programs that win keep winning.
    winning: rows.map((r) => r.proj.winPct),
    // The incoming freshman class, by national recruiting ranking.
    recruits: rows.map((r) => recruitScore(r.team_id)),
  };
  const keys = Object.keys(WEIGHTS) as WeightKey[];
  const z = Object.fromEntries(keys.map((k) => [k, zscores(parts[k])])) as Record<WeightKey, number[]>;

  // ── 6. Real 2026-27 numbers, for show ─────────────────────────────
  // NCAA.com's totals fill the stat columns once a team has played. They
  // don't move the score: final results do (step 8).
  const live = inSeason(rows.map((r) => r.team_id), d1);

  // Shown stats and their ranks: real numbers once a team has played.
  const soFar = await seasonSoFar(rows.map((r) => r.team_id), rosters, playerSeasons, playerSeasonsBefore);
  // Offense and defense are adjusted for who they came against: every
  // game is two equations, one per offense,
  //     points per 100 = average + offense(team) - defense(opponent) + home edge
  // solved for every team at once (lib/team-model.ts), so 120 a trip
  // against a top-ten schedule outranks 125 against a soft one.
  const adjusted = adjustedEfficiency(soFar.games, rows.length);
  const shown = rows.map((r, i) => {
    const base = live.byTeam.get(r.team_id)?.stats ?? {
      offense: r.proj.offense,
      oreb: r.proj.oreb,
      turnovers: r.proj.tovForced - r.proj.tovCommitted,
      three: r.proj.three,
      defense: r.proj.defense,
    };
    const adj = adjusted?.[i];
    return adj ? { ...base, offense: adj.offense, defense: adj.defense } : base;
  });
  const shownParts: Record<WeightKey, number[]> = {
    net: shown.map((x) => x.offense - x.defense),
    offense: shown.map((x) => x.offense),
    oreb: shown.map((x) => x.oreb),
    turnovers: shown.map((x) => x.turnovers),
    three: shown.map((x) => x.three),
    defense: shown.map((x) => -x.defense),
    competition: parts.competition,
    winning: parts.winning,
    recruits: parts.recruits,
  };
  const ranks = Object.fromEntries(keys.map((k) => [k, rankDesc(shownParts[k])])) as Record<WeightKey, number[]>;
  // Identity: margins is its own z-score of the two hustle stats combined,
  // so "elite at margins" means elite against the field, not an average
  // of two good-not-great numbers.
  const marginsZ = zscores(rows.map((_, i) => z.oreb[i] + z.turnovers[i]));
  const identity = rows.map((_, i) => {
    const options: [string, number][] = [
      ["Elite offense", z.offense[i] - IDENTITY_THRESHOLD],
      ["Elite defense", z.defense[i] - IDENTITY_THRESHOLD],
      ["Wins the margins", marginsZ[i] - IDENTITY_THRESHOLD],
    ];
    const [label, past] = options.reduce((a, b) => (b[1] > a[1] ? b : a));
    if (past <= 0) return { bonus: 0, label: null as string | null };
    return { bonus: IDENTITY_BONUS * past, label };
  });
  const own = rows.map(
    (_, i) => sum(keys.map((k) => WEIGHTS[k] * z[k][i])) + identity[i].bonus,
  );

  // ── 7. Blend with KenPom, Torvik and ESPN ─────────────────────────
  const external = externalRanks(rows.map((r) => r.school));
  const ladder = [...own].sort((a, b) => b - a);
  const externalScore = rows.map((_, i) => {
    const rk = external[i];
    // Off both lists: no better than the team just below their depth.
    return rk === null ? Math.min(own[i], ladder[EXTERNAL_DEPTH]) : ladder[rk - 1];
  });
  const blended = own.map((o, i) => (1 - EXTERNAL_WEIGHT) * o + EXTERNAL_WEIGHT * externalScore[i]);
  // Our calls (ADJUSTMENTS), converted from rating points to this scale.
  const toScore = Math.sqrt(mean(blended.map((s) => (s - mean(blended)) ** 2))) / EM_SD;
  const schools = rows.map((r) => r.school);
  for (const name of Object.keys(ADJUSTMENTS)) {
    if (!schools.includes(name)) console.warn(`  adjustment not matched: ${name}`);
  }
  const preseason = blended.map((b, i) => b + (ADJUSTMENTS[schools[i]]?.points ?? 0) * toScore);

  // ── 8. The rating model ───────────────────────────────────────────
  // Everything above is one input among several from here on. Each
  // factor gets a weight fitted to this season's games
  // (lib/team-model.ts); none of them is set by hand.
  const teamIds = rows.map((r) => r.team_id);
  const n = rows.length;
  const quality = await shotQuality(new Set(teamIds));
  const index = new Map(teamIds.map((id, i) => [id, i]));

  // Where the outside rankings put a team, on a log scale: the gap
  // between No. 1 and No. 5 matters more than between No. 30 and No. 34.
  // A team none of them list sits where the average unlisted team would.
  const unlisted = mean(
    Array.from({ length: Math.max(n - EXTERNAL_DEPTH, 1) }, (_, k) => -Math.log(EXTERNAL_DEPTH + 1 + k)),
  );
  const consensus = external.map((rk) => (rk === null ? unlisted : -Math.log(rk)));

  // What is known about a team before it plays: fixed all season, and
  // counted for less with every game (see `trust` below).
  const KNOWN: { key: string; label: string; group: FactorGroup; values: (number | null | undefined)[] }[] = [
    { key: "proj_net", label: "Roster projection", group: "preseason", values: rows.map((r) => r.proj.offense - r.proj.defense) },
    { key: "last_net", label: "Last season's efficiency", group: "preseason", values: rows.map((r) => r.proj.lastNet) },
    { key: "last_win", label: "Last season's record", group: "preseason", values: rows.map((r) => r.proj.winPct) },
    { key: "conference", label: "Conference strength", group: "preseason", values: rows.map((r) => r.proj.competition) },
    { key: "recruits", label: "Recruiting class", group: "preseason", values: rows.map((r) => recruitScore(r.team_id)) },
    { key: "consensus", label: "Preseason consensus", group: "preseason", values: consensus },
    { key: "experience", label: "Experience", group: "roster", values: teamIds.map((id) => soFar.roster.get(id)?.experience) },
    { key: "height", label: "Size", group: "roster", values: teamIds.map((id) => soFar.roster.get(id)?.height) },
    { key: "continuity", label: "Continuity", group: "roster", values: teamIds.map((id) => soFar.roster.get(id)?.continuity) },
  ];
  // What its games show, each adjusted for opponents and pulled toward
  // average while the sample is small.
  const SHOWN: { key: string; label: string; group: FactorGroup }[] = [
    { key: "margin", label: "Scoring margin", group: "results" },
    { key: "turnovers", label: "Turnover margin", group: "possession" },
    { key: "rebounding", label: "Rebounding margin", group: "possession" },
    { key: "free_throws", label: "Free throw rate margin", group: "possession" },
    { key: "sq_off_looks", label: "Shot quality: looks created", group: "shots" },
    { key: "sq_off_makes", label: "Shot quality: shot making", group: "shots" },
    { key: "sq_def_looks", label: "Shot quality: looks allowed", group: "shots" },
    { key: "sq_def_makes", label: "Shot quality: makes allowed", group: "shots" },
  ];
  const known = KNOWN.map((f) => standardize(f.values));
  // Continuity alone fades a second way: a small fixed share per game
  // (CONTINUITY_FADE). Every other known factor keeps all of itself here.
  const continuityAt = KNOWN.findIndex((f) => f.key === "continuity");
  const keepOf = (factor: number, played: number) =>
    factor === continuityAt ? (1 - CONTINUITY_FADE) ** played : 1;
  // Our calls are a known head start, in rating points, not something
  // for the model to estimate.
  const offset = schools.map((name) => ADJUSTMENTS[name]?.points ?? 0);

  // Before enough games exist to fit anything, the preseason projection
  // stands on its own, on the same points scale.
  const preAvg = mean(preseason);
  const preScale = EM_SD / Math.sqrt(mean(preseason.map((x) => (x - preAvg) ** 2)));
  const preseasonPoints = preseason.map((x) => (x - preAvg) * preScale);

  let model: null | {
    weights: ReturnType<typeof ridge>;
    rating: number[];
    trust: number[];
    played: number[];
    today: number[][];
    spread: number[];
    k: number[];
    priorGames: number;
    previousError: number;
    baselineError: number;
  } = null;

  if (soFar.games.length >= MIN_MODEL_GAMES) {
    const games = soFar.games;
    const none = Array.from({ length: n }, () => [] as number[]);
    const BOX = ["margin", "tov", "reb", "ft"] as const;
    const as = (list: typeof games, pick: (typeof BOX)[number]): ModelGame[] =>
      list.map((g) => ({ home: g.home, away: g.away, site: g.site, margin: g[pick] }));
    // How many games "average" is worth on each measure: the value that
    // best predicts games held out of the fit.
    const k = BOX.map((pick) => chooseK(as(games, pick), n));

    // Shots by game, for shot quality as of any day.
    const shotGames = (quality?.games ?? []).flatMap((g) => {
      const day = soFar.dayOf.get(g[0]);
      return day && index.has(g[1]) && index.has(g[2])
        ? [{ day, off: index.get(g[1])!, def: index.get(g[2])!, tally: { n: g[3], pts: g[4], xpts: g[5], xsq: g[6], luck: g[7] } }]
        : [];
    });

    /** Every team on every measure, from the games before `day` (all of them if omitted). */
    const snapshot = (day?: string) => {
      const prior = day ? games.filter((g) => g.day < day) : games;
      const played = Array<number>(n).fill(0);
      for (const g of prior) {
        played[g.home]++;
        played[g.away]++;
      }
      const levels = BOX.map((pick, j) =>
        prior.length ? fitOnce(as(prior, pick), none, k[j], 1).rating : Array<number>(n).fill(0),
      );
      // Shot quality the same way: one cell per offense per opponent.
      const cells = new Map<number, Matchup>();
      for (const g of shotGames) {
        if (day && g.day >= day) continue;
        const key = g.off * n + g.def;
        const c = cells.get(key);
        if (!c) cells.set(key, { off: g.off, def: g.def, tally: { ...g.tally } });
        else for (const f of ["n", "pts", "xpts", "xsq", "luck"] as const) c.tally[f] += g.tally[f];
      }
      const sq = cells.size ? rateTeams([...cells.values()]) : null;
      const shots = (side: "offense" | "defense", f: "quality" | "making", sign: 1 | -1) =>
        Array.from({ length: n }, (_, i) => {
          const r = sq?.[side].get(i);
          return r ? sign * (r[f] - sq!.mean[f]) : 0;
        });
      return {
        played,
        shown: [
          ...levels,
          shots("offense", "quality", 1),
          shots("offense", "making", 1),
          shots("defense", "quality", -1),
          shots("defense", "making", -1),
        ],
      };
    };

    const now = snapshot();
    // Each measure in units of its own spread today, so weights compare.
    const spread = now.shown.map((v) => Math.sqrt(mean(v.map((x) => x * x))) || 1);
    // How much of what was known beforehand still counts for a team that
    // has played g games: c / (c + g), the weight a prior worth c games
    // gets in a running average. c is fitted below, not chosen.
    const trustOf = (played: number[], c: number) => played.map((g) => c / (c + g));
    const rowOf = (g: (typeof games)[number], snap: ReturnType<typeof snapshot>, trust: number[]) => [
      g.site,
      ...known.map(
        (c, j) =>
          trust[g.home] * keepOf(j, snap.played[g.home]) * c[g.home] -
          trust[g.away] * keepOf(j, snap.played[g.away]) * c[g.away],
      ),
      ...snap.shown.map((v, j) => (v[g.home] - v[g.away]) / spread[j]),
    ];

    // One row per game, built only from the games before its day. The
    // snapshots are the slow part and don't depend on c, so they're taken
    // once and the rows rebuilt for each candidate.
    const days = [...new Set(games.map((g) => g.day))].sort();
    const snaps = new Map(days.map((day) => [day, snapshot(day)]));
    let previousSq = 0;
    let baselineSq = 0;
    const homeMean = mean(games.filter((g) => g.site).map((g) => g.margin));
    for (const day of days) {
      const old = previousMethod(games.filter((g) => g.day < day), preseasonPoints);
      for (const g of games) {
        if (g.day !== day) continue;
        previousSq += (g.margin - (old[g.home] - old[g.away] + EM_HOME_EDGE * g.site)) ** 2;
        baselineSq += (g.margin - homeMean * g.site) ** 2;
      }
    }
    const fitWith = (c: number) => {
      const design: number[][] = [];
      const target: number[] = [];
      for (const g of games) {
        const snap = snaps.get(g.day)!;
        const trust = trustOf(snap.played, c);
        design.push(rowOf(g, snap, trust));
        target.push(g.margin - (trust[g.home] * offset[g.home] - trust[g.away] * offset[g.away]));
      }
      return ridge(design, target, 1);
    };
    let priorGames = PRIOR_GRID[0];
    let weights = fitWith(priorGames);
    for (const c of PRIOR_GRID.slice(1)) {
      const w = fitWith(c);
      if (w.cvError < weights.cvError) [priorGames, weights] = [c, w];
    }

    const trust = trustOf(now.played, priorGames);
    const raw = rows.map(
      (_, i) =>
        trust[i] * (offset[i] + sum(known.map((c, j) => keepOf(j, now.played[i]) * c[i] * weights.beta[1 + j]))) +
        sum(now.shown.map((v, j) => (v[i] / spread[j]) * weights.beta[1 + known.length + j])),
    );
    const center = mean(raw);
    model = {
      weights,
      rating: raw.map((v) => v - center),
      trust,
      played: now.played,
      today: now.shown,
      spread,
      k,
      priorGames,
      previousError: Math.sqrt(previousSq / games.length),
      baselineError: Math.sqrt(baselineSq / games.length),
    };
  }

  const modelRating = model ? model.rating : preseasonPoints;

  // ── 8b. Results ───────────────────────────────────────────────────
  // The model rates how a team plays. This rates what it has actually
  // done: wins above expectation. For every game a team has played, how
  // likely would a borderline Top 25 team have been to win it, given the
  // opponent and the floor? A win earns 1 minus that chance and a loss
  // costs the chance itself, so beating a good team on the road is worth
  // a lot, beating a bad one at home almost nothing, and losing to a bad
  // one hurts most. Summed, put on the rating's scale, and blended in.
  const resume = winsAboveExpectation(teamIds, modelRating, model?.weights.beta[0] ?? 0, model?.weights.cvError ?? 0);
  const spreadOf = (xs: number[]) => Math.sqrt(mean(xs.map((x) => (x - mean(xs)) ** 2)));
  const resumeScale = spreadOf(resume.wab) > 0 ? spreadOf(modelRating) / spreadOf(resume.wab) : 0;
  const resumePoints = resume.wab.map((w) => mean(modelRating) + (w - mean(resume.wab)) * resumeScale);
  // The record counts for more as it gets longer: half its full share
  // after RESULTS_GAMES games. Games played are read back from the
  // model's trust in the preseason picture, priorGames / (priorGames + games).
  const resultsShare = rows.map((_, i) => {
    if (!model) return 0;
    const played = model.priorGames * (1 / model.trust[i] - 1);
    return (RESULTS_SHARE * played) / (played + RESULTS_GAMES);
  });
  const blendedRating = modelRating.map((r, i) => (1 - resultsShare[i]) * r + resultsShare[i] * resumePoints[i]);
  const rating = blendedRating.map((r) => r - mean(blendedRating));
  const scores = rating;
  const factors = [...KNOWN, ...SHOWN];
  // What each group of factors adds to a team's rating, in points.
  const groupPoints = (i: number, group: FactorGroup) => {
    if (!model) return 0;
    const b = model.weights.beta;
    return (
      model.trust[i] *
        sum(KNOWN.map((f, j) => (f.group === group ? keepOf(j, model.played[i]) * known[j][i] * b[1 + j] : 0))) +
      sum(SHOWN.map((f, j) => (f.group === group ? (model.today[j][i] / model.spread[j]) * b[1 + KNOWN.length + j] : 0)))
    );
  };
  const sos = rows.map((_, i) => {
    const opp = soFar.opponents[i];
    return opp.length ? mean(opp.map((o) => rating[o])) : 0;
  });
  const sqTeam = (id: number) => quality?.teams.get(id);

  // ── 9. Records, for the page ──────────────────────────────────────
  const results = tallyResults(teamIds);
  if (model) {
    console.log(
      `  Model: ${soFar.games.length} games, home edge ${model.weights.beta[0].toFixed(2)}, ` +
        `preseason worth ${model.priorGames} games, ` +
        `average worth ${model.k.join("/")} games (margin/turnovers/rebounding/free throws), ` +
        `weight penalty ${model.weights.penalty}.\n` +
        `  Typical miss per 100 possessions on games it hadn't seen: ${model.weights.cvError.toFixed(2)} ` +
        `(previous method ${model.previousError.toFixed(2)}, home edge only ${model.baselineError.toFixed(2)}).`,
    );
    for (const [j, f] of factors.entries()) console.log(`    ${f.label.padEnd(32)} ${model.weights.beta[1 + j].toFixed(2)}`);
  }

  const ownRank = rankDesc(own);
  const ordered = rows
    .map((r, i) => ({ r, i }))
    .sort((x, y) => scores[y.i] - scores[x.i]);

  // Context for each row: yesterday's rank, the trend, last and next game.
  const before = await previousRanks();
  const games2027 = resultsFile();

  const maxGames = Math.max(0, ...results.games);
  const out = {
    season: SEASON_TO,
    generated_at: new Date().toISOString(),
    stage: maxGames > 0 ? "in-season" : "preseason",
    model: model
      ? {
          games: soFar.games.length,
          home_edge: round(model.weights.beta[0], 2),
          prior_games: model.priorGames,
          continuity_fade: CONTINUITY_FADE,
          results_share: RESULTS_SHARE,
          results_games: RESULTS_GAMES,
          quality_curve: QUALITY_CURVE,
          site_weight: SITE_WEIGHT,
          bubble_rating: round(resume.bubble, 1),
          weight_penalty: model.weights.penalty,
          margin_cap: round(soFar.cap, 1),
          cv_error: round(model.weights.cvError, 2),
          cv_previous: round(model.previousError, 2),
          cv_baseline: round(model.baselineError, 2),
          quality_as_of: quality?.generatedAt ?? null,
          factors: factors.map((f, j) => ({
            key: f.key,
            label: f.label,
            group: f.group,
            weight: round(model.weights.beta[1 + j], 3),
          })),
        }
      : null,
    in_season: maxGames > 0
      ? {
          source: live.source,
          fetched: live.fetched,
          results_fetched: results.fetched,
          final_games: results.final,
          max_games: maxGames,
        }
      : null,
    external: {
      sources: EXTERNAL_SOURCES.map(({ name, url, asOf, note }) => ({ name, url, asOf, note })),
    },
    params: {
      SHRINK_MINUTES, SHRINK_THREES, PROGRAM_CARRYOVER, PRIOR_WEIGHT, TRANSFER_CREDIT, CONTINUITY_BASE,
      CONTINUITY_RETURN, CONTINUITY_FADE, RANKED, HONORABLE, RECRUIT_CAP, MIN_MODEL_GAMES,
    },
    sources: {
      stats: "CollegeBasketballData season box-score totals, 2025-26",
      in_season: "https://www.ncaa.com/stats/basketball-men/d1/2027/team",
      rosters: "CollegeBasketballData /teams/roster, season 2027",
      additions:
        "https://www.espn.com/mens-college-basketball/story/_/id/50191393/ap-mens-preseason-top-25-poll-reaction-2026-27",
      checks: [
        "https://theacc.com/stats.aspx?path=mbball&year=2025",
        "https://www.bigeast.com/stats.aspx?path=mbball&year=2025",
      ],
    },
    teams_rated: rows.length,
    rows: ordered.map(({ r, i }, n) => ({
      rk: n + 1,
      team_id: r.team_id,
      school: r.school,
      conference: r.conference,
      score: round(scores[i], 3),
      rating: round(rating[i], 1),
      // Before the record is blended in, and the record itself.
      model_rating: round(modelRating[i], 1),
      wab: round(resume.wab[i], 2),
      record_points: round(rating[i] - modelRating[i], 1),
      // How much of the preseason picture still counts for this team.
      prior_share: model ? round(model.trust[i], 3) : 1,
      // Where the rating comes from, in points per 100.
      why: {
        preseason: round(groupPoints(i, "preseason"), 1),
        roster: round(groupPoints(i, "roster"), 1),
        results: round(groupPoints(i, "results"), 1),
        shots: round(groupPoints(i, "shots"), 1),
        possession: round(groupPoints(i, "possession"), 1),
      },
      exp_minutes: Math.round(soFar.roster.get(r.team_id)?.experience ?? 0),
      height_in: round(soFar.roster.get(r.team_id)?.height ?? 0, 1),
      continuity: round(soFar.roster.get(r.team_id)?.continuity ?? 0, 3),
      sq_rating: sqTeam(r.team_id)?.rating ?? null,
      sq_rank: sqTeam(r.team_id)?.rank ?? null,
      power_games: soFar.opponents[i].length,
      sos: soFar.opponents[i].length ? round(sos[i], 1) : null,
      prev_rk: before.get(r.team_id)?.rk ?? null,
      trend: [...(before.get(r.team_id)?.trend ?? []), n + 1].slice(-TREND_DAYS),
      last_game: lastGame(r.team_id, games2027, d1),
      next_game: nextGame(r.team_id, games2027, d1),
      color: colorOf.get(r.team_id) ?? null,
      adjustment: ADJUSTMENTS[r.school] ?? null,
      own_score: round(own[i], 3),
      own_rank: ownRank[i],
      external_rank: external[i],
      preseason_score: round(preseason[i], 3),
      games: results.games[i],
      wins: results.wins[i],
      losses: results.losses[i],
      conf_wins: results.confWins[i],
      conf_losses: results.confLosses[i],
      off_eff: round(shown[i].offense, 1),
      oreb_pct: round(shown[i].oreb * 100, 1),
      to_margin: round(shown[i].turnovers, 1),
      three_pct: round(shown[i].three * 100, 1),
      def_eff: round(shown[i].defense, 1),
      conf_strength: round(r.proj.competition, 1),
      ranks: Object.fromEntries(keys.map((k) => [k, ranks[k][i]])) as Record<WeightKey, number>,
      identity: identity[i].label,
      returning: round(r.returning, 3),
      experience: round(r.experience, 3),
      incomplete: r.incomplete,
      transfers_in: r.transfers_in,
    })),
  };

  // One bad input turns scores into NaN, which sorts unpredictably and
  // would put a random team at No. 1. Keep the last good snapshot instead.
  const broken = out.rows.filter((r) => !Number.isFinite(r.score));
  if (broken.length) {
    throw new Error(
      `${broken.length} teams scored NaN (e.g. ${broken.slice(0, 3).map((r) => r.school).join(", ")}). ` +
        "Nothing was written or published.",
    );
  }

  writeFileSync("lib/formula-2027.json", JSON.stringify(out, null, 2) + "\n");
  if (!process.argv.includes("--no-publish")) await publish(out);
  console.log(`Rated ${rows.length} teams (calibration ${JSON.stringify(calib)}). Top 10:`);
  for (const r of out.rows.slice(0, 10)) {
    console.log(
      `  ${r.rk}. ${r.school} ${r.score} (off ${r.off_eff}, oreb ${r.oreb_pct}, ` +
        `tom ${r.to_margin}, 3p ${r.three_pct}, def ${r.def_eff})`,
    );
  }
}

/**
 * Today's snapshot, which the site reads within five minutes. One row per
 * day: a second run the same day replaces it.
 */
async function publish(out: { season: number; generated_at: string }) {
  const day = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { error } = await db
    .from("formula_snapshots")
    .upsert({ season: out.season, day, generated_at: out.generated_at, data: out }, { onConflict: "season,day" });
  if (error) {
    throw new Error(
      `Publishing the snapshot failed: ${error.message}\n` +
        "If formula_snapshots doesn't exist, run supabase/automation.sql once in the SQL editor.",
    );
  }
  console.log(`Published the ${day} snapshot.`);
}

// ── KenPom / Torvik / ESPN ────────────────────────────────────────────

/**
 * Each team's place in the combined KenPom/Torvik/ESPN order (1 = best), or
 * null if neither lists it. Combined by average rank; a team on only
 * one list uses that rank.
 */
function externalRanks(schools: string[]) {
  const avg = schools.map((school) => {
    const r = EXTERNAL_SOURCES.map((s) => s.ranks[school]).filter((x) => x !== undefined);
    return r.length ? mean(r) : null;
  });
  const order = avg
    .map((a, i) => [a, i] as const)
    .filter((x): x is readonly [number, number] => x[0] !== null)
    .sort((a, b) => a[0] - b[0]);
  const place = new Array<number | null>(schools.length).fill(null);
  order.forEach(([, i], n) => (place[i] = n + 1));
  return place;
}

// ── Results (ESPN final scores) ───────────────────────────────────────

type Result = {
  date: string;
  home_name?: string;
  away_name?: string;
  neutral: boolean;
  /** Missing from results files written before conference records. */
  conference?: boolean;
  home: number | null;
  away: number | null;
  home_pts: number;
  away_pts: number;
};

/** The standard normal distribution function (Abramowitz-Stegun 26.2.17). */
function normalCdf(z: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(z));
  const tail =
    Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI) *
    t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - tail : tail;
}

/**
 * Wins above expectation for every team, from ESPN's final scores.
 *
 *     wab = sum over its games of  (1 if won, else 0) - P(bubble team wins)
 *     P   = Phi( (bubble - opponent + home edge) / sigma )
 *
 * `bubble` is the rating of a borderline Top 25 team, `sigma` the model's
 * typical miss on one game, and Phi the normal curve. An opponent outside
 * Division I is treated as one a bubble team always beats: no credit for
 * the win, full cost for the loss.
 */
function winsAboveExpectation(teamIds: number[], rating: number[], homeEdge: number, sigma: number) {
  const out = { wab: teamIds.map(() => 0), bubble: 0 };
  if (!existsSync(RESULTS_FILE) || sigma <= 0) return out;
  const file = JSON.parse(readFileSync(RESULTS_FILE, "utf8")) as { games: Result[] };
  const index = new Map(teamIds.map((id, i) => [id, i]));
  const sorted = [...rating].sort((a, b) => b - a);
  out.bubble = mean(sorted.slice(BUBBLE_RANKS[0] - 1, BUBBLE_RANKS[1]));
  for (const g of file.games) {
    const margin = g.home_pts - g.away_pts;
    if (!Number.isFinite(margin) || margin === 0) continue;
    const h = g.home === null ? undefined : index.get(g.home);
    const a = g.away === null ? undefined : index.get(g.away);
    const edge = g.neutral ? 0 : homeEdge;
    // A win earns its credit on the quality curve, a loss costs the
    // chance itself; both are then weighted by where the game was played.
    const earned = (won: boolean, p: number, site: "home" | "neutral" | "road") => {
      const q = 1 - p;
      return won ? SITE_WEIGHT.win[site] * q * (1 + QUALITY_CURVE * q) : -SITE_WEIGHT.loss[site] * p;
    };
    if (h !== undefined) {
      const p = a === undefined ? 1 : normalCdf((out.bubble - rating[a] + edge) / sigma);
      out.wab[h] += earned(margin > 0, p, g.neutral ? "neutral" : "home");
    }
    if (a !== undefined) {
      const p = h === undefined ? 1 : normalCdf((out.bubble - rating[h] - edge) / sigma);
      out.wab[a] += earned(margin < 0, p, g.neutral ? "neutral" : "road");
    }
  }
  return out;
}

/** Wins and losses from the final scores, overall and in conference. */
function tallyResults(teamIds: number[]) {
  const n = teamIds.length;
  const out = {
    games: Array<number>(n).fill(0),
    wins: Array<number>(n).fill(0),
    losses: Array<number>(n).fill(0),
    confWins: Array<number>(n).fill(0),
    confLosses: Array<number>(n).fill(0),
    final: 0,
    fetched: "",
  };
  if (!existsSync(RESULTS_FILE)) return out;
  const file = JSON.parse(readFileSync(RESULTS_FILE, "utf8")) as { fetched: string; games: Result[] };
  const index = new Map(teamIds.map((id, i) => [id, i]));
  for (const g of file.games) {
    const h = g.home === null ? undefined : index.get(g.home);
    const a = g.away === null ? undefined : index.get(g.away);
    if (h === undefined && a === undefined) continue;
    const margin = g.home_pts - g.away_pts;
    if (!Number.isFinite(margin) || margin === 0) continue;
    for (const [i, sign] of [[h, 1], [a, -1]] as const) {
      if (i === undefined) continue;
      out.games[i]++;
      const won = sign * margin > 0;
      if (won) out.wins[i]++;
      else out.losses[i]++;
      if (g.conference) (won ? out.confWins : out.confLosses)[i]++;
    }
    out.final++;
  }
  out.fetched = file.fetched;
  return out;
}

// ── This season so far (box scores) ───────────────────────────────────

type FactorGroup = "preseason" | "roster" | "results" | "shots" | "possession";

/** One game between two rated teams: the home side's margin on each measure. */
type SeasonGame = ModelGame & {
  id: number;
  /** Eastern date, "2026-11-25". */
  day: string;
  /** Turnovers forced minus committed, per 100 possessions. */
  tov: number;
  /** Offensive rebounding percentage, ours minus theirs. */
  reb: number;
  /** Free throw attempts per field goal attempt, ours minus theirs. */
  ft: number;
  /** Points per 100 possessions each side scored, uncapped. */
  offHome: number;
  offAway: number;
};

type GameLine = {
  game_id: number;
  team_id: number;
  player_id: number | null;
  is_home: boolean | null;
  start_date: string | null;
  minutes: number | null;
  points: number | null;
  fga: number | null;
  oreb: number | null;
  dreb: number | null;
  turnovers: number | null;
  fta: number | null;
};

type TeamGame = {
  game: number;
  team: number;
  home: boolean | null;
  date: string;
  pts: number;
  poss: number;
  fga: number;
  fta: number;
  oreb: number;
  dreb: number;
  tov: number;
};

/**
 * Everything the model needs from 2026-27 box scores (player_game_stats):
 *
 *   games      one row per game between two rated teams, as the home
 *              team's margin per 100 possessions, capped at the season's
 *              own 97.5th percentile so a blowout counts as a big win and
 *              no more.
 *   roster     who is actually playing, weighted by minutes: how much
 *              Division I basketball they had played before this season
 *              (experience), how tall they are (size), and how many of
 *              those minutes go to players who were here last season
 *              (continuity).
 *   box        possession margins in those games: turnovers, rebounding,
 *              free throw rate.
 *
 * Before supabase/game-logs.sql (no box scores) everything is empty and
 * the preseason projection stands.
 */
async function seasonSoFar(
  teamIds: number[],
  rosters: RosterTeam[],
  lastSeason: PlayerSeason[],
  seasonBefore: PlayerSeason[],
) {
  const index = new Map(teamIds.map((id, i) => [id, i]));
  const out = {
    games: [] as SeasonGame[],
    opponents: teamIds.map(() => [] as number[]),
    roster: new Map<number, { experience: number; height: number | null; continuity: number }>(),
    /** Eastern date of every game with a box score, by game id. */
    dayOf: new Map<number, string>(),
    cap: 0,
  };

  let lines: GameLine[];
  try {
    lines = await selectAll<GameLine>(
      "player_game_stats",
      "game_id, team_id, player_id, is_home, start_date, minutes, points, fga, oreb, dreb, turnovers, fta",
      "game_id, team_id, player_id",
      { season: SEASON_TO },
    );
  } catch (e) {
    console.warn(`  No box scores (${e instanceof Error ? e.message : e}); rating = preseason.`);
    return out;
  }

  // Player lines up to one line per team per game, and minutes per player.
  const team = new Map<string, TeamGame>();
  const minutes = new Map<number, Map<number, number>>();
  for (const l of lines) {
    const key = `${l.game_id}:${l.team_id}`;
    let t = team.get(key);
    if (!t) {
      t = { game: l.game_id, team: l.team_id, home: l.is_home, date: l.start_date ?? "", pts: 0, poss: 0, fga: 0, fta: 0, oreb: 0, dreb: 0, tov: 0 };
      team.set(key, t);
    }
    t.pts += l.points ?? 0;
    t.fga += l.fga ?? 0;
    t.fta += l.fta ?? 0;
    t.oreb += l.oreb ?? 0;
    t.dreb += l.dreb ?? 0;
    t.tov += l.turnovers ?? 0;
    t.poss += (l.fga ?? 0) - (l.oreb ?? 0) + (l.turnovers ?? 0) + 0.475 * (l.fta ?? 0);
    if (l.player_id !== null && (l.minutes ?? 0) > 0) {
      let m = minutes.get(l.team_id);
      if (!m) minutes.set(l.team_id, (m = new Map()));
      m.set(l.player_id, (m.get(l.player_id) ?? 0) + l.minutes!);
    }
  }
  const byGame = new Map<number, TeamGame[]>();
  for (const t of team.values()) byGame.set(t.game, [...(byGame.get(t.game) ?? []), t]);

  // ESPN knows which games were on a neutral floor; the box scores don't.
  const neutral = new Set(
    resultsFile()
      .games.filter((g) => g.neutral && g.home !== null && g.away !== null)
      .map((g) => pairKey(g.date, g.home!, g.away!)),
  );

  const easternDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  for (const t of team.values()) if (t.date) out.dayOf.set(t.game, easternDay(t.date));

  // Games between two rated teams only, in a fixed order so the
  // cross-validation folds are the same on every run.
  const raw: SeasonGame[] = [];
  for (const sides of [...byGame.values()].sort((x, y) => x[0].game - y[0].game)) {
    if (sides.length !== 2) continue;
    const [a, b] = sides;
    const ia = index.get(a.team);
    const ib = index.get(b.team);
    if (ia === undefined || ib === undefined || !a.date) continue;
    const poss = (a.poss + b.poss) / 2;
    if (poss < 40) continue; // a box score this short is missing players
    const neutralFloor = neutral.has(pairKey(a.date, a.team, b.team)) || (!a.home && !b.home);
    const [home, away, ih, iw] = b.home && !a.home ? [b, a, ib, ia] : [a, b, ia, ib];
    const orebPct = (mine: TeamGame, theirs: TeamGame) => mine.oreb / Math.max(mine.oreb + theirs.dreb, 1);
    raw.push({
      id: a.game,
      day: easternDay(a.date),
      home: ih,
      away: iw,
      site: neutralFloor ? 0 : 1,
      margin: (100 * (home.pts - away.pts)) / poss,
      tov: (100 * (away.tov - home.tov)) / poss,
      reb: orebPct(home, away) - orebPct(away, home),
      ft: home.fta / Math.max(home.fga, 1) - away.fta / Math.max(away.fga, 1),
      offHome: (100 * home.pts) / poss,
      offAway: (100 * away.pts) / poss,
    });
    out.opponents[ia].push(ib);
    out.opponents[ib].push(ia);
  }
  const sizes = raw.map((g) => Math.abs(g.margin)).sort((x, y) => x - y);
  out.cap = sizes.length ? sizes[Math.min(sizes.length - 1, Math.floor(MARGIN_PERCENTILE * sizes.length))] : 0;
  out.games = raw.map((g) => ({ ...g, margin: Math.max(-out.cap, Math.min(out.cap, g.margin)) }));

  // The roster as it is actually being used.
  const height = new Map<number, number>();
  for (const t of rosters) for (const p of t.players) if (p.height) height.set(p.id, p.height);
  const before = new Map<number, number>();
  const lastTeam = new Map<number, { team: number; minutes: number }>();
  for (const p of [...lastSeason, ...seasonBefore]) {
    if (p.minutes > 0) before.set(p.athleteId, (before.get(p.athleteId) ?? 0) + p.minutes);
  }
  for (const p of lastSeason) {
    if (p.minutes > (lastTeam.get(p.athleteId)?.minutes ?? 0)) lastTeam.set(p.athleteId, { team: p.teamId, minutes: p.minutes });
  }
  let measured = 0;
  let played = 0;
  for (const id of teamIds) {
    const m = minutes.get(id);
    if (!m) continue;
    let total = 0;
    let exp = 0;
    let back = 0;
    let tall = 0;
    let tallMin = 0;
    for (const [player, min] of m) {
      total += min;
      exp += min * (before.get(player) ?? 0);
      if (lastTeam.get(player)?.team === id) back += min;
      const h = height.get(player);
      if (h) {
        tall += min * h;
        tallMin += min;
      }
    }
    if (!total) continue;
    measured += tallMin;
    played += total;
    out.roster.set(id, {
      experience: exp / total,
      // Too few listed heights says more about the roster file than the team.
      height: tallMin >= 0.6 * total ? tall / tallMin : null,
      continuity: back / total,
    });
  }
  console.log(
    `  Season so far: ${out.games.length} games between rated teams (margins capped at ${out.cap.toFixed(1)} per 100); ` +
      `heights known for ${played ? Math.round((100 * measured) / played) : 0}% of minutes.`,
  );
  return out;
}

/**
 * Opponent-adjusted offense and defense, points per 100 possessions, for
 * every team with a game against a rated team; null for the rest and
 * before there are enough games to fit.
 */
function adjustedEfficiency(games: SeasonGame[], n: number): ({ offense: number; defense: number } | null)[] | null {
  if (games.length < MIN_MODEL_GAMES) return null;
  const league = mean(games.flatMap((g) => [g.offHome, g.offAway]));
  // Team i's offense is "team" i, its defense "team" n + i.
  const sides: ModelGame[] = games.flatMap((g) => [
    { home: g.home, away: n + g.away, margin: g.offHome - league, site: g.site },
    { home: g.away, away: n + g.home, margin: g.offAway - league, site: -g.site },
  ]);
  const none = Array.from({ length: 2 * n }, () => [] as number[]);
  const level = fitOnce(sides, none, chooseK(sides, 2 * n), 1).rating;
  const played = new Set(games.flatMap((g) => [g.home, g.away]));
  const offAvg = mean([...played].map((i) => level[i]));
  const defAvg = mean([...played].map((i) => level[n + i]));
  return Array.from({ length: n }, (_, i) =>
    played.has(i) ? { offense: league + level[i] - offAvg, defense: league - (level[n + i] - defAvg) } : null,
  );
}

/**
 * The rating method this model replaced, run on a set of games: every
 * game is evidence about both teams, and the preseason rating counts as
 * PRIOR_GAMES more. Used only to compare the two on held-out games.
 */
function previousMethod(games: ModelGame[], prior: number[]) {
  let rating = [...prior];
  for (let round = 0; round < 50; round++) {
    const total = prior.map((p) => PRIOR_GAMES * p);
    const count = prior.map(() => PRIOR_GAMES);
    for (const g of games) {
      const edge = EM_HOME_EDGE * g.site;
      total[g.home] += g.margin + rating[g.away] - edge;
      count[g.home]++;
      total[g.away] += -g.margin + rating[g.home] + edge;
      count[g.away]++;
    }
    rating = total.map((t, i) => t / count[i]);
  }
  return rating;
}

// ── Shot quality (lib/shot-quality.ts) ────────────────────────────────

/**
 * Each team's shot-quality ratings. The export writes them on every site
 * build (data/<season>/quality.json); without one, or with --quality,
 * this reads the season's shots and works them out itself, and keeps the
 * result in the cache for the runs in between. With neither, the shot
 * factors sit at average and say nothing.
 */
async function shotQuality(d1: Set<number>) {
  let file: QualityFile | null = null;
  if (process.argv.includes("--quality")) {
    const shots = await fetchSeasonShots(db, SEASON_TO);
    file = buildQuality(shots, { season: SEASON_TO, d1, players: new Map() }).file;
    mkdirSync(CACHE, { recursive: true });
    writeFileSync(QUALITY_FILES[1], JSON.stringify({ ...file, players: [] }));
    console.log(`  Shot quality: rebuilt from ${file.shots} shots.`);
  } else {
    const found = QUALITY_FILES.filter((f) => existsSync(f))
      .map((f) => JSON.parse(readFileSync(f, "utf8")) as QualityFile)
      // A file from before per-game shots were kept can't be used as of a date.
      .filter((f) => f.games?.length)
      .sort((a, b) => b.generatedAt.localeCompare(a.generatedAt))[0];
    file = found ?? null;
    if (file) console.log(`  Shot quality: ratings from ${file.generatedAt.slice(0, 16)} (${file.shots} shots).`);
    else console.warn("  No shot-quality ratings found; run with --quality. Shot factors left at average.");
  }
  if (!file) return null;
  return {
    teams: new Map(file.teams.map((t) => [t.team_id, t])),
    games: file.games,
    generatedAt: file.generatedAt,
  };
}

/** Same game, either way round, by its Eastern date. */
function pairKey(date: string, x: number, y: number) {
  const day = new Date(date).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  return `${day}:${Math.min(x, y)}:${Math.max(x, y)}`;
}

// ── Row context: movement, trend, last and next game ─────────────────

type Upcoming = {
  date: string;
  neutral: boolean;
  home: number | null;
  away: number | null;
  home_name: string;
  away_name: string;
};

function resultsFile(): { games: Result[]; upcoming: Upcoming[] } {
  if (!existsSync(RESULTS_FILE)) return { games: [], upcoming: [] };
  const file = JSON.parse(readFileSync(RESULTS_FILE, "utf8"));
  return { games: file.games ?? [], upcoming: file.upcoming ?? [] };
}

/**
 * Each team's rank and trend in the last snapshot from an earlier day, so
 * the arrows show the change since yesterday however many times today's
 * ranking reruns.
 */
async function previousRanks() {
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const { data } = await db
    .from("formula_snapshots")
    .select("data")
    .eq("season", SEASON_TO)
    .lt("day", today)
    .order("day", { ascending: false })
    .limit(1)
    .maybeSingle<{ data: { rows: { team_id: number; rk: number; trend?: number[] }[] } }>();
  return new Map(
    (data?.data.rows ?? []).map((r) => [r.team_id, { rk: r.rk, trend: r.trend ?? [r.rk] }]),
  );
}

type Named = Map<number, { school: string }>;

function opponentOf(teamId: number, g: { home: number | null; away: number | null; home_name?: string; away_name?: string }, d1: Named) {
  const home = g.home === teamId;
  const id = home ? g.away : g.home;
  return (id !== null && d1.get(id)?.school) || (home ? g.away_name : g.home_name) || "Opponent";
}

/** The team's most recent final: opponent, site, result and score. */
function lastGame(teamId: number, file: ReturnType<typeof resultsFile>, d1: Named) {
  const g = file.games.findLast((x) => x.home === teamId || x.away === teamId);
  if (!g) return null;
  const home = g.home === teamId;
  const us = home ? g.home_pts : g.away_pts;
  const them = home ? g.away_pts : g.home_pts;
  return {
    date: g.date,
    opponent: opponentOf(teamId, g, d1),
    site: g.neutral ? "neutral" : home ? "home" : "away",
    won: us > them,
    score: `${us}-${them}`,
  };
}

/** The team's next game this week, if any. */
function nextGame(teamId: number, file: ReturnType<typeof resultsFile>, d1: Named) {
  const now = new Date().toISOString();
  const g = file.upcoming.find((x) => x.date > now && (x.home === teamId || x.away === teamId));
  if (!g) return null;
  return {
    date: g.date,
    opponent: opponentOf(teamId, g, d1),
    site: g.neutral ? "neutral" : g.home === teamId ? "home" : "away",
  };
}

// ── In-season (NCAA.com) ──────────────────────────────────────────────

type NcaaTotals = Record<
  | "games" | "pts" | "opp_pts" | "fgm" | "fga" | "opp_fgm" | "opp_fga" | "fta"
  | "oreb" | "dreb" | "tpm" | "tpa" | "opp_tpm" | "opp_tpa" | "tov" | "opp_tov",
  number
>;

const NCAA_FIELDS = [
  "games", "pts", "opp_pts", "fgm", "fga", "opp_fgm", "opp_fga", "fta",
  "oreb", "dreb", "tpm", "tpa", "opp_tpm", "opp_tpa", "tov", "opp_tov",
] as const satisfies readonly (keyof NcaaTotals)[];

type Shown = { offense: number; oreb: number; turnovers: number; three: number; defense: number };

/**
 * Real 2026-27 numbers from NCAA.com's totals, adjusted by conference
 * peers, as z-scores per component. Empty before the season starts.
 */
function inSeason(teamIds: number[], d1: Map<number, { conference: string | null }>) {
  const empty = {
    byTeam: new Map<number, { games: number; stats: Shown }>(),
    z: {} as Record<WeightKey, Map<number, number>>,
    source: "",
    fetched: "",
  };
  if (!existsSync(IN_SEASON_FILE)) return empty;
  const file = JSON.parse(readFileSync(IN_SEASON_FILE, "utf8")) as {
    source: string;
    fetched: string;
    teams: Record<string, NcaaTotals>;
  };

  // NCAA.com totals -> per-possession factors. Possessions use the
  // standard estimate; offensive rebounding is per missed shot, since the
  // opponents' defensive rebounds aren't published.
  const raw = new Map<number, Factors>();
  for (const id of teamIds) {
    const t = file.teams[id];
    if (!t || !t.games) continue;
    // A team missing from any one NCAA.com table (it happens early in the
    // season) keeps its preseason numbers until the table catches up; a
    // single gap would otherwise turn the league averages into NaN.
    const gap = NCAA_FIELDS.find((k) => !Number.isFinite(t[k]));
    if (gap) {
      console.warn(`  ${(t as { ncaa_name?: string }).ncaa_name ?? id}: no ${gap} on NCAA.com yet; using preseason numbers.`);
      continue;
    }
    const poss = t.fga - t.oreb + t.tov + 0.475 * t.fta;
    const misses = t.fga - t.fgm;
    const oppMisses = t.opp_fga - t.opp_fgm;
    raw.set(id, {
      eff: { off: (100 * t.pts) / poss, def: (100 * t.opp_pts) / poss },
      oreb: { off: t.oreb / misses, def: Math.max(oppMisses - t.dreb, 0) / oppMisses },
      tov: { off: (100 * t.tov) / poss, def: (100 * t.opp_tov) / poss },
      three: { off: t.tpm / t.tpa, def: t.opp_tpm / t.opp_tpa },
    });
  }
  if (!raw.size) return empty;

  const league = {} as Record<FactorKey, number>;
  for (const k of FACTOR_KEYS) {
    league[k] = mean([...raw.values()].flatMap((f) => [f[k].off, f[k].def]));
  }

  // Conference peers stand in for the schedule NCAA.com doesn't publish.
  const peers = (id: number) =>
    [...raw.keys()].filter((o) => o !== id && d1.get(o)?.conference === d1.get(id)?.conference);
  const stats = new Map<number, Shown>();
  for (const [id, f] of raw) {
    const p = peers(id).map((o) => raw.get(o)!);
    const a = structuredClone(f);
    if (p.length) {
      for (const k of FACTOR_KEYS) {
        a[k].off = f[k].off - (mean(p.map((o) => o[k].def)) - league[k]);
        a[k].def = f[k].def - (mean(p.map((o) => o[k].off)) - league[k]);
      }
    }
    stats.set(id, {
      offense: a.eff.off,
      oreb: a.oreb.off,
      turnovers: a.tov.def - a.tov.off,
      three: a.three.off,
      defense: a.eff.def,
    });
  }

  const ids = [...stats.keys()];
  const comp = (pick: (s: Shown) => number) => {
    const zs = zscores(ids.map((id) => pick(stats.get(id)!)));
    return new Map(ids.map((id, i) => [id, zs[i]]));
  };
  return {
    byTeam: new Map(ids.map((id) => [id, { games: file.teams[id].games, stats: stats.get(id)! }])),
    z: {
      net: comp((s) => s.offense - s.defense),
      offense: comp((s) => s.offense),
      oreb: comp((s) => s.oreb),
      turnovers: comp((s) => s.turnovers),
      three: comp((s) => s.three),
      defense: comp((s) => -s.defense),
    } as Record<WeightKey, Map<number, number>>,
    source: file.source,
    fetched: file.fetched,
  };
}

// ── Factors ───────────────────────────────────────────────────────────

function factorsOf(t: TeamSeason): Factors {
  const o = t.teamStats;
  const d = t.opponentStats;
  return {
    eff: {
      off: (100 * o.points.total) / o.possessions,
      def: (100 * d.points.total) / d.possessions,
    },
    oreb: {
      off: o.rebounds.offensive / (o.rebounds.offensive + d.rebounds.defensive),
      def: d.rebounds.offensive / (d.rebounds.offensive + o.rebounds.defensive),
    },
    tov: {
      off: (100 * o.turnovers.total) / o.possessions,
      def: (100 * d.turnovers.total) / d.possessions,
    },
    three: {
      off: o.threePointFieldGoals.made / o.threePointFieldGoals.attempted,
      def: d.threePointFieldGoals.made / d.threePointFieldGoals.attempted,
    },
  };
}

/**
 * Scale factors so each team's own 2025-26 players, combined the way the
 * projection combines them, land on that team's real numbers (median
 * across teams).
 */
function calibrate(
  box: Map<number, TeamSeason>,
  players: Map<number, Player>,
  raw: Map<number, Factors>,
  lg: { ortg: number },
) {
  const byTeam = new Map<number, Player[]>();
  for (const p of players.values()) byTeam.set(p.fromTeam, [...(byTeam.get(p.fromTeam) ?? []), p]);

  const eff: number[] = [];
  const oreb: number[] = [];
  const tov: number[] = [];
  for (const [id, list] of byTeam) {
    const f = raw.get(id)!;
    const minutes = box.get(id)!.totalMinutes * 5;
    const ortg = weighted(list, (p) => p.offensiveRating ?? lg.ortg, (p) => p.minutes * (p.usage ?? 20));
    const orebSum = sum(list.map((p) => (p.minutes / minutes) * ((p.offensiveReboundPct ?? 0) / 100)));
    const tovPerMin = sum(list.map((p) => p.turnovers)) / sum(list.map((p) => p.minutes));
    if (ortg) eff.push(f.eff.off / ortg);
    if (orebSum) oreb.push(f.oreb.off / orebSum);
    // Turnovers per player-minute -> per 100 possessions.
    if (tovPerMin) tov.push(f.tov.off / tovPerMin);
  }
  return { eff: round(median(eff), 4), oreb: round(median(oreb), 4), tov: round(median(tov), 2) };
}

// ── Helpers ───────────────────────────────────────────────────────────

function sum(xs: number[]) {
  return xs.reduce((a, b) => a + b, 0);
}

function mean(xs: number[]) {
  return xs.length ? sum(xs) / xs.length : 0;
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 1;
}

function weighted<T>(xs: T[], value: (x: T) => number, weight: (x: T) => number) {
  const w = sum(xs.map(weight));
  return w ? sum(xs.map((x) => value(x) * weight(x))) / w : 0;
}

function zscores(xs: number[]) {
  const m = mean(xs);
  const sd = Math.sqrt(mean(xs.map((x) => (x - m) ** 2))) || 1;
  return xs.map((x) => (x - m) / sd);
}

/** 1 for the highest value. */
function rankDesc(xs: number[]) {
  const rk = new Array<number>(xs.length);
  xs.map((v, i) => [v, i] as const)
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i], n) => (rk[i] = n + 1));
  return rk;
}

function round(n: number, places: number) {
  return Number(n.toFixed(places));
}

/** Read a cached CBBD payload, or fetch it (one call, logged to api_calls). */
async function cached<T>(
  file: string,
  path: string,
  query: Record<string, string | number>,
  refresh: boolean,
): Promise<T> {
  const at = `${CACHE}/${file}`;
  if (!refresh && existsSync(at)) return JSON.parse(readFileSync(at, "utf8"));

  const params = Object.fromEntries(Object.entries(query).map(([k, v]) => [k, String(v)]));
  const started = Date.now();
  const res = await fetch(`https://api.collegebasketballdata.com${path}?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${env("CBBD_API_KEY")}` },
  });
  await db.from("api_calls").insert({
    endpoint: path,
    params,
    status: res.status,
    ms: Date.now() - started,
  });
  if (!res.ok) throw new Error(`CBBD ${res.status} ${path}: ${await res.text()}`);
  const body = await res.text();
  mkdirSync(CACHE, { recursive: true });
  writeFileSync(at, body);
  return JSON.parse(body);
}

/** Who is where in 2026-27. Players need a row first (foreign key). */
async function saveRosters(rosters: RosterTeam[]) {
  const players = rosters.flatMap((t) => t.players.map((p) => ({ id: p.id, name: p.name })));
  const seasons = rosters.flatMap((t) =>
    t.players.map((p) => ({
      player_id: p.id,
      season: SEASON_TO,
      team_id: t.teamId,
      jersey: p.jersey ?? null,
      position: p.position ?? null,
      height_in: p.height ?? null,
      weight_lb: p.weight ?? null,
    })),
  );
  await upsertAll("players", players, "id");
  await upsertAll("player_seasons", seasons, "player_id,season");
}

/**
 * lib/conferences-2027.json: each Division I program's 2026-27 conference,
 * for the shot chart's conference pages (the teams table keeps 2025-26).
 * Includes programs new to D1, which have no teams row yet, by name.
 * Rosters from conferences outside D1 (D2 and below) are left out.
 */
function saveConferences(
  rosters: RosterTeam[],
  d1Conferences: Set<string>,
  d1: Map<number, { school: string; conference: string | null }>,
) {
  const out: Record<number, { school: string; conference: string | null }> = {};
  for (const t of rosters) {
    if (!d1.has(t.teamId) && !(t.players.length && d1Conferences.has(t.conference ?? ""))) continue;
    out[t.teamId] = { school: d1.get(t.teamId)?.school ?? t.team, conference: t.conference ?? null };
  }
  writeFileSync("lib/conferences-2027.json", JSON.stringify(out, null, 1) + "\n");
}

async function upsertAll(table: string, rows: Record<string, unknown>[], onConflict: string) {
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from(table).upsert(rows.slice(i, i + 500), { onConflict });
    if (error) throw new Error(`upsert ${table}: ${error.message}`);
  }
}

/** PostgREST caps a read at 1,000 rows, so page through. */
async function selectAll<T>(
  table: string,
  columns: string,
  orderBy: string,
  eq: Record<string, string | number | boolean>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    let q = db.from(table).select(columns);
    for (const [col, v] of Object.entries(eq)) q = q.eq(col, v);
    // Several columns, comma-separated, when one alone isn't unique:
    // rows that tie can otherwise shuffle between pages and be read
    // twice or not at all.
    for (const col of orderBy.split(",")) q = q.order(col.trim());
    const { data, error } = await q.range(from, from + 999);
    if (error) throw new Error(`${table}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}`);
  return v;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

/**
 * Game situations: how each team plays ahead, behind and level, before
 * and after halftime, and what it does with a lead or a deficit.
 *
 *   npm run analysis -- game-state [--season 2027] [--all] [--refresh]
 *
 * The score state is the score before each shot or free throw, not at
 * the start of a possession: there are no possessions in the data (no
 * turnovers), so efficiency is points per chance, as in the clutch
 * analysis.
 */

import { ppc, runSql, side, tally, type Side } from "./clutch";
import {
  boards, context, countedGames, events, extremity, headlines, round, scaleLine, table, teamCols, timeline, writeCsv,
  type Headline, type Options,
} from "./shared";

const STATES = ["lead10", "lead", "tied", "trail", "trail10"] as const;
type State = (typeof STATES)[number];
const stateOf = (margin: number): State => (margin >= 10 ? "lead10" : margin > 0 ? "lead" : margin === 0 ? "tied" : margin > -10 ? "trail" : "trail10");
const MIN_CHANCES = 100;
const MIN_GAMES = 5;
const OPENING_SECONDS = 20 * 60 - 4 * 60;

type Rec = [number, number];
type TeamState = {
  games: number;
  off: Record<State, Side>; def: Record<State, Side>;
  half: [Side, Side, Side, Side]; // first-half offense, defense; second-half offense, defense
  opening: [Side, Side];
  leadHalf: Rec; trailHalf: Rec; tiedHalf: Rec; lead5: Rec; trail5: Rec;
  comeback: { margin: number; game: number }; blown: { margin: number; game: number };
};

export async function gameState(o: Options) {
  const ctx = context(o.season);
  const ev = await events(o.season, o.refresh);
  const tl = timeline(ev);
  const games = countedGames(ctx, ev, tl);
  const each = () => Object.fromEntries(STATES.map((s) => [s, side()])) as Record<State, Side>;
  const teams = new Map<number, TeamState>();
  const team = (id: number) => {
    let t = teams.get(id);
    if (!t) teams.set(id, (t = { games: 0, off: each(), def: each(), half: [side(), side(), side(), side()], opening: [side(), side()], leadHalf: [0, 0], trailHalf: [0, 0], tiedHalf: [0, 0], lead5: [0, 0], trail5: [0, 0], comeback: { margin: 0, game: 0 }, blown: { margin: 0, game: 0 } }));
    return t;
  };

  for (const [id, g] of games) {
    const plays = tl.byGame.get(id) ?? [];
    const [home, away] = [team(g.home_team_id), team(g.away_team_id)];
    home.games++;
    away.games++;
    let lead = 0; // home minus away, running
    let low = 0;
    let high = 0;
    let half: number | null = null;
    let five: number | null = null;
    for (const p of plays) {
      const [off, def] = p.is_home ? [home, away] : [away, home];
      tally(off.off[stateOf(p.margin)], p);
      tally(def.def[stateOf(-p.margin)], p);
      if (p.period === 1 || p.period === 2) {
        const at = p.period === 1 ? 0 : 2;
        tally(off.half[at], p);
        tally(def.half[at + 1], p);
        if (p.seconds >= OPENING_SECONDS) {
          tally(off.opening[0], p);
          tally(def.opening[1], p);
        }
      }
      if (p.period >= 2 && half === null) half = lead;
      if (five === null && ((p.period === 2 && p.seconds <= 300) || p.period >= 3)) five = lead;
      if (p.made) lead += p.is_home ? p.value : -p.value;
      low = Math.min(low, lead);
      high = Math.max(high, lead);
    }
    const homeWon = g.home_points! > g.away_points!;
    const mark = (t: TeamState, won: boolean, at: number | null, ahead: "leadHalf" | "lead5", behind: "trailHalf" | "trail5", level?: "tiedHalf") => {
      if (at === null) return;
      const rec = at > 0 ? t[ahead] : at < 0 ? t[behind] : level ? t[level] : null;
      if (rec) rec[won ? 0 : 1]++;
    };
    mark(home, homeWon, half, "leadHalf", "trailHalf", "tiedHalf");
    mark(away, !homeWon, half === null ? null : -half, "leadHalf", "trailHalf", "tiedHalf");
    mark(home, homeWon, five, "lead5", "trail5");
    mark(away, !homeWon, five === null ? null : -five, "lead5", "trail5");
    // The biggest deficit a winner came back from, and the biggest lead a loser gave up.
    const [winner, loser, deficit, given] = homeWon ? [home, away, -low, -low] : [away, home, high, high];
    if (deficit > winner.comeback.margin) winner.comeback = { margin: deficit, game: id };
    if (given > loser.blown.margin) loser.blown = { margin: given, game: id };
  }

  const net = (a: Side, b: Side) => ppc(a) - ppc(b);
  const rec = (r: Rec) => `${r[0]}-${r[1]}`;
  const rows = [...teams.entries()].filter(([id, t]) => ctx.d1.has(id) && t.games >= MIN_GAMES).map(([id, t]) => {
    const first = net(t.half[0], t.half[1]);
    const second = net(t.half[2], t.half[3]);
    return {
      ...teamCols(ctx, id),
      games: t.games,
      ...Object.fromEntries(STATES.flatMap((s) => [[`${s}_chances`, t.off[s].chances], [`${s}_off`, round(ppc(t.off[s]))], [`${s}_def`, round(ppc(t.def[s]))], [`${s}_net`, round(net(t.off[s], t.def[s]))]])) as Record<`${State}_${"chances" | "off" | "def" | "net"}`, number>,
      first_half_net: round(first),
      second_half_net: round(second),
      after_halftime: round(second - first),
      opening_four_net: round(net(t.opening[0], t.opening[1])),
      lead_at_half: rec(t.leadHalf),
      trail_at_half: rec(t.trailHalf),
      tied_at_half: rec(t.tiedHalf),
      trailed_at_half: t.trailHalf[0] + t.trailHalf[1],
      wins_trailing_at_half: t.trailHalf[0],
      lead_with_5: rec(t.lead5),
      lead_with_5_wins: t.lead5[0],
      lead_with_5_losses: t.lead5[1],
      trail_with_5: rec(t.trail5),
      biggest_comeback: t.comeback.margin,
      comeback_game: t.comeback.game || null,
      biggest_lead_lost: t.blown.margin,
      lost_lead_game: t.blown.game || null,
      small_sample: t.games < MIN_GAMES,
    };
  }).sort((a, b) => b.after_halftime - a.after_halftime);

  const tag = `game-state-${o.season}`;
  console.log(`Game situations, ${o.season}: ${games.size} games between D-I teams. Net = points per chance scored minus allowed; a chance is a field goal attempt or a trip to the line.`);
  console.log(`CSV: ${writeCsv(tag, rows)}`);
  const scope = o.highMajorOnly ? "high-majors" : "all of D-I";
  const show = rows.filter((r) => !o.highMajorOnly || r.high_major);
  boards(`Second-half net minus first-half net (${scope}; min. ${MIN_GAMES} games)`, show, ["team", "record", "games", "first_half_net", "second_half_net", "after_halftime", "opening_four_net", "lead_at_half", "trail_at_half", "lead_with_5", "biggest_comeback", "biggest_lead_lost"]);
  table(`Net by score state (${scope}), best when ahead by 10+ first; min. ${MIN_CHANCES} chances there`,
    show.filter((r) => r.lead10_chances >= MIN_CHANCES).sort((a, b) => b.lead10_net - a.lead10_net).slice(0, 15),
    ["team", "lead10_chances", "lead10_net", "lead_net", "tied_net", "trail_net", "trail10_chances", "trail10_net"]);

  // ── Headline candidates ──
  const list: Headline[] = [];
  const notable = rows.filter((r) => ctx.notable(r.team_id));
  const halfSql = (id: number) => `${runSql(o.season)}, half as (
  select game_id,
         sum(case when made and team_id = ${id} then value else 0 end) as mine,
         sum(case when made and team_id <> ${id} then value else 0 end) as theirs
  from run where period = 1 and ${id} in (team_id, opponent_id) group by game_id
)
select h.game_id, g.start_date::date, h.mine as half_pts, h.theirs as opp_half_pts, g.home_points, g.away_points, g.home_team_id = ${id} as at_home
from half h join games g on g.id = h.game_id
order by g.start_date;`;
  const splitSql = (id: number, where: string) => `${runSql(o.season)}
select sum(case when team_id = ${id} and made then value else 0 end) as pts_for,
       sum(case when opponent_id = ${id} and made then value else 0 end) as pts_against,
       count(*) filter (where team_id = ${id} and kind = 'fg') as fga,
       count(*) filter (where opponent_id = ${id} and kind = 'fg') as fga_against
from run
where ${id} in (team_id, opponent_id) and ${where};`;
  const mine = (id: number) => `(case when (team_id = ${id}) = is_home then home_margin else -home_margin end)`;

  const fmt = (v: number) => `${v > 0 ? "+" : ""}${v.toFixed(2)}`;
  const halfScale = scaleLine(rows, (r) => r.after_halftime, (r) => r.team, fmt) + " (second-half net minus first-half net, points per chance)";
  const [riser, faller] = [[...notable].sort((a, b) => b.after_halftime - a.after_halftime)[0], [...notable].sort((a, b) => a.after_halftime - b.after_halftime)[0]];
  for (const [t, better] of [[riser, true], [faller, false]] as const) {
    if (!t) continue;
    list.push({
      text: `${t.team} ${better ? "gets better" : "gets worse"} after halftime than any high-major or ranked team: ${fmt(t.first_half_net)} points per chance before the break, ${fmt(t.second_half_net)} after it.`,
      extreme: extremity(t.after_halftime, rows.map((r) => r.after_halftime)),
      fan: `${ctx.teamTag(t.team_id)}; ${t.lead_at_half} when leading at half, ${t.trail_at_half} when trailing`,
      scale: halfScale,
      sample: `${t.games} games`,
      small: false,
      verify: splitSql(t.team_id, "period = 1") + "\n-- and again with: period = 2",
    });
  }

  const front = notable.filter((r) => r.lead10_chances >= MIN_CHANCES).sort((a, b) => b.lead10_net - a.lead10_net)[0];
  if (front) {
    const pool = rows.filter((r) => r.lead10_chances >= MIN_CHANCES);
    list.push({
      text: `${front.team} with a lead of 10 or more: ${fmt(front.lead10_net)} points per chance better than the other team. No high-major or ranked team keeps its foot down like that.`,
      extreme: extremity(front.lead10_net, pool.map((r) => r.lead10_net)),
      fan: ctx.teamTag(front.team_id),
      scale: scaleLine(pool, (r) => r.lead10_net, (r) => r.team, fmt) + ` (net when ahead by 10+, min. ${MIN_CHANCES} chances)`,
      sample: `${front.lead10_chances} chances with a 10+ lead`,
      small: front.lead10_chances < 40,
      verify: splitSql(front.team_id, `${mine(front.team_id)} >= 10`) + `\n-- ${mine(front.team_id)} is this team's lead before the play; a chance = a field goal attempt or a trip to the line.`,
    });
  }

  const comeback = [...notable].sort((a, b) => b.wins_trailing_at_half - a.wins_trailing_at_half || b.biggest_comeback - a.biggest_comeback)[0];
  if (comeback && comeback.wins_trailing_at_half >= 2)
    list.push({
      text: `${comeback.team} has trailed at halftime ${comeback.trailed_at_half} times this season. It has won ${comeback.wins_trailing_at_half} of them. Its biggest comeback: down ${comeback.biggest_comeback}.`,
      extreme: extremity(comeback.wins_trailing_at_half, rows.map((r) => r.wins_trailing_at_half)),
      fan: ctx.teamTag(comeback.team_id),
      scale: scaleLine(rows, (r) => r.wins_trailing_at_half, (r) => r.team, (v) => v.toFixed(1)) + " (wins when trailing at halftime)",
      sample: `${comeback.trailed_at_half} games trailing at half`,
      small: false,
      verify: halfSql(comeback.team_id),
    });

  const ranked = rows.filter((r) => (r.our_rank ?? 999) <= 25 || r.ap_rank != null);
  const slow = [...ranked].sort((a, b) => b.trailed_at_half - a.trailed_at_half)[0];
  if (slow && slow.trailed_at_half >= 2 && slow.team_id !== comeback?.team_id)
    list.push({
      text: `${slow.team} is ${slow.record}. It has trailed at halftime in ${slow.trailed_at_half} of its ${slow.games} games against D-I teams, more than any other ranked team, and is ${slow.trail_at_half} in them.`,
      extreme: extremity(slow.trailed_at_half / slow.games, ranked.map((r) => r.trailed_at_half / r.games)),
      fan: ctx.teamTag(slow.team_id),
      scale: scaleLine(ranked, (r) => r.trailed_at_half, (r) => r.team, (v) => v.toFixed(1)) + " (games trailing at half, ranked teams)",
      sample: `${slow.games} games`,
      small: false,
      verify: halfSql(slow.team_id),
    });

  const closer = notable.filter((r) => r.lead_with_5_losses === 0).sort((a, b) => b.lead_with_5_wins - a.lead_with_5_wins)[0];
  const leaky = [...notable].sort((a, b) => b.lead_with_5_losses - a.lead_with_5_losses)[0];
  if (leaky && leaky.lead_with_5_losses >= 2)
    list.push({
      text: `${leaky.team} has led with five minutes left ${leaky.lead_with_5_wins + leaky.lead_with_5_losses} times and lost ${leaky.lead_with_5_losses} of them. No high-major or ranked team has let more get away.`,
      extreme: extremity(leaky.lead_with_5_losses, rows.map((r) => r.lead_with_5_losses)),
      fan: ctx.teamTag(leaky.team_id),
      scale: scaleLine(rows, (r) => r.lead_with_5_losses, (r) => r.team, (v) => v.toFixed(1), false) + " (losses after leading with 5:00 left)",
      sample: `${leaky.lead_with_5_wins + leaky.lead_with_5_losses} games leading with 5:00 left`,
      small: false,
      verify: `${runSql(o.season)}
select distinct on (r.game_id) r.game_id, g.start_date::date, ${mine(leaky.team_id)} as lead_with_5_left, g.home_points, g.away_points, g.home_team_id = ${leaky.team_id} as at_home
from run r join games g on g.id = r.game_id
where ${leaky.team_id} in (r.team_id, r.opponent_id) and ((r.period = 2 and r.seconds_remaining <= 300) or r.period >= 3)
order by r.game_id, r.period, r.seconds_remaining desc, r.play_id;`,
    });
  if (closer && closer.lead_with_5_wins >= 5)
    list.push({
      text: `${closer.team} is ${closer.lead_with_5} when leading with five minutes left.`,
      extreme: 0.5,
      fan: ctx.teamTag(closer.team_id),
      scale: `${rows.filter((r) => r.lead_with_5_losses === 0).length} of ${rows.length} D-I teams have not lost such a game; the most wins without one is ${Math.max(...rows.filter((r) => r.lead_with_5_losses === 0).map((r) => r.lead_with_5_wins))}`,
      sample: `${closer.lead_with_5_wins} games`,
      small: false,
      verify: halfSql(closer.team_id),
    });

  headlines(tag, list, [
    "Score state is the score before each shot or free throw. Efficiency is points per chance (field goal attempts plus trips to the line): no turnovers in the data.",
    "Halves are the two regulation halves; overtime counts toward score-state splits and the five-minutes-left record only.",
    `Games between two D-I teams whose plays add up to the final score (${games.size}).`,
  ]);
}

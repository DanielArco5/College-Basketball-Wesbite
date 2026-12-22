/**
 * Niche finds: the things a box score can't show, read off the order of
 * the season's shots and free throws.
 *
 *   npm run analysis -- niche
 *
 *   runs            the longest unanswered scoring runs
 *   time led        share of the season's minutes each team has led
 *   game-winners    go-ahead shots in the last five seconds that stood
 *   streaks         consecutive made free throws, field goals and threes
 *   perfect games   the most shots in a game without a miss
 *   four-point      made threes with the foul, and fouls drawn on threes
 *
 * Team figures use games between two Division I teams whose plays add up
 * to the final score. Player streaks use every game in the play-by-play.
 */

import { type Context, type Options, type Play, boards, context, countedGames, events, timeline, writeCsv } from "./shared";

export const LEN = (period: number) => (period <= 2 ? 1200 : 300);
/** Seconds since the tip. */
export const elapsed = (p: { period: number; seconds: number }) => {
  let t = 0;
  for (let i = 1; i < p.period; i++) t += LEN(i);
  return t + LEN(p.period) - p.seconds;
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

export async function niche(o: Options) {
  const s = o.season;
  const ctx = context(s);
  const ev = await events(s, o.refresh);
  const tl = timeline(ev);
  const games = countedGames(ctx, ev, tl);
  const day = (gameId: number) => (ev.games.find((g) => g.id === gameId)?.start_date ?? "").slice(0, 10);
  const dayOf = new Map(ev.games.map((g) => [g.id, g.start_date ?? ""]));
  const name = (id: number | null) => (id != null ? ctx.names.get(id) : undefined) ?? "";
  const tag = (id: number) => ({ team: ctx.school(id), team_id: id, notable: ctx.notable(id), record: ctx.ratings.get(id) ? `${ctx.ratings.get(id)!.wins}-${ctx.ratings.get(id)!.losses}` : "", our_rank: ctx.ratings.get(id)?.rk ?? "" });

  // ── Runs and time led ──
  const runs: Record<string, string | number | boolean | null>[] = [];
  const led = new Map<number, { games: number; led: number; tied: number; trailed: number; never_trailed: number; wire: number; biggest_run: number }>();
  const winners: Record<string, string | number | boolean | null>[] = [];
  for (const [id, g] of games) {
    const plays = tl.byGame.get(id) ?? [];
    const total = elapsed({ period: Math.max(2, ...plays.map((p) => p.period)), seconds: 0 });
    let home = 0;
    let away = 0;
    let at = 0;
    const time = { home: 0, tied: 0, away: 0 };
    let run: { team: number; pts: number; from: number; fromMargin: number } | null = null;
    const best = new Map<number, { pts: number; from: number; to: number; fromMargin: number }>();
        for (const p of plays) {
      if (!p.made) continue;
      const t = elapsed(p);
      time[home > away ? "home" : home < away ? "away" : "tied"] += t - at;
      at = t;
      if (!run || run.team !== p.team_id) run = { team: p.team_id, pts: 0, from: t, fromMargin: p.margin };
      run.pts += p.value;
      const b = best.get(p.team_id);
      if (!b || run.pts > b.pts) best.set(p.team_id, { pts: run.pts, from: run.from, to: t, fromMargin: run.fromMargin });
      if (p.is_home) home += p.value;
      else away += p.value;
    }
    time[home > away ? "home" : home < away ? "away" : "tied"] += total - at;
    for (const [team, opp, mine, theirs, won] of [
      [g.home_team_id, g.away_team_id, time.home, time.away, home > away],
      [g.away_team_id, g.home_team_id, time.away, time.home, away > home],
    ] as const) {
      const L = led.get(team) ?? { games: 0, led: 0, tied: 0, trailed: 0, never_trailed: 0, wire: 0, biggest_run: 0 };
      L.games++;
      L.led += mine;
      L.tied += time.tied;
      L.trailed += theirs;
      if (theirs === 0) L.never_trailed++;
      if (theirs === 0 && won) L.wire++;
      const b = best.get(team);
      if (b) {
        L.biggest_run = Math.max(L.biggest_run, b.pts);
        runs.push({ ...tag(team), opponent: ctx.school(opp), date: day(id), run: b.pts, minutes: clock(b.to - b.from), started_at_margin: b.fromMargin, won, game_id: id });
      }
      led.set(team, L);
    }
    // The score that put the winner ahead for good, when it came in the last five seconds.
    if (home !== away) {
      const winnerHome = home > away;
      let hh = 0;
      let aa = 0;
      let go: Play | null = null;
      for (const p of plays) {
        if (!p.made) continue;
        const before = winnerHome ? hh - aa : aa - hh;
        if (p.is_home) hh += p.value;
        else aa += p.value;
        const after = winnerHome ? hh - aa : aa - hh;
        if (before <= 0 && after > 0) go = p;
      }
      if (go && go.period >= 2 && go.seconds <= 5) {
        const lm = go;
        winners.push({ player: name(lm.player_id), player_id: lm.player_id, ...tag(lm.team_id), opponent: ctx.school(lm.opponent_id), date: day(id), kind: lm.kind === "ft" ? "free throw" : lm.value === 3 ? "three" : "two", seconds_left: lm.seconds, period: lm.period, trailing_by: -lm.margin, final: `${Math.max(home, away)}-${Math.min(home, away)}`, game_id: id });
      }
    }
  }
  runs.sort((a, b) => (b.run as number) - (a.run as number));
  writeCsv(`niche-${s}-runs`, runs.slice(0, 400));
  boards("Longest unanswered runs (notable teams)", runs.filter((r) => r.notable).slice(0, 25), ["team", "opponent", "date", "run", "minutes", "started_at_margin", "won"], 25);

  const ledRows = [...led].filter(([, L]) => L.games >= 5).map(([id, L]) => {
    const all = L.led + L.tied + L.trailed;
    return { ...tag(id), games: L.games, led_share: +(L.led / all).toFixed(4), trailed_share: +(L.trailed / all).toFixed(4), minutes_led: +(L.led / 60).toFixed(1), minutes_trailed: +(L.trailed / 60).toFixed(1), minutes_total: +(all / 60).toFixed(1), never_trailed_games: L.never_trailed, wire_to_wire_wins: L.wire, biggest_run: L.biggest_run };
  }).sort((a, b) => b.led_share - a.led_share);
  writeCsv(`niche-${s}-time-led`, ledRows);
  boards("Share of minutes led", ledRows.filter((r) => r.notable), ["team", "record", "games", "led_share", "minutes_trailed", "never_trailed_games", "wire_to_wire_wins"], 12);
  boards("Never-trailed games", [...ledRows].sort((a, b) => b.never_trailed_games - a.never_trailed_games), ["team", "record", "games", "never_trailed_games", "wire_to_wire_wins"], 10);

  winners.sort((a, b) => String(a.date).localeCompare(String(b.date)));
  writeCsv(`niche-${s}-game-winners`, winners);
  boards("Go-ahead makes in the last 5 seconds that stood", winners, ["player", "team", "opponent", "date", "kind", "seconds_left", "period", "trailing_by", "final"], 60);

  // ── Streaks ──
  const teamOf = new Map<number, number>();
  const seen = new Map<number, Map<number, number>>();
  for (const sh of ev.shots) {
    if (sh.player_id == null) continue;
    const m = seen.get(sh.player_id) ?? new Map<number, number>();
    m.set(sh.team_id, (m.get(sh.team_id) ?? 0) + 1);
    seen.set(sh.player_id, m);
  }
  for (const [p, m] of seen) teamOf.set(p, [...m].sort((a, b) => b[1] - a[1])[0][0]);
  for (const f of ev.fts) if (f.player_id != null && !teamOf.has(f.player_id)) teamOf.set(f.player_id, f.team_id);

  type Ev = { player: number; game: number; made: boolean; key: string };
  const streaks = (list: Ev[], label: string) => {
    const by = new Map<number, Ev[]>();
    for (const e of list) (by.get(e.player) ?? by.set(e.player, []).get(e.player)!).push(e);
    const rows = [];
    for (const [p, es] of by) {
      es.sort((a, b) => a.key.localeCompare(b.key));
      let cur = 0;
      let best = 0;
      let bestEnd = "";
      for (const e of es) {
        cur = e.made ? cur + 1 : 0;
        if (cur > best) (best = cur), (bestEnd = e.key.slice(0, 10));
      }
      const made = es.filter((e) => e.made).length;
      const team = teamOf.get(p);
      if (team == null || !ctx.d1.has(team) || !name(p)) continue;
      rows.push({ player: name(p), player_id: p, ...tag(team), longest: best, longest_through: bestEnd, active: cur, made, attempts: es.length, games: new Set(es.map((e) => e.game)).size });
    }
    rows.sort((a, b) => b.longest - a.longest);
    writeCsv(`niche-${s}-streak-${label}`, rows.slice(0, 300));
    boards(`Longest streak: ${label}`, rows, ["player", "team", "longest", "longest_through", "active", "made", "attempts"], 12);
    boards(`Active streak: ${label}`, [...rows].sort((a, b) => b.active - a.active), ["player", "team", "active", "made", "attempts"], 10);
    return rows;
  };
  const pad = (n: number) => String(n).padStart(6, "0");
  const order = (game: number, period: number, seconds: number, tie: number) => `${dayOf.get(game) ?? ""}|${pad(game)}|${period}|${pad(99999 - seconds)}|${pad(tie)}`;
  streaks(ev.fts.filter((f) => f.player_id != null).map((f) => ({ player: f.player_id!, game: f.game_id, made: f.made, key: order(f.game_id, f.period, f.seconds_remaining, f.shot_no) })), "free-throws");
  const fg = ev.shots.filter((x) => x.player_id != null);
  streaks(fg.map((x) => ({ player: x.player_id!, game: x.game_id, made: x.made, key: order(x.game_id, x.period, x.seconds_remaining, (x.play_id ?? 0) % 100000) })), "field-goals");
  streaks(fg.filter((x) => x.score_value === 3).map((x) => ({ player: x.player_id!, game: x.game_id, made: x.made, key: order(x.game_id, x.period, x.seconds_remaining, (x.play_id ?? 0) % 100000) })), "threes");

  // ── Perfect games ──
  const pg = new Map<string, { player: number; game: number; team: number; opp: number; fga: number; fgm: number; threes: number; pts: number }>();
  for (const x of fg) {
    const k = `${x.player_id}|${x.game_id}`;
    const r = pg.get(k) ?? { player: x.player_id!, game: x.game_id, team: x.team_id, opp: x.opponent_id, fga: 0, fgm: 0, threes: 0, pts: 0 };
    r.fga++;
    if (x.made) (r.fgm++, (r.pts += x.score_value === 3 ? 3 : 2), (r.threes += x.score_value === 3 ? 1 : 0));
    pg.set(k, r);
  }
  const perfect = [...pg.values()].filter((r) => r.fga === r.fgm && r.fga >= 7 && ctx.d1.has(r.team)).map((r) => ({ player: name(r.player), ...tag(r.team), opponent: ctx.school(r.opp), opponent_d1: ctx.d1.has(r.opp), date: day(r.game), fgm: r.fgm, fga: r.fga, threes: r.threes, fg_points: r.pts })).sort((a, b) => b.fga - a.fga || b.threes - a.threes);
  writeCsv(`niche-${s}-perfect-games`, perfect);
  boards("Most shots in a game without a miss", perfect, ["player", "team", "opponent", "opponent_d1", "date", "fgm", "fga", "threes"], 20);

  // ── Four-point plays and fouls on threes ──
  const made3 = new Set(fg.filter((x) => x.made && x.score_value === 3).map((x) => `${x.player_id}|${x.game_id}|${x.period}|${x.seconds_remaining}`));
  const four = new Map<number, { chances: number; done: number; fouled3: Set<string>; ft3m: number; ft3a: number }>();
  const slot = (p: number) => four.get(p) ?? four.set(p, { chances: 0, done: 0, fouled3: new Set(), ft3m: 0, ft3a: 0 }).get(p)!;
  for (const f of ev.fts) {
    if (f.player_id == null) continue;
    if (f.trip_kind === "and_one" && [0, 1, 2].some((d) => made3.has(`${f.player_id}|${f.game_id}|${f.period}|${f.seconds_remaining + d}`))) {
      const r = slot(f.player_id);
      r.chances++;
      if (f.made) r.done++;
    }
    if (f.trip_kind === "three") {
      const r = slot(f.player_id);
      r.fouled3.add(f.trip_id);
      r.ft3a++;
      if (f.made) r.ft3m++;
    }
  }
  const fourRows = [...four].filter(([p]) => teamOf.has(p) && ctx.d1.has(teamOf.get(p)!) && name(p)).map(([p, r]) => ({ player: name(p), player_id: p, ...tag(teamOf.get(p)!), threes_made_with_foul: r.chances, four_point_plays: r.done, fouled_on_threes: r.fouled3.size, ft_after_three_fouls: `${r.ft3m}/${r.ft3a}` }));
  writeCsv(`niche-${s}-four-point`, fourRows);
  boards("Four-point plays", [...fourRows].sort((a, b) => b.four_point_plays - a.four_point_plays || b.threes_made_with_foul - a.threes_made_with_foul), ["player", "team", "threes_made_with_foul", "four_point_plays", "fouled_on_threes"], 12);
  boards("Fouled shooting a three", [...fourRows].sort((a, b) => b.fouled_on_threes - a.fouled_on_threes), ["player", "team", "fouled_on_threes", "ft_after_three_fouls", "four_point_plays"], 12);
  console.log(`\n${games.size} counted games; shots read ${ev.fetchedAt}`);
  return ctx as Context;
}

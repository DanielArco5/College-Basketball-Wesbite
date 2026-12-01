/**
 * Free throws out of the play-by-play, grouped into trips to the line.
 *
 * The feed describes each attempt in words: "makes free throw 1 of 2".
 * A trip starts at "1 of N". The kinds of trip:
 *
 *   two, three  what N says
 *   and_one     1 of 1 by the player who just made a basket: one shot,
 *               on the same possession as the basket
 *   one_miss    any other missed 1 of 1: the front end of a one-and-one.
 *               (A made front end is written "1 of 2", so it's a `two`.)
 *   one_made    any other made 1 of 1: technicals and the like. The text
 *               never says which.
 *
 * Pure: takes plays, returns rows for free_throw_events
 * (supabase/free-throws.sql). Used by the import and by the backfill.
 */

import type { TripKind } from "../lib/efficiency";

export type FtPlay = {
  id?: number;
  sourceId?: string;
  gameId: number;
  season: number;
  isHomeTeam?: boolean;
  teamId?: number;
  opponentId?: number;
  period?: number;
  clock?: string;
  secondsRemaining?: number;
  playType?: string;
  playText?: string;
  scoringPlay?: boolean;
  shotInfo?: { shooter?: { id?: number; name?: string }; made?: boolean; range?: string };
  participants?: { id?: number; name?: string }[];
};

export type { TripKind };

export type FtRow = {
  source_play_id: string;
  play_id: number | null;
  game_id: number;
  season: number;
  team_id: number | null;
  opponent_id: number | null;
  is_home: boolean | null;
  player_id: number | null;
  player_name: string | null;
  period: number | null;
  clock: string | null;
  seconds_remaining: number | null;
  made: boolean;
  shot_no: number;
  of_n: number;
  trip_id: string;
  trip_kind: TripKind;
};

const TEXT = /(makes|misses) free throw (\d) of (\d)/i;
/** A basket this many seconds or fewer before a 1 of 1 makes it an and-one.
 *  Nearly all are logged at the same second; the count barely moves
 *  between 3 and 10. */
const AND_ONE_WINDOW_S = 10;

const isFreeThrow = (p: FtPlay) => p.playType === "MadeFreeThrow" || p.shotInfo?.range === "free_throw";
const shooterOf = (p: FtPlay) => p.shotInfo?.shooter?.id ?? p.participants?.[0]?.id ?? null;

/** One row per free throw in `plays`, which may span many games. */
export function freeThrowRows(plays: FtPlay[]): FtRow[] {
  const byGame = new Map<number, FtPlay[]>();
  for (const p of plays) {
    const list = byGame.get(p.gameId);
    if (list) list.push(p);
    else byGame.set(p.gameId, [p]);
  }

  const rows: FtRow[] = [];
  for (const game of byGame.values()) {
    // Game order: the clock counts down within a period.
    game.sort(
      (a, b) =>
        (a.period ?? 0) - (b.period ?? 0) ||
        (b.secondsRemaining ?? 0) - (a.secondsRemaining ?? 0) ||
        (a.id ?? 0) - (b.id ?? 0),
    );
    const lastBasket = new Map<number, { period: number; seconds: number }>();
    const open = new Map<number | null, { id: string; kind: TripKind; of: number }>();

    for (const p of game) {
      const shooter = shooterOf(p);
      if (!isFreeThrow(p)) {
        const made = p.shotInfo?.made ?? p.scoringPlay;
        if (made && shooter != null) {
          lastBasket.set(shooter, { period: p.period ?? 0, seconds: p.secondsRemaining ?? 0 });
        }
        continue;
      }
      const m = TEXT.exec(p.playText ?? "");
      if (!m) continue;
      const made = m[1].toLowerCase() === "makes";
      const no = Number(m[2]);
      const of = Number(m[3]);
      const id = p.sourceId ?? `${p.gameId}-${p.id}`;

      let trip = open.get(shooter);
      if (no === 1 || !trip || trip.of !== of) {
        let kind: TripKind = of === 2 ? "two" : of === 3 ? "three" : made ? "one_made" : "one_miss";
        if (of === 1 && shooter != null) {
          const b = lastBasket.get(shooter);
          const gap = b && b.period === (p.period ?? 0) ? b.seconds - (p.secondsRemaining ?? 0) : null;
          if (gap != null && gap >= 0 && gap <= AND_ONE_WINDOW_S) kind = "and_one";
        }
        trip = { id, kind, of };
        open.set(shooter, trip);
      }

      rows.push({
        source_play_id: id,
        play_id: p.id ?? null,
        game_id: p.gameId,
        season: p.season,
        team_id: p.teamId ?? null,
        opponent_id: p.opponentId ?? null,
        is_home: p.isHomeTeam ?? null,
        player_id: shooter,
        player_name: p.shotInfo?.shooter?.name ?? p.participants?.[0]?.name ?? null,
        period: p.period ?? null,
        clock: p.clock ?? null,
        seconds_remaining: p.secondsRemaining ?? null,
        made,
        shot_no: no,
        of_n: of,
        trip_id: trip.id,
        trip_kind: trip.kind,
      });
    }
  }
  return rows;
}

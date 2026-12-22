/**
 * Every field goal of a season out of shot_events, for the two scripts
 * that need all of them: the export (scripts/export-data.ts) and the
 * ranking (scripts/project-2027.ts, for its shot-quality factors).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { RawShot } from "../lib/shot-quality-build";

export type ShotRow = RawShot & {
  zone: string | null;
  /** Row id: play order within a second, for the play-type labels. */
  id: number;
  period: number | null;
  /** The play's place in the game's play-by-play: the order of scores (scripts/game-flow.ts). */
  play_id: number | null;
  /** Only ever recorded on a make. */
  assisted: boolean;
};

const PAGE = 1000;
const WAITS_S = [5, 20, 60, 120];

/**
 * Paged by id rather than by offset: the server hands back at most 1,000
 * rows however many are asked for, so the loop runs until a page comes
 * back empty, and each page starts after the last id seen instead of
 * making Postgres skip every row already read. A page that fails is
 * tried again: this runs unattended, and one dropped connection out of
 * several hundred requests shouldn't cost the whole run.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function fetchSeasonShots(db: SupabaseClient<any, any, any>, season: number): Promise<ShotRow[]> {
  const rows: ShotRow[] = [];
  let lastId = 0;
  for (;;) {
    let data: Record<string, unknown>[] | null = null;
    for (let attempt = 0; ; attempt++) {
      const res = await db
        .from("shot_events")
        .select(
          "id, play_id, game_id, player_id, team_id, opponent_id, play_type, score_value, made, x, y, seconds_remaining, zone, period, assisted",
        )
        .eq("season", season)
        .gt("id", lastId)
        .order("id")
        .limit(PAGE)
        // A request that never answers (the machine slept, a dropped
        // connection) would otherwise hang the run for good. The first
        // page has to walk past every earlier season's rows to find this
        // one's, and can take close to a minute on its own.
        .abortSignal(AbortSignal.timeout(lastId === 0 ? 180_000 : 45_000));
      if (!res.error) {
        data = res.data;
        break;
      }
      if (attempt >= WAITS_S.length) throw new Error(`shot_events: ${res.error.message}`);
      console.log(`  shot_events: ${res.error.message}; trying again in ${WAITS_S[attempt]}s`);
      await new Promise((r) => setTimeout(r, WAITS_S[attempt] * 1000));
    }
    if (!data || data.length === 0) break;
    for (const s of data as unknown as (ShotRow & { id: number })[]) {
      // Field goals only; a few seasons carry free throws in this table.
      if (s.score_value === 1 || s.play_type === "MadeFreeThrow") continue;
      rows.push({
        game_id: s.game_id,
        player_id: s.player_id,
        team_id: s.team_id,
        opponent_id: s.opponent_id,
        play_type: s.play_type,
        score_value: s.score_value,
        made: !!s.made,
        x: s.x,
        y: s.y,
        seconds_remaining: s.seconds_remaining,
        zone: s.zone,
        id: s.id,
        period: s.period,
        play_id: s.play_id,
        assisted: !!s.assisted,
      });
    }
    lastId = (data[data.length - 1] as { id: number }).id;
    if (rows.length % 100000 < PAGE) console.log(`  shots: ${rows.length}...`);
  }
  return rows;
}

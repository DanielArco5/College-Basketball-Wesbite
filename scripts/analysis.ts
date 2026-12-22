/**
 * Season-long analyses for social posts. Each one writes CSVs and a
 * headline list to analysis-out/ and prints a top and bottom 15.
 * Nothing is posted and nothing is written to the database.
 *
 *   npm run analysis -- clutch
 *   npm run analysis -- player-leaps
 *   npm run analysis -- luck-ledger
 *   npm run analysis -- only-finder --player "Dior Johnson"
 *   npm run analysis -- only-finder --team "Illinois"
 *   npm run analysis -- game-state | duos | volatility | shot-context | opponent-splits | team-shifts
 *
 *   npm run analysis -- tweets     # captions and cards from the results, to tweet-previews/analysis/
 *
 * On/off is not here: lineups aren't stored in any table yet.
 *
 * Options, all analyses:
 *   --season 2027          the season (default 2027)
 *   --highMajorOnly false  or --all: boards and headlines for all of D-I
 *                          (default: ACC, Big 12, Big East, Big Ten, SEC)
 *   --refresh              read the shots again (they're cached six hours)
 *
 * Run `EXPORT_SEASON=2027 npm run export-data` first for fresh numbers.
 * No CollegeBasketballData calls are made.
 */

import { clutch } from "./analysis/clutch";
import { deep } from "./analysis/deep";
import { led } from "./analysis/led";
import { formats } from "./analysis/formats";
import { duos } from "./analysis/duos";
import { gameState } from "./analysis/game-state";
import { luckLedger } from "./analysis/luck-ledger";
import { matchup } from "./analysis/matchup";
import { matchupTweets } from "./analysis/matchup-tweets";
import { niche } from "./analysis/niche";
import { night } from "./analysis/night";
import { nicheTweets } from "./analysis/niche-tweets";
import { onlyFinder } from "./analysis/only-finder";
import { opponentSplits } from "./analysis/opponent-splits";
import { playerLeaps } from "./analysis/player-leaps";
import { options } from "./analysis/shared";
import { shotContext } from "./analysis/shot-context";
import { teamShifts } from "./analysis/team-shifts";
import { tweets } from "./analysis/tweets";
import { volatility } from "./analysis/volatility";

const RUN: Record<string, (o: ReturnType<typeof options>) => Promise<unknown>> = {
  clutch,
  "player-leaps": playerLeaps,
  "luck-ledger": luckLedger,
  "only-finder": onlyFinder,
  "game-state": gameState,
  duos,
  volatility,
  "shot-context": shotContext,
  "opponent-splits": opponentSplits,
  "team-shifts": teamShifts,
  matchup,
  "matchup-tweets": matchupTweets,
  niche,
  "niche-tweets": nicheTweets,
  night,
  deep,
  led,
  formats,
  tweets,
};

async function main() {
  const name = process.argv[2];
  const run = RUN[name];
  if (!run) {
    console.error(`Usage: npm run analysis -- ${Object.keys(RUN).join("|")} [--season 2027] [--all] [--refresh]`);
    process.exit(1);
  }
  await run(options());
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

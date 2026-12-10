import { getRanking } from "@/lib/rankings";
import { RankHeader } from "./bits";
import { FormulaMethod, FormulaRanking } from "./Formula";
import "./rankings.css";

export const metadata = {
  title: "2026-27 Top 25",
  description:
    "Our 2026-27 Top 25: one model of every Division I team, with weights fitted to " +
    "real games for experience, size, shot quality, turnovers, rebounding and more.",
};

export default async function RankingsPage() {
  const ranking = await getRanking();
  const { formula } = ranking;
  const live = formula.stage === "in-season";
  return (
    <main id="main" className="rank">
      <RankHeader live={live} active="top25" title="Top 25">
        A power rating in points per 100 possessions, adjusted for who a team
        played. It weighs what was known before the season (rosters,
        experience, size, recruits, last year) against what the games show
        (shot quality, turnovers, rebounding, scoring margin), with each
        weight fitted to predict real games
        {live
          ? ". Then the record counts: who a team has beaten, and who it has lost to, moves it up or down."
          : " once the season starts."}
      </RankHeader>

      <FormulaRanking ranking={ranking} />
      <FormulaMethod formula={formula} />
    </main>
  );
}

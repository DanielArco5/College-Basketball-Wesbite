import StatTable from "@/app/leaders/StatTable";
import { PLAYER_FLOOR, sheetSeasons } from "@/app/leaders/sheets";
import LeaderTabs from "@/app/tendencies/LeaderTabs";
import "@/app/rankings/rankings.css";
import "@/app/shot-quality/quality.css";
import "@/app/tendencies/tendencies.css";
import "@/app/leaders/sheet.css";

export const metadata = {
  title: "Percentile leaderboards",
  description:
    "Every Division I player, offense and defense with every number from the percentile bars in one sortable table: shot rating, shot quality, shot making, points per possession, shooting splits and per-game numbers.",
};

export default function PercentilesPage() {
  return (
    <main id="main" className="rank rank-wide">
      <header>
        <span className="rank-season">2025–26 and 2026–27</span>
        <h1>Leaderboards</h1>
        <p className="rank-lede">
          Every number from the percentile bars under the shot charts, for every qualified player,
          offense and defense. Click a column to sort by it, and narrow the rows with the filters.
        </p>
        <LeaderTabs active="percentiles" />
      </header>
      <StatTable
        seasons={sheetSeasons("percentiles")}
        kinds={[
          { key: "player", label: "Players", noun: "players", path: "player" },
          { key: "team", label: "Offenses", noun: "teams", path: "team" },
          { key: "defense", label: "Defenses", noun: "teams", path: "team", suffix: "/defense" },
        ]}
        start="rating"
        shade="grade"
      />
      <p className="rank-note">
        Players need {PLAYER_FLOOR} to be listed, and the shooting columns need a minimum number of
        attempts; a dash means he hasn&rsquo;t reached it. Green is above the middle of Division I
        and red below, with the better end always green: the lowest turnover and foul numbers, and
        for a defense the least allowed. Switch to Percentiles to see each number&rsquo;s place from
        1 to 99, the same as on the player&rsquo;s or team&rsquo;s own page. Early in a season the
        minimums are low, so raise Min. shots to take short hot streaks out.
      </p>
    </main>
  );
}

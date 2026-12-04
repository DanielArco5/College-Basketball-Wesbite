import Leaderboard from "@/app/tendencies/Leaderboard";
import LeaderTabs from "@/app/tendencies/LeaderTabs";
import { percentileSeasons } from "./build";
import "@/app/rankings/rankings.css";
import "@/app/shot-quality/quality.css";
import "@/app/tendencies/tendencies.css";

export const metadata = {
  title: "Percentile leaderboards",
  description:
    "The best and worst in Division I on every percentile bar under the shot charts: shot rating, shot quality, shot making, points per possession, shooting splits and per-game numbers, for players, offenses and defenses.",
};

export default function PercentilesPage() {
  return (
    <main className="rank">
      <header>
        <span className="rank-season">2025–26 and 2026–27</span>
        <h1>Leaderboards</h1>
        <p className="rank-lede">
          Every percentile bar under a shot chart, turned into a list. Pick a number to see who is
          best in Division I at it, and who is worst.
        </p>
        <LeaderTabs active="percentiles" />
      </header>
      <Leaderboard
        seasons={percentileSeasons()}
        kinds={[
          { key: "player", label: "Players", noun: "players", path: "player" },
          { key: "team", label: "Offenses", noun: "teams", path: "team" },
          { key: "defense", label: "Defenses", noun: "teams", path: "team", suffix: "/defense" },
        ]}
        ends={["Top", "Bottom"]}
        start="rating"
      />
      <p className="rank-note">
        The percentile is the one on the player&rsquo;s or team&rsquo;s own page: 99 is the best in
        Division I and 1 the worst, with the better end always on top, so the lowest turnover and
        foul numbers lead those lists and a defense leads by allowing the least. Shooting splits
        need a minimum number of attempts, shown above each list; early in a season those minimums
        are low, so a short hot streak can lead. Click a name for the shot chart.
      </p>
    </main>
  );
}

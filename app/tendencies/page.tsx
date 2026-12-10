import StatTable from "@/app/leaders/StatTable";
import { sheetSeasons } from "@/app/leaders/sheets";
import LeaderTabs from "./LeaderTabs";
import "@/app/rankings/rankings.css";
import "@/app/shot-quality/quality.css";
import "./tendencies.css";
import "@/app/leaders/sheet.css";

export const metadata = {
  title: "Tendency leaderboards",
  description:
    "Every Division I player and team with every tendency in one sortable table: rim rate, three rate, usage, pace, forced turnovers and the rest, filterable by minutes, shots, conference and position.",
};

export default function TendenciesPage() {
  return (
    <main id="main" className="rank rank-wide">
      <header>
        <span className="rank-season">2025–26 and 2026–27</span>
        <h1>Leaderboards</h1>
        <p className="rank-lede">
          How players and teams play, not how well. Every qualified player and team, every tendency:
          click a column to sort by it, and narrow the rows with the filters.
        </p>
        <LeaderTabs active="tendencies" />
      </header>
      <StatTable
        seasons={sheetSeasons("tendencies")}
        kinds={[
          { key: "player", label: "Players", noun: "players", path: "player" },
          { key: "team", label: "Teams", noun: "teams", path: "team" },
        ]}
        start="three"
        shade="amount"
      />
      <p className="rank-note">
        Players need 100 minutes to be listed (50 shots where minutes aren&rsquo;t known), and each
        column has its own minimum; a dash means he hasn&rsquo;t reached it. A deeper color means
        more often, never better. The percentile is taken after each rate is pulled toward the
        Division I rate, more so on a small sample, so it can disagree slightly with the order of the
        plain numbers. Hover a heading for what the column is out of.
      </p>
    </main>
  );
}

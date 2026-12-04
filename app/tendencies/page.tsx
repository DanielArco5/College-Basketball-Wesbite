import Leaderboard from "./Leaderboard";
import { boardSeasons } from "./build";
import "@/app/rankings/rankings.css";
import "@/app/shot-quality/quality.css";
import "./tendencies.css";

export const metadata = {
  title: "Tendency leaderboards",
  description:
    "Who in Division I does it most and least: rim rate, three rate, usage, pace, forced turnovers and every other tendency on the chart pages, for players and teams.",
};

export default function TendenciesPage() {
  return (
    <main className="rank">
      <header>
        <span className="rank-season">2025–26 and 2026–27</span>
        <h1>Tendencies</h1>
        <p className="rank-lede">
          How players and teams play, not how well. Pick a tendency to see who in Division I does it
          most and who does it least.
        </p>
      </header>
      <Leaderboard seasons={boardSeasons()} />
      <p className="rank-note">
        The order is by percentile, which is taken after each rate is pulled toward the Division I
        rate, more so on a small sample, so a few shots can&rsquo;t top a list. The rate shown is the
        plain one, which is why two neighbors can look out of order. A high number means more often,
        never better. Click a name for the shot chart.
      </p>
    </main>
  );
}

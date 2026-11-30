import { QualityHeader, playerSeasons } from "../bits";
import PlayersTable from "../PlayersTable";
import "@/app/rankings/rankings.css";
import "../quality.css";

export const metadata = {
  title: "Player shot quality ratings",
  description:
    "Division I players rated on the shots they take and how they make them, with every shot valued before the result is known.",
};

export default function PlayerQualityPage() {
  return (
    <main className="rank">
      <QualityHeader active="players" title="Player shot quality">
        The same idea, one player at a time: what his shots were worth, and how many points he
        scored beyond that. A player&rsquo;s shots are compared with what the same looks are worth
        against the defenses he actually faced.
      </QualityHeader>
      <PlayersTable seasons={playerSeasons()} />
      <p className="rank-note">
        Rating is per shot, so a big man who only dunks can outrank a guard who carries an offense.
        Added is the answer to that: points beyond an average shot diet, summed over every shot, so
        volume counts. Players need a minimum number of shots to be ranked; it rises as the season
        goes on. Free throws and turnovers aren&rsquo;t part of this.
      </p>
    </main>
  );
}

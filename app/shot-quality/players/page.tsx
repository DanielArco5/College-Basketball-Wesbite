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
    <main id="main" className="rank">
      <QualityHeader active="players" title="Player shot quality">
        The same idea, one player at a time: what his shots were worth, and how many points he
        scored beyond that, against the defenses he actually faced. Then how many shots he takes
        and how many he creates for himself, because the best shooter is not whoever dunks most.
      </QualityHeader>
      <PlayersTable seasons={playerSeasons()} />
      <p className="rank-note">
        Rating puts four things together: Makes (what he does with his shots) counts most, then
        Volume (how many he takes), Looks (how good the shots are) and Creates (how many of his
        makes nobody assisted). Looks alone would rank big men who only dunk first, so it is the
        smaller part. Every column runs 0 to 100 with 50 the average ranked player. Added is
        points beyond an average shot diet, summed over every shot. Players need a minimum number
        of shots to be ranked; it rises as the season goes on. Free throws and turnovers
        aren&rsquo;t part of this.
      </p>
    </main>
  );
}

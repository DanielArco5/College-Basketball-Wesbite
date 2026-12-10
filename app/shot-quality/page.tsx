import { QualityHeader, teamSeasons } from "./bits";
import TeamsTable from "./TeamsTable";
import "@/app/rankings/rankings.css";
import "./quality.css";

export const metadata = {
  title: "Shot quality ratings",
  description:
    "Every Division I team rated on the shots it takes and the shots it allows: each one valued before the result is known, then adjusted for schedule and sample size.",
};

export default function ShotQualityPage() {
  return (
    <main id="main" className="rank">
      <QualityHeader active="teams" title="Shot quality">
        A good shot can miss and a bad one can go in. So every field goal is given a value before
        anyone knows the result, from how and where it was taken, and each team is rated twice: on
        the looks it gets, and on what it does with them. Both sides of the ball, adjusted for who a
        team played.
      </QualityHeader>
      <TeamsTable seasons={teamSeasons()} />
      <p className="rank-note">
        All ratings run 0 to 100 with 50 the Division I average, and higher is better in every
        column, defense included. Looks is the quality of the shots; Makes is scoring beyond what
        those shots were worth. The small number under Offense and Defense is the national rank.
        Click a column to sort by it. Games against teams outside Division I aren&rsquo;t counted.
      </p>
    </main>
  );
}

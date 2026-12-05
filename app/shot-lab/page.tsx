import Lab from "./Lab";
import { labSeasons } from "./data";
import "@/app/rankings/rankings.css";
import "@/app/tendencies/tendencies.css";
import "@/app/leaders/sheet.css";
import "./lab.css";

export const metadata = {
  title: "Shot Lab",
  description:
    "Lay one team's offense over another's defense: where the offense likes to shoot, where the defense lets teams shoot, and where the two styles collide.",
};

export default function ShotLabPage() {
  const { seasons, start } = labSeasons();
  return (
    <main className="rank rank-wide">
      <header>
        <span className="rank-season">2025–26 and 2026–27</span>
        <h1>Shot Lab</h1>
        <p className="rank-lede">
          Lay one team&rsquo;s offense over another&rsquo;s defense. Where the offense likes to shoot,
          where the defense lets teams shoot, and where the two styles collide.
        </p>
      </header>
      <Lab seasons={seasons} start={start} />
      <p className="rank-note">
        Every number is a share of shots, not how well they go in: this is about style. A zone is
        marked when a team is at least a tenth above or below the Division I share there. It
        describes two seasons of habits meeting, not a prediction of the game: a defense that has
        played three-happy opponents will look like one that gives up threes, and neither team is
        adjusted for its schedule. Rim and paint are charted a little differently from arena to
        arena, so read those two together.
      </p>
    </main>
  );
}

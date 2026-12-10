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
    <main id="main" className="rank rank-wide">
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
        Three views of the same matchup. Shot share is style: where the shots come from, marked
        when a team is at least a tenth above or below the Division I share. FG% and points per
        shot are results. The side courts are heat maps, green where that team is better than
        Division I and red where it is worse (for a defense, better means allowing less). The
        middle court puts the two together: the offense&rsquo;s number, moved up or down by how far
        the defense sits from Division I. If that lands two points of FG% or more above Division I
        the offense wins the spot; two or more below, the defense does. A spot where
        either team has under 15 shots is striped, as on the shot charts: read it lightly. This describes habits meeting, not a prediction
        of the game: neither team is adjusted for its schedule, and early in a season a zone&rsquo;s
        FG% rests on few shots. Rim and paint are charted a little differently from arena to
        arena, so read those two together.
      </p>
    </main>
  );
}

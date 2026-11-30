import Link from "@/app/Link";

/** One season's shot-quality numbers for a player or one side of a team. */
export type QualityLine = {
  kind: "player" | "offense" | "defense";
  /** 0-100, 50 is the Division I average, higher is always better. */
  rating: number;
  qualityRating: number;
  makingRating: number;
  /** Expected points per shot, and the Division I figure beside it. */
  perShot: number;
  leaguePerShot: number;
  shots: number;
  /** Null for a player short of the minimum. */
  rank: number | null;
  of: number;
  minAttempts: number;
  /** Players only: points beyond an average shot diet. */
  added: number | null;
};

const whole = (n: number) => Math.round(n).toString();

/**
 * The shot-quality line on a chart page: the overall rating, then its
 * two halves. The method page explains each.
 */
export default function QualityStrip({
  line,
  seasonLabel,
  live,
}: {
  line: QualityLine;
  seasonLabel: string;
  live: boolean;
}) {
  const defense = line.kind === "defense";
  const who = line.kind === "player" ? "players" : "teams";
  return (
    <>
      <section className="mix quality-strip" aria-label="Shot quality rating">
        <div className="mix-stat">
          <span className="mix-label">{defense ? "Shot defense rating" : "Shot rating"}</span>
          <span className="mix-value">{whole(line.rating)}</span>
          <span className="mix-detail">
            {line.rank
              ? `No. ${line.rank} of ${line.of.toLocaleString("en-US")} ${who}`
              : `Unranked: under ${line.minAttempts} shots`}
          </span>
          <span className="mix-avg">50 is the D1 average</span>
        </div>
        <div className="mix-stat">
          <span className="mix-label">{defense ? "Looks allowed" : "Shot quality"}</span>
          <span className="mix-value">{whole(line.qualityRating)}</span>
          <span className="mix-detail">
            {line.perShot.toFixed(2)} expected points a shot{defense ? " allowed" : ""}
          </span>
          <span className="mix-avg">D1 avg {line.leaguePerShot.toFixed(2)}</span>
        </div>
        <div className="mix-stat">
          <span className="mix-label">{defense ? "Makes allowed" : "Shot making"}</span>
          <span className="mix-value">{whole(line.makingRating)}</span>
          <span className="mix-detail">
            {defense ? "How opponents finish those looks" : "Points beyond what the looks were worth"}
          </span>
        </div>
        <div className="mix-stat">
          <span className="mix-label">{line.added === null ? "Shots rated" : "Points added"}</span>
          <span className="mix-value">
            {line.added === null
              ? line.shots.toLocaleString("en-US")
              : `${line.added > 0 ? "+" : ""}${line.added.toFixed(1)}`}
          </span>
          <span className="mix-detail">
            {line.added === null
              ? "In games between Division I teams"
              : `On ${line.shots.toLocaleString("en-US")} shots, against an average diet`}
          </span>
        </div>
      </section>
      <p className="mix-note quality-note">
        Every shot in {seasonLabel}
        {live ? " so far" : ""} is given a value before the result is known, from how and where it
        was taken. {defense ? "Higher is better here too: a high number means opponents got poor looks or missed good ones. " : ""}
        <Link href="/shot-quality/method">How shot quality works</Link>
      </p>
    </>
  );
}

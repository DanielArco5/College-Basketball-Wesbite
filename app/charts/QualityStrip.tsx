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
 * The shot-quality line under the percentile bars, which carry the
 * rating and its two halves: the rank, and what the numbers mean.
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
      <p className="mix-note quality-note">
        <strong>
          {defense ? "Shot defense rating" : "Shot rating"} {whole(line.rating)}
        </strong>
        {line.rank
          ? `, No. ${line.rank} of ${line.of.toLocaleString("en-US")} ${who}`
          : `, unranked: under ${line.minAttempts} shots`}
        {line.added !== null && `, ${line.added > 0 ? "+" : ""}${line.added.toFixed(1)} points against an average shot diet`}
        . {line.perShot.toFixed(2)} expected points a shot{defense ? " allowed" : ""} (D1 {line.leaguePerShot.toFixed(2)}).{" "}
        Every shot in {seasonLabel}
        {live ? " so far" : ""} is given a value before the result is known, from how and where it
        was taken. {defense ? "Higher is better here too: a high number means opponents got poor looks or missed good ones. " : ""}
        <Link href="/shot-quality/method">How shot quality works</Link>
      </p>
  );
}

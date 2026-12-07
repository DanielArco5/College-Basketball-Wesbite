import Link from "@/app/Link";

/** One game on a team's page, already cut to the side being shown. */
export type GameRow = {
  id: number;
  /** "Nov 4" */
  date: string;
  opponent: string;
  opponentHref: string | null;
  /** Null when the schedule doesn't say. */
  home: boolean | null;
  /** "W 78-70", or null without a final score. */
  result: string | null;
  fgm: number;
  fga: number;
  threeM: number;
  threeA: number;
  /** Expected points from those shots (the shot-quality model). */
  expected: number;
  /** From the box score, where the season has one; null otherwise. */
  ftm: number | null;
  fta: number | null;
  points: number | null;
  /** Teams only. */
  possessions: number | null;
};

const pct = (made: number, att: number) => (att ? ((100 * made) / att).toFixed(1) : "–");

/** "vs Duke" at home, "at Duke" away. */
export const versus = (g: Pick<GameRow, "home" | "opponent">) => `${g.home === false ? "at" : "vs"} ${g.opponent}`;

/**
 * The season game by game, newest first: the field goals this team took
 * (or allowed, on the defense tab), or this player's own, and what those
 * shots were worth.
 * Picking a date opens that game's shot chart above.
 */
export default function GameLog({
  games,
  mode,
  side,
  selected,
  onPick,
}: {
  games: GameRow[];
  mode: "player" | "team";
  side: "offense" | "defense";
  selected: number | null;
  onPick: (id: number) => void;
}) {
  if (!games.length) return null;
  // Seasons without game box scores have no free throws or points to show.
  const boxed = games.some((g) => g.fta !== null);
  const paced = games.some((g) => g.possessions);
  return (
    <section className="game-log" aria-label="Game log">
      <h2>Game by game</h2>
      <div className="game-log-scroll">
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Opponent</th>
              <th>Result</th>
              <th title="Field goals made-attempted">FG</th>
              <th title="Field goal percentage">FG%</th>
              <th title="Threes made-attempted">3PT</th>
              <th title="Two points for every made two, three for every made three: no free throws">FG pts</th>
              <th title="What those shots were worth before the result was known, from the shot-quality model">
                Expected
              </th>
              {boxed && <th title="Free throws made-attempted">FT</th>}
              {boxed && <th title="Free throw percentage">FT%</th>}
              {boxed && <th title="Points, free throws included">PTS</th>}
              {paced && <th title="Points per possession: points over shots, turnovers and trips to the line, less offensive rebounds">PPP</th>}
            </tr>
          </thead>
          <tbody>
            {games.map((g) => {
              const points = 2 * (g.fgm - g.threeM) + 3 * g.threeM;
              return (
                <tr key={g.id} className={g.id === selected ? "is-open" : undefined}>
                  <td>
                    <button
                      type="button"
                      className="game-log-open"
                      aria-pressed={g.id === selected}
                      title="Open this game's shot chart"
                      onClick={() => onPick(g.id)}
                    >
                      {g.date}
                    </button>
                  </td>
                  <td className="game-log-opp">
                    {g.home === false ? "at " : "vs "}
                    {g.opponentHref ? <Link href={g.opponentHref}>{g.opponent}</Link> : g.opponent}
                  </td>
                  <td className={g.result?.startsWith("W") ? "game-log-w" : "game-log-l"}>{g.result ?? ""}</td>
                  <td className="num">
                    {g.fgm}/{g.fga}
                  </td>
                  <td className="num">{pct(g.fgm, g.fga)}</td>
                  <td className="num">
                    {g.threeM}/{g.threeA}
                  </td>
                  <td className="num">{points}</td>
                  <td className="num">{g.expected.toFixed(1)}</td>
                  {boxed && <td className="num">{g.fta === null ? "" : `${g.ftm}/${g.fta}`}</td>}
                  {boxed && <td className="num">{g.fta ? pct(g.ftm ?? 0, g.fta) : g.fta === 0 ? "–" : ""}</td>}
                  {boxed && <td className="num">{g.points ?? ""}</td>}
                  {paced && (
                    <td className="num">{g.possessions && g.points !== null ? (g.points / g.possessions).toFixed(2) : ""}</td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="accuracy-note">
        {mode === "player"
          ? "This player's shots in each game he took one. "
          : side === "defense"
            ? "Shots this team allowed in each game. "
            : "Shots this team took in each game. "}
        FG pts is the points from field goals alone; Expected is what those same shots are worth on
        average, so a gap between the two is shot making, hot or cold.
        {boxed && " Free throws and points come from the box score and sit outside both."} Pick a date to open that
        game&rsquo;s shot chart.
      </p>
    </section>
  );
}

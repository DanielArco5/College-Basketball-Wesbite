import {
  PLAY_LABEL,
  PLAY_TYPES,
  TRIP_KINDS,
  TRIP_LABEL,
  type Ending,
  type PlayType,
  type Tally,
  type Trips,
} from "@/lib/efficiency";

/** One season of efficiency numbers for a player, or one side of a team. */
export type EffView = {
  /** Points per possession (a player's: per possession he used). */
  ppp: number | null;
  leaguePpp: number | null;
  possessions: number;
  points: number;
  ftm: number;
  fta: number;
  leagueFtPct: number | null;
  turnovers: number;
  leagueToRate: number | null;
  /** How the free-throw trips were arrived at. */
  ftSource: "counted" | "league" | "estimate";
  ftRate: number;
  endings: Ending[];
  trips: Trips | null;
  plays: Record<PlayType, Tally>;
  leaguePlays: Record<PlayType, Tally>;
  /** Made shots with an assist, out of the made shots on record. */
  assisted: number;
  shotMakes: number;
};

const pct = (n: number, d: number, places = 1) => (d ? `${((100 * n) / d).toFixed(places)}%` : "–");
const whole = (v: number) => Math.round(v).toLocaleString("en-US");

/**
 * Free throws and points per possession, beside the shot chart rather
 * than in it: free throws have no place on the floor, and none of this
 * touches FG% or the shot-quality rating.
 */
export default function Efficiency({
  eff,
  mode,
  side,
  seasonLabel,
}: {
  eff: EffView;
  mode: "player" | "team";
  side: "offense" | "defense";
  seasonLabel: string;
}) {
  if (!eff.possessions) return null;
  const who = mode === "player" ? "he used" : side === "defense" ? "by opponents" : "";
  const toRate = (100 * eff.turnovers) / eff.possessions;
  const vs = (mine: number | null, league: number | null, places: number, unit = "") =>
    mine == null || league == null ? "" : `D1 ${league.toFixed(places)}${unit}`;
  const ended = eff.endings.filter((e) => e.count !== null).reduce((n, e) => n + (e.count ?? 0), 0);
  const shots = PLAY_TYPES.reduce((n, t) => n + eff.plays[t][0], 0);

  return (
    <section className="eff" aria-label="Efficiency">
      <p className="box-head">
        <strong>
          {seasonLabel} {side === "defense" ? "efficiency allowed" : "efficiency"}
        </strong>{" "}
        · {whole(eff.possessions)} possessions {who}
      </p>
      <div className="box-grid">
        <div className="box-stat">
          <span className="box-label">{mode === "player" ? "Pts per possession used" : "Pts per possession"}</span>
          <span className="box-value">{eff.ppp == null ? "–" : eff.ppp.toFixed(2)}</span>
          <span className="box-sub">{vs(eff.ppp, eff.leaguePpp, 2)}</span>
        </div>
        <div className="box-stat">
          <span className="box-label">FT%</span>
          <span className="box-value">{pct(eff.ftm, eff.fta)}</span>
          <span className="box-sub">
            {eff.ftm}/{eff.fta}
            {eff.leagueFtPct != null && ` · D1 ${(100 * eff.leagueFtPct).toFixed(1)}%`}
          </span>
        </div>
        <div className="box-stat">
          <span className="box-label">Turnover rate</span>
          <span className="box-value">{toRate.toFixed(1)}%</span>
          <span className="box-sub">of possessions{eff.leagueToRate != null && ` · D1 ${eff.leagueToRate.toFixed(1)}%`}</span>
        </div>
        {eff.shotMakes > 0 && (
          <div className="box-stat">
            <span className="box-label">Assisted</span>
            <span className="box-value">{pct(eff.assisted, eff.shotMakes, 0)}</span>
            <span className="box-sub">of made shots</span>
          </div>
        )}
      </div>

      <div className="eff-tables">
        <div className="breakdown">
          <table>
            <thead>
              <tr>
                <th>How possessions end</th>
                <th>Share</th>
                <th title="Points scored on possessions that ended this way">Points</th>
                <th title="Points per possession that ended this way">Each</th>
              </tr>
            </thead>
            <tbody>
              {eff.endings.map((e) => (
                <tr key={e.key} className={e.count === null ? "sub" : undefined}>
                  <td>{e.label}</td>
                  <td className="num">{e.count === null ? "–" : pct(e.count, ended)}</td>
                  <td className="num">{whole(e.points)}</td>
                  <td className="num">{e.count ? (e.points / e.count).toFixed(2) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="breakdown">
          {eff.trips && (
            <table>
              <thead>
                <tr>
                  <th>Free-throw trips</th>
                  <th>Trips</th>
                  <th>FT%</th>
                  <th title="Points per trip">Each</th>
                </tr>
              </thead>
              <tbody>
                {TRIP_KINDS.filter((k) => eff.trips![k][0] > 0).map((k) => {
                  const [trips, shots, made] = eff.trips![k];
                  return (
                    <tr key={k}>
                      <td>{TRIP_LABEL[k]}</td>
                      <td className="num">{trips}</td>
                      <td className="num">{pct(made, shots)}</td>
                      <td className="num">{(made / trips).toFixed(2)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {shots > 0 && (
            <table className={eff.trips ? "eff-second" : undefined}>
              <thead>
                <tr>
                  <th>Kind of shot</th>
                  <th>Shots</th>
                  <th>FG%</th>
                  <th title="Points per shot, with the Division I figure beside it">Pts/shot</th>
                </tr>
              </thead>
              <tbody>
                {PLAY_TYPES.map((t) => {
                  const [att, made, points] = eff.plays[t];
                  const [la, , lp] = eff.leaguePlays[t];
                  return (
                    <tr key={t}>
                      <td>{PLAY_LABEL[t]}</td>
                      <td className="num">{att}</td>
                      <td className="num">{pct(made, att)}</td>
                      <td className="num">
                        {att ? (points / att).toFixed(2) : "–"}
                        {la > 0 && <span className="eff-vs"> D1 {(lp / la).toFixed(2)}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <p className="accuracy-note">
        {mode === "player"
          ? "Possessions used are his shots, turnovers and trips to the line. "
          : "Possessions are shots plus turnovers plus trips to the line, less offensive rebounds, which carry the same possession on. "}
        {eff.ftSource === "counted"
          ? "Trips are counted from the play-by-play; an and-one belongs to the basket before it, so it adds points but no possession. "
          : eff.ftSource === "league"
            ? `Too few of these free throws are on record to count trips, so ${(100 * eff.ftRate).toFixed(0)}% of attempts, the Division I rate, are taken as a possession each. `
            : `Trips aren't recorded for this season, so ${(100 * eff.ftRate).toFixed(0)}% of free throw attempts are taken as a possession each: an estimate. `}
        A putback is a tip-in or a shot within a few seconds of the same team&rsquo;s miss; a quick shot
        comes within a few seconds of the other team&rsquo;s shot. Free throws are not part of FG%,
        points per shot or the shot-quality rating.
      </p>
    </section>
  );
}

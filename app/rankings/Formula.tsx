import Link from "@/app/Link";
import TeamBadge from "@/app/TeamBadge";
import type { Formula, RankedRow, Ranking } from "@/lib/rankings";
import { IdentityBadge, LastGame, Move, NextGame, signed, Stat, teamColor, Trend, where } from "./bits";

/**
 * Our 2026-27 ranking, built daily by scripts/project-2027.ts, with hand
 * picks from top25_overrides applied by lib/rankings.ts. The method text
 * below describes that script; keep the two in step.
 */

// final_games is missing from snapshots made before results moved the score.
type InSeason = { source: string; fetched: string; results_fetched?: string; final_games?: number; max_games: number };



export function FormulaRanking({ ranking, limit }: { ranking: Ranking; limit?: number }) {
  const { formula } = ranking;
  const RANKED = formula.params.RANKED;
  const top = ranking.rows.slice(0, limit ?? RANKED);
  const honorable = limit ? [] : ranking.rows.slice(RANKED);

  // null in the preseason file, so the JSON import can't infer its shape.
  const live = formula.in_season as InSeason | null;
  return (
    <>
      <p className="rank-stage">
        {live && formula.stage === "in-season" ? (
          <>
            Live: {(live.final_games ?? 0).toLocaleString()} games played so far, up to{" "}
            {live.max_games} per team. Only finished games count, and the preseason picture
            fades a little with each one. Updated whenever the site is rebuilt.
          </>
        ) : (
          <>
            Preseason projection. Real 2026&ndash;27 numbers start counting
            after tip-off on November 2.
          </>
        )}
      </p>

      {!limit && <Movers rows={ranking.rows.slice(0, 50)} />}

      <div className="ratings-scroll">
        <table className="ratings rank-top">
          <thead>
            <tr>
              <th scope="col" className="num">#</th>
              <th scope="col">Team</th>
              <th
                scope="col"
                className="num is-sorted"
                title="Points per 100 possessions better than an average D1 team, on a neutral floor"
              >
                Rating
              </th>
              <th scope="col" title="Rank over the season">Trend</th>
              <th scope="col">Last game</th>
              <th scope="col">Next</th>
              <th scope="col" className="num" title="Points per 100 possessions, adjusted for the defenses faced">Off</th>
              <th scope="col" className="num" title="Points allowed per 100 possessions, adjusted for the offenses faced">Def</th>
            </tr>
          </thead>
          <tbody>
            {top.map((r) => (
              <tr key={r.team_id} style={teamColor(r.color)}>
                <td className="num ratings-rk">
                  <span className="rank-rk">{r.rk}</span>
                  {!r.stub && <Move now={r.rk} before={r.prev_rk} />}
                </td>
                <td className="rank-team" data-sort-value={r.school}>
                  <TeamBadge school={r.school} color={r.color} />
                  <TeamLink row={r} />
                  <span className="ratings-team-conf">
                    {!r.stub && r.games > 0 && r.wins !== undefined && `${r.wins}-${r.losses} · `}
                    {r.conference}
                    {r.identity && <IdentityBadge label={r.identity} />}
                    {r.pinned && <PickBadge row={r} />}
                    {r.adjustment && <AdjustBadge adjustment={r.adjustment} />}
                  </span>
                  {r.transfers_in.length > 0 && (
                    <span
                      className="ratings-adds-line"
                      title={`Adds ${r.transfers_in.map((t) => `${t.name} (${t.from})`).join(", ")}`}
                    >
                      Adds {r.transfers_in.map((t) => `${t.name} (${t.from})`).join(", ")}
                    </span>
                  )}
                </td>
                {r.stub ? (
                  // Pinned from outside the formula's ratings: nothing to show.
                  <td className="num ratings-src" colSpan={6}>
                    Not rated by the formula
                  </td>
                ) : (
                  <>
                    <td className="num rank-rating">{signed(r.rating ?? 0, 1)}</td>
                    <td>
                      <Trend ranks={r.trend ?? []} />
                    </td>
                    <td className="rank-game">
                      <LastGame game={r.last_game} />
                    </td>
                    <td className="rank-game">
                      <NextGame game={r.next_game} />
                    </td>
                    <td className="num"><Stat value={r.off_eff.toFixed(1)} rank={r.ranks.offense} /></td>
                    <td className="num"><Stat value={r.def_eff.toFixed(1)} rank={r.ranks.defense} /></td>
                  </>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {honorable.length > 0 && (
        <section className="rank-honorable">
          <h2>Honorable mentions</h2>
          <ol start={RANKED + 1}>
            {honorable.map((r) => (
              <li key={r.team_id}>
                <TeamLink row={r} />{" "}
                {!r.stub && <span className="rank-asof">{signed(r.rating ?? 0, 1)}</span>}
                {!r.stub && <Move now={r.rk} before={r.prev_rk} />}
                {r.identity && <IdentityBadge label={r.identity} />}
                {r.pinned && <PickBadge row={r} />}
              </li>
            ))}
          </ol>
        </section>
      )}

      <p className="rank-note">
        Rating is how many points per 100 possessions better than an average Division I team
        a team is, on a neutral floor: +20 would beat an average team by about 14 in a
        70-possession game. Arrows show the change since yesterday. Off and Def are
        2026&ndash;27 numbers once a team has played, with its national rank underneath.
        {ranking.rows.some((r) => r.incomplete) && (
          <>
            {" "}
            <span className="rank-flag">*</span> Roster may be missing
            newcomers, so the projection leans on last season&rsquo;s team
            more than it should.
          </>
        )}
      </p>
    </>
  );
}

/** Biggest risers and fallers among the top 50 since yesterday. */
function Movers({ rows }: { rows: RankedRow[] }) {
  const moved = rows
    .filter((r) => !r.stub && r.prev_rk)
    .map((r) => ({ r, d: r.prev_rk! - r.rk }))
    .filter((m) => m.d !== 0);
  if (!moved.length) return null;
  const up = [...moved].sort((a, b) => b.d - a.d).filter((m) => m.d > 0).slice(0, 3);
  const down = [...moved].sort((a, b) => a.d - b.d).filter((m) => m.d < 0).slice(0, 3);
  const item = ({ r, d }: { r: RankedRow; d: number }) => (
    <li key={r.team_id} style={teamColor(r.color)}>
      <Link href={`/team/${r.team_id}`}>{r.school}</Link>
      <span className={`rank-move ${d > 0 ? "is-up" : "is-down"}`}>
        {d > 0 ? "▲" : "▼"}
        {Math.abs(d)}
      </span>
      <span className="rank-sub">
        No. {r.prev_rk} &rarr; {r.rk}
        {r.last_game && ` · ${r.last_game.won ? "W" : "L"} ${r.last_game.score} ${where(r.last_game.site)} ${r.last_game.opponent}`}
      </span>
    </li>
  );
  return (
    <section className="rank-movers" aria-label="Biggest movers since yesterday">
      {up.length > 0 && (
        <div>
          <h2>Rising</h2>
          <ul>{up.map(item)}</ul>
        </div>
      )}
      {down.length > 0 && (
        <div>
          <h2>Falling</h2>
          <ul>{down.map(item)}</ul>
        </div>
      )}
    </section>
  );
}

/** Our call on the preseason rating; the reason is in the tooltip. */
function AdjustBadge({ adjustment }: { adjustment: { points: number; why: string } }) {
  return (
    <span className="rank-badge is-adjust" title={`${adjustment.why}. ${signed(adjustment.points, 1)} rating points.`}>
      Our call {signed(adjustment.points, 1)}
    </span>
  );
}

/** Placed by hand. The formula's own spot stays visible next to it. */
function PickBadge({ row }: { row: RankedRow }) {
  return (
    <span className="rank-badge is-pick" title={row.note ?? "Placed by hand"}>
      Our pick{row.formula_rk ? ` · formula #${row.formula_rk}` : ""}
    </span>
  );
}

function TeamLink({ row }: { row: RankedRow }) {
  return (
    <>
      <Link href={`/team/${row.team_id}`}>{row.school}</Link>
      {row.incomplete && (
        <span className="rank-flag" title="Roster may be missing newcomers">
          *
        </span>
      )}
    </>
  );
}

type ModelInfo = {
  games: number;
  home_edge: number;
  prior_games: number;
  /** Share of its pull roster continuity loses with each game played. */
  continuity_fade?: number;
  /** The most the record can count, as a share of the rating. */
  results_share?: number;
  results_games?: number;
  /** How steeply a win's credit grows with the opponent's quality. */
  quality_curve?: number;
  /** How much a win or a loss counts by where it was played. */
  site_weight?: { win: Record<"home" | "neutral" | "road", number>; loss: Record<"home" | "neutral" | "road", number> };
  cv_error: number;
  cv_previous: number;
  cv_baseline: number;
  factors: { key: string; label: string; group: string; weight: number }[];
};

/** What each factor is, in a line. Keys are the model's (scripts/project-2027.ts). */
const FACTOR_NOTES: Record<string, string> = {
  proj_net: "Every returning player and transfer, followed to this roster and measured by what he did last season",
  last_net: "How the team itself played last season, per 100 possessions, adjusted for its schedule",
  last_win: "Last season's win percentage",
  conference: "How good the rest of its conference was",
  recruits: "The incoming freshman class, by national recruiting rank",
  consensus: "Where KenPom, Torvik and ESPN had the team before the season",
  experience: "Division I minutes its rotation had played before this season, weighted by who is playing now",
  height: "Average height on the floor, weighted by minutes",
  continuity: "Share of this season's minutes going to players who were here last season",
  margin: "Points per 100 possessions better than its opponents",
  turnovers: "Turnovers forced minus turnovers committed, per 100 possessions",
  rebounding: "Its offensive rebounding rate minus its opponents'",
  free_throws: "How often it gets to the line compared with its opponents",
  sq_off_looks: "The value of the shots it gets, before they go in or not",
  sq_off_makes: "Points it scores beyond what those shots were worth",
  sq_def_looks: "How poor the shots are that it allows",
  sq_def_makes: "How far below expected its opponents shoot",
};

/** A factor's pull on the rating, drawn rather than quoted. */
function Pull({ weight, max }: { weight: number; max: number }) {
  const share = max > 0 ? Math.min(Math.abs(weight) / max, 1) : 0;
  const size = share > 0.66 ? "Large" : share > 0.33 ? "Medium" : share > 0.08 ? "Small" : "Almost none";
  return (
    <span className="rank-pull" title={`${size}${weight < 0 && share > 0.08 ? ", and it counts against a team" : ""}`}>
      <span className={weight < 0 ? "is-against" : ""} style={{ width: `${Math.max(3, Math.round(share * 100))}%` }} />
    </span>
  );
}

function FactorTable({ title, rows, max }: { title: string; rows: ModelInfo["factors"]; max: number }) {
  return (
    <table className="rank-weights">
      <thead>
        <tr>
          <th scope="col">{title}</th>
          <th scope="col">What it measures</th>
          <th scope="col">Pull on the rating</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((f) => (
          <tr key={f.key}>
            <td>{f.label}</td>
            <td>{FACTOR_NOTES[f.key] ?? ""}</td>
            <td>
              <Pull weight={f.weight} max={max} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function FormulaMethod({ formula }: { formula: Formula }) {
  const RANKED = formula.params.RANKED;
  const X = formula.external;
  const p = formula.params;
  // null before enough games exist to fit the weights.
  const m = formula.model as ModelInfo | null;
  const known = m?.factors.filter((f) => f.group === "preseason" || f.group === "roster") ?? [];
  const shown = m?.factors.filter((f) => f.group !== "preseason" && f.group !== "roster") ?? [];
  const max = Math.max(0, ...(m?.factors ?? []).map((f) => Math.abs(f.weight)));
  const better = m && m.cv_previous > 0 ? Math.round((100 * (m.cv_previous - m.cv_error)) / m.cv_previous) : 0;
  return (
    <section className="rank-method">
      <h2>How our formula works</h2>
      <p>
        Two parts. The first is a model of how good each team is. Every team is described by{" "}
        {m ? m.factors.length : "a set of"} factors: what was known about it before the season,
        who is on the floor, and what its games have shown, including our own{" "}
        <Link href="/shot-quality">shot quality</Link> ratings. How much each factor counts is not
        set by hand; it is whatever best predicts real games, worked out again from scratch every
        time the ranking is rebuilt. The second part is the record: who a team has actually
        beaten and lost to. A ranking should reward winning, so the record moves the model&rsquo;s
        rating up or down.
      </p>

      <h3>The rating</h3>
      <p>A team&rsquo;s rating is a weighted sum of its factors:</p>
      <code className="rank-eq">
        {"rating = trust x (sum of  w_k x known_k)  +  (sum of  v_j x shown_j)\n\ntrust = c / (c + games played)"}
      </code>
      <p>
        <strong>Known</strong> factors are fixed facts about a team: last season, the roster, its
        experience and size. Each is a standard score, how many standard deviations above or below
        the Division I average the team sits. <strong>Shown</strong> factors come from this
        season&rsquo;s games. The rating is in points per 100 possessions against an average team
        on a neutral floor, so the difference between two ratings is the expected margin between
        them.
      </p>
      <p>
        <strong>Trust</strong> is how the preseason picture fades. It is the weight a prior worth c
        games gets in a running average: all of it before a team has played, half once it has
        played c games, less every game after.
        {m && (
          <>
            {" "}
            The data currently puts c at {m.prior_games} games.
          </>
        )}
        {m?.continuity_fade ? (
          <>
            {" "}
            Roster continuity fades a second way as well: it gives up{" "}
            {(m.continuity_fade * 100).toFixed(1)}% of its pull with every game a team plays, since who
            came back matters a little less each time the group that is actually there has played
            together.
          </>
        ) : null}
      </p>

      {m ? (
        <>
          <h3>What goes in</h3>
          <p>
            The bars show how hard each factor pulls on the rating right now, for a team one
            standard deviation above average on it. They move as the season does.
          </p>
          <FactorTable title="Known beforehand" rows={known} max={max} />
          <FactorTable title="Shown in its games" rows={shown} max={max} />
          <p>
            Scoring margin can look oddly small next to the rest. That is the model saying it
            would sooner know how a margin was built than how big it was: shots, turnovers,
            rebounds and free throws add up to the margin, and some of those repeat from game to
            game much better than others.
          </p>
        </>
      ) : (
        <p>
          The weights are fitted once {p.MIN_MODEL_GAMES} games have been played. Until then the
          ranking is the preseason projection described below.
        </p>
      )}

      <h3>Measuring what a team has shown</h3>
      <p>
        A raw average punishes a hard schedule and trusts a small sample too much. So each
        in-season measure is solved for every team at once, with every game as one equation:
      </p>
      <code className="rank-eq">
        {"game value = h x home  +  level(home) - level(away)  +  noise\n\nminimise   sum of (game value - prediction)^2  +  k x sum of level^2"}
      </code>
      <p>
        The first line is the schedule adjustment: a team&rsquo;s level is whatever explains its
        games once each opponent&rsquo;s level is accounted for. The penalty in the second line is
        the sample-size correction: a team with n games keeps n / (n + k) of what its games show,
        and the rest is pulled to average. k is different for every measure and isn&rsquo;t picked
        by us; it is the value that best predicts games held out of the fit. Shot quality uses the
        same idea shot by shot (
        <Link href="/shot-quality/method">explained here</Link>).
      </p>
      <p>
        One blowout shouldn&rsquo;t count like three ordinary wins, so margins are capped at the
        level only one game in forty reaches this season. The home edge h is estimated from the
        games too{m ? <>; right now it is {m.home_edge.toFixed(1)} points per 100 possessions</> : null}.
      </p>

      <h3>Finding the weights</h3>
      <p>
        Each game played so far is predicted from what was known <em>before it tipped</em>: the
        known factors, and every in-season measure rebuilt from earlier games only. A game never
        helps predict itself. The weights are the ones that make those predictions closest:
      </p>
      <code className="rank-eq">
        {"minimise   sum over games of (margin - predicted margin)^2  +  p x (sum of w^2 + sum of v^2)"}
      </code>
      <p>
        This is ridge regression. The penalty p keeps any factor from earning a big weight on thin
        evidence, and factors that say nearly the same thing share the credit instead of fighting
        over it. Both p and c above are chosen by cross-validation: the games are split into five
        groups, each group is predicted by a fit that never saw it, and the values that predict
        best are kept.
      </p>

      {m && (
        <>
          <h3>Does it predict?</h3>
          <p>
            The test is the same held-out prediction, across all {m.games.toLocaleString("en-US")}{" "}
            games between Division I teams so far. The number is the typical miss, in points per
            100 possessions; lower is better.
          </p>
          <div className="rank-proof">
            <div>
              <strong>{m.cv_error.toFixed(1)}</strong>
              <span>This model</span>
            </div>
            <div>
              <strong>{m.cv_previous.toFixed(1)}</strong>
              <span>The formula it replaced: preseason rating plus scoring margin</span>
            </div>
            <div>
              <strong>{m.cv_baseline.toFixed(1)}</strong>
              <span>Knowing nothing but who is at home</span>
            </div>
          </div>
          <p>
            {better > 0
              ? `That is about ${better} percent closer than the formula it replaced. `
              : "So far that is no closer than the formula it replaced. "}
            Single games are noisy, so no rating gets near zero, and the gap is modest this early;
            the weights are refitted as games come in.
          </p>
        </>
      )}

      <h3>The record</h3>
      <p>
        A model built only to predict the next game has no reason to care who won the last one. A
        ranking does. So each team also gets credit for results, measured as wins above
        expectation:
      </p>
      <code className="rank-eq">
        {"wins above expectation = sum over its games of  (1 if won, 0 if lost) - P\n\nP = chance a borderline Top 25 team wins that game\n  = Phi( (borderline rating - opponent rating + home edge) / typical miss )"}
      </code>
      <p>
        Phi is the normal curve, and the ratings and the typical miss come from the model above.
        Beating a strong team on the road, a game a borderline team usually loses, earns nearly a
        full win. Beating a weak team at home earns almost nothing, and losing to one costs nearly
        a full win. A 4&ndash;4 team that the model still likes on paper is pulled down; an
        unbeaten team with good wins is pushed up.
      </p>
      {m?.quality_curve !== undefined && m.site_weight && (
        <>
          <p>
            Two things then shape that credit. Quality wins count on a curve: the better the
            opponent, the faster the credit grows, so one win over a top team is worth more than
            several over the middle of Division I. And where the game was played counts a second
            time, on top of the home edge inside P: a road win is worth more than the same win on a
            neutral floor and a home win less, while a home loss costs more and a road loss less.
          </p>
          <code className="rank-eq">
            {`credit for a win  = site x q x (1 + ${m.quality_curve} x q)      q = 1 - P
cost of a loss    = site x P

site, wins:    road ${m.site_weight.win.road}   neutral ${m.site_weight.win.neutral}   home ${m.site_weight.win.home}
site, losses:  home ${m.site_weight.loss.home}   neutral ${m.site_weight.loss.neutral}   road ${m.site_weight.loss.road}`}
          </code>
        </>
      )}
      <code className="rank-eq">
        {`final rating = (1 - s) x model rating  +  s x record rating\n\ns = share x games / (games + ${m?.results_games ?? 4})`}
      </code>
      <p>
        The record rating is wins above expectation put on the same scale as the model&rsquo;s
        ratings (same average, same spread). The share s grows with games played: a record of three
        games says little, a record of twenty says a lot.{" "}
        {m?.results_share
          ? `At most, the record is ${Math.round(100 * m.results_share)} percent of a team's rating. `
          : ""}
        That ceiling, how quickly the record reaches it, the quality curve and the site weights are
        the only numbers in the whole ranking that are our judgment and not a fit: how much winning should count is a question
        about what a ranking is for, and no data settles it.
      </p>

      <h3>The preseason inputs</h3>
      <ol>
        <li>
          <strong>Roster projection.</strong> Last season&rsquo;s box scores for every Division I
          team, adjusted for schedule, then carried onto this season&rsquo;s rosters player by
          player: each returning player and transfer brings his own scoring efficiency, rebounding,
          turnovers and shooting, weighted by minutes. Small samples are pulled toward average, and
          minutes nobody on the roster played last season are filled from the program&rsquo;s track
          record.
        </li>
        <li>
          <strong>Preseason consensus.</strong> The rank position, never the underlying ratings,
          from{" "}
          {X.sources.map((s, i) => (
            <span key={s.name}>
              {i > 0 && (i === X.sources.length - 1 ? " and " : ", ")}
              <a href={s.url} target="_blank" rel="noopener noreferrer">
                {s.name}
              </a>
            </span>
          ))}
          . It is one factor among the rest, with a fitted weight like any other, and it fades with
          the others as games are played.
        </li>
        <li>
          <strong>Our calls.</strong> Where we know something the numbers don&rsquo;t weigh enough,
          like a team that lost its top scorers, we move its starting point by a few rating points
          and tag it &ldquo;Our call&rdquo; with the reason. It fades by the same trust factor.
        </li>
        <li>
          <strong>Our picks.</strong> We can place a team by hand when we see something the numbers
          don&rsquo;t. Those teams are tagged &ldquo;Our pick&rdquo; with the spot the formula alone
          gave them, and everyone else keeps the formula&rsquo;s order around them. The top{" "}
          {RANKED} are ranked and the next {p.HONORABLE} are honorable mentions.
        </li>
      </ol>

      <h3>What it can&rsquo;t see</h3>
      <p>
        Freshmen, including
        five-stars, enter only through the recruiting factor and their program&rsquo;s track
        record until they have played. Coaching changes and injuries aren&rsquo;t modeled, except
        that players confirmed out for the season are removed. And the weights are learned from
        one season&rsquo;s games, so early on they lean on the preseason picture and can shift
        from week to week.
      </p>

      <h3>Where the numbers come from</h3>
      <p className="rank-note">
        The preseason projection uses 2025-26 team and player box-score
        totals and 2026-27 rosters from CollegeBasketballData, which compiles
        official box scores. In-season numbers come straight from{" "}
        <a href={formula.sources.in_season} target="_blank" rel="noopener noreferrer">
          NCAA.com&rsquo;s official team stats
        </a>
        ; checked against last season, they agree with the box scores on
        every stat used. We
        checked them against the conferences&rsquo; own published stats:
        turnover margins and three-point totals match the{" "}
        <a href={formula.sources.checks[0]} target="_blank" rel="noopener noreferrer">
          ACC
        </a>{" "}
        and{" "}
        <a href={formula.sources.checks[1]} target="_blank" rel="noopener noreferrer">
          Big East
        </a>{" "}
        figures. The roster source hasn&rsquo;t listed newcomers for many teams
        yet, so incoming transfers for the best-known teams were added from{" "}
        <a href={formula.sources.additions} target="_blank" rel="noopener noreferrer">
          ESPN&rsquo;s preseason breakdown
        </a>
        , using roster facts only. Last rebuilt{" "}
        {new Date(formula.generated_at).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
        })}
        .
      </p>
    </section>
  );
}

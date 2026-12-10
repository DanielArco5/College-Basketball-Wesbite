import Link from "@/app/Link";
import { FINISHED_SEASON, LIVE_SEASON, getQuality, seasonLabel } from "@/lib/static-data";
import { QualityHeader } from "../bits";
import "@/app/rankings/rankings.css";
import "../quality.css";
import { PLAYER_WEIGHTS } from "@/lib/shot-quality-build";

export const metadata = {
  title: "How shot quality works",
  description:
    "The math behind our shot-quality ratings: a logistic model for what each shot is worth, shrinkage for small samples, a schedule adjustment, and the tests that show it holds up.",
};

/** ".84" the way a correlation is usually written. */
const r = (v: number) => v.toFixed(2).replace(/^(-?)0\./, "$1.");

/** What each symbol in the equation above stands for. */
function Vars({ rows }: { rows: [symbol: string, meaning: React.ReactNode][] }) {
  return (
    <dl className="sq-vars" aria-label="What the symbols mean">
      {rows.map(([symbol, meaning]) => (
        <div key={symbol}>
          <dt>{symbol}</dt>
          <dd>{meaning}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The same step again, for a reader who skipped the equation. */
function Plain({ children }: { children: React.ReactNode }) {
  return (
    <p className="sq-plain">
      <strong>In plain terms:</strong> {children}
    </p>
  );
}

/**
 * The information section: every step from one shot to a rating, with
 * the formulas, and the tests behind them. The fitted coefficients are
 * deliberately not shown; the test results are read from the same file
 * the ratings come from, so this page can't drift from the numbers.
 */
export default function ShotQualityMethod() {
  const done = getQuality(FINISHED_SEASON);
  const live = getQuality(LIVE_SEASON);
  // The finished season is the fairer test: every team has a full schedule.
  const proof = done ?? live;
  const built = (live ?? done)?.generatedAt;

  return (
    <main id="main" className="rank">
      <QualityHeader active="method" title="How shot quality works">
        Every step from a single shot to a rating, with the math written out. Nothing here is a
        percentage we picked: each number is estimated from the shots themselves, and each step is
        tested.
      </QualityHeader>

      <section className="rank-method sq-method">
        <h2>The idea</h2>
        <p>
          Field goal percentage mixes two different things. One is the shot a team gets: a dunk, a
          corner three, a contested twenty-footer with the clock running out. The other is whether
          it goes in. The first is mostly the product of an offense and the defense in front of it.
          The second is partly skill and partly luck. A rating that can&rsquo;t tell them apart
          rewards a team for a hot week and punishes one for a cold one.
        </p>
        <p>
          So we separate them. Each shot gets a value before the result is known. Add the values up
          and you have the quality of the looks. Compare the points actually scored with that total
          and you have the shot making. The two always add back to points per shot, exactly; the
          rating only decides how much of each to believe.
        </p>

        <h2 style={{ marginTop: "2.5rem" }}>The short version, no math</h2>
        <p>
          Think of every shot as a bet. Before the ball leaves the hand you can already say how
          good a bet it is: a dunk is close to a sure thing, a wide-open layup is a good bet, a
          deep three with a hand in the face at the buzzer is a poor one. We look at every shot
          taken in Division I this season, hundreds of thousands of them, and work out how often
          each kind of shot goes in. That tells us what any single shot is worth, on average, at
          the moment it is taken.
        </p>
        <p>
          A simple example. Say a certain kind of two-point shot goes in half the time. Take it
          ten times and you would expect about ten points, so each attempt is worth one point,
          whether this particular one drops or rims out. A three that goes in a third of the time
          is worth the same one point. A layup that goes in most of the time is worth more than
          either.
        </p>
        <p>From there it is bookkeeping, in five steps:</p>
        <ol>
          <li>
            <strong>Price every shot.</strong> Give each shot its worth, based only on how and
            where it was taken, never on whether it went in.
          </li>
          <li>
            <strong>Add them up two ways.</strong> The average worth of a team&rsquo;s shots tells
            you how good its looks are. The points it actually scored, compared with that, tells
            you how well it shoots. A team can be good at one and bad at the other.
          </li>
          <li>
            <strong>Be skeptical of small numbers.</strong> A player who has made 6 of his first 8
            threes is probably not that good, and everyone knows it. So numbers built on few shots
            are nudged toward average, and the nudge shrinks as the shots pile up.
          </li>
          <li>
            <strong>Account for the opponent.</strong> Getting good looks against a great defense
            is more impressive than getting them against a poor one, so every team is graded
            against the defenses it actually faced, and every defense against the offenses it
            faced.
          </li>
          <li>
            <strong>Put it on a simple scale.</strong> Everything becomes a number from 0 to 100
            where 50 is an average Division I team, 60 is good, 70 is excellent, and 40 is poor.
          </li>
        </ol>
        <p>
          Why bother, when you could just look at shooting percentage? Because shooting percentage
          swings on luck. A team can do everything right, get a great look, and miss; another can
          heave up a bad shot and bank it in. Over a few games that noise is loud. The quality of
          the shots a team gets is much steadier from game to game than whether they fall, so it
          tells you more about how good the team really is, and it tells you sooner.
        </p>
        <p>
          The rest of this page is the same five steps with the math written out. Under each
          formula is a list of what every symbol means.
        </p>

        <h2 style={{ marginTop: "2.5rem" }}>The full version</h2>

        <h3>1. What one shot is worth</h3>
        <p>
          The chance a shot goes in comes from a logistic regression, the standard model for a
          yes-or-no outcome. Everything known about the shot is combined into one score, and the
          score is turned into a probability:
        </p>
        <code className="sq-eq">
          {"p = 1 / (1 + e^(-z))\n\nz = b0 + b_type + f(distance) + g(angle) + b_clock"}
        </code>
        <Vars
          rows={[
            ["p", "The chance the shot goes in, between 0 and 1."],
            ["z", "The shot's score: one number that sums up how easy or hard it is. Higher means easier. It can be any size, positive or negative."],
            ["e", "The mathematical constant, about 2.718. The first line squeezes any score z into a chance between 0 and 1."],
            ["b0", "The starting point: the score of a plain two-point jump shot before anything else is added."],
            ["b_type", "What is added or taken away for the kind of shot: a dunk, a layup, a tip-in or a three."],
            ["f(distance)", "What is added or taken away for how far from the rim the shot was taken. A curve, not a straight line."],
            ["g(angle)", "What is added or taken away for the angle to the basket, from straight on to along the baseline."],
            ["b_clock", "What is taken away when a jump shot is forced up in the last seconds of a half."],
          ]}
        />
        <Plain>
          every shot starts from a baseline and gets easier or harder depending on what kind of
          shot it is, how far out, from what angle, and whether the clock forced it. The result is
          the chance it goes in. The pieces that go into it:
        </Plain>
        <dl className="sq-terms">
          <div>
            <dt>Type</dt>
            <dd>
              Dunk, layup, tip-in or jump shot, as the official scorer logged it. Near the rim this
              matters more than the charted spot: a dunk and a jumper from the same four feet are
              not the same shot.
            </dd>
          </div>
          <div>
            <dt>Distance</dt>
            <dd>
              Feet from the center of the rim, for jump shots. It enters as a curve (distance, its
              square and its cube), because difficulty doesn&rsquo;t rise in a straight line. For
              threes it is depth behind the arc, so a shot from the line and one from the logo are
              valued differently. A layup is valued as a layup wherever it was charted: scorers
              mark them several feet apart from one arena to the next, for home and visiting
              teams alike, and reading that distance made a team&rsquo;s looks a measure of its
              home scorer. Dropping it made the Looks ratings hold up better from one half of a
              team&rsquo;s games to the other.
            </dd>
          </div>
          <div>
            <dt>Angle</dt>
            <dd>
              From straight on to level with the backboard, again as a curve, separately for twos
              and threes. This is what tells a corner three from one at the top of the key.
            </dd>
          </div>
          <div>
            <dt>Clock</dt>
            <dd>A jump shot in the final seconds of a half is usually forced, and is valued as one.</dd>
          </div>
          <div>
            <dt>No location</dt>
            <dd>
              Some games have no shot tracking. Those shots are still valued, by type alone, rather
              than thrown out.
            </dd>
          </div>
        </dl>
        <p>The value of the shot is that chance times what the shot pays:</p>
        <code className="sq-eq">{"value = p x points        (points is 2 or 3)"}</code>
        <Vars
          rows={[
            ["value", "What the shot is worth, in points, before anyone knows the result. Also called expected points."],
            ["p", "The chance it goes in, from the formula above."],
            ["points", "What the shot pays if it goes in: 2 or 3."],
          ]}
        />
        <Plain>a shot that goes in half the time and pays two points is worth one point.</Plain>
        <p>
          A logistic model is used instead of a table of percentages by zone for two reasons. A
          zone treats every shot inside it as the same, so a five-footer and a fourteen-footer in
          the lane get one number; a curve doesn&rsquo;t. And the effects combine: type, distance,
          angle and clock each move the same score, so a shot that is unusual in two ways at once
          is still valued sensibly even if few like it were ever taken.
        </p>
        <p>
          The coefficients (the b&rsquo;s and the curves) are not chosen. They are the values that
          make the season&rsquo;s actual results most likely, the maximum of the log-likelihood
        </p>
        <code className="sq-eq">{"L(b) = sum over shots of  [ y ln p + (1 - y) ln(1 - p) ]\n\n(y = 1 for a make, 0 for a miss)"}</code>
        <Vars
          rows={[
            ["L(b)", "The log-likelihood: a single score for how well a given set of coefficients explains what really happened. The best coefficients are the ones that make it as large as possible."],
            ["b", "All the coefficients together: b0, the ones for shot type and clock, and the ones that shape the distance and angle curves."],
            ["y", "What happened on one shot: 1 if it went in, 0 if it missed."],
            ["p", "The chance the model gave that shot of going in."],
            ["ln", "The natural logarithm. It rewards the model for giving high chances to shots that went in and low chances to shots that missed, and punishes confident mistakes heavily."],
          ]}
        />
        <p>found by Newton&rsquo;s method. Each pass solves</p>
        <code className="sq-eq">{"b  <-  b + (X'WX + kI)^-1  X'(y - p)\n\nW = diag( p (1 - p) )"}</code>
        <Vars
          rows={[
            ["b <- ...", "Replace the current coefficients with improved ones. Repeated until they stop changing."],
            ["X", "A table with one row per shot and one column per ingredient (type, distance, angle, clock)."],
            ["X'", "The same table turned on its side (its transpose), which is how the rows get added up."],
            ["y - p", "For each shot, what happened minus what the model expected: how wrong the model currently is."],
            ["W", "A weight for each shot, p x (1 - p). Shots the model is unsure about (near a coin flip) count most; near-certain ones count least."],
            ["diag( )", "Those weights laid out one per shot, so each shot gets its own."],
            ["k", "The size of the penalty that keeps a coefficient from running wild when few shots stand behind it."],
            ["I", "The identity matrix: it applies the penalty k to every coefficient equally."],
            ["^-1", "Matrix inverse: the step that solves for all the coefficients at once."],
          ]}
        />
        <Plain>
          the computer starts with a guess, checks how far off its predictions are on every shot of
          the season, corrects itself, and repeats until the corrections stop mattering. Nobody
          tells it that corner threes are good shots; it finds that in the results.
        </Plain>
        <p>
          where X holds one row per shot and k is a small penalty that keeps a rare kind of shot
          from producing a wild coefficient early in a season. It settles in a handful of passes.
          The model is refitted from scratch on every field goal of the season
          {proof && <> ({proof.shots.toLocaleString("en-US")} in {seasonLabel(proof.season)})</>} each
          time the site is rebuilt. We show what the model produces, not the fitted coefficients.
        </p>
        <p>
          Two things are left out on purpose. Who took the shot: the value is what the look is
          worth to an average Division I shooter, which is what makes it a measure of the look and
          not of the player. And whether it was assisted: scorers only record an assist when the
          shot goes in, so using it would hand the model the answer.
        </p>

        <h3>2. Looks and makes</h3>
        <p>For any player or team with n shots:</p>
        <code className="sq-eq">
          {"shot quality  Q = (1/n) x sum of value\nshot making   M = (1/n) x sum of (points scored - value)\n\nQ + M = points per shot"}
        </code>
        <Vars
          rows={[
            ["n", "The number of shots the player or team took (or, for a defense, allowed)."],
            ["value", "Each shot's worth, from step 1."],
            ["points scored", "What each shot actually produced: 0 for a miss, 2 or 3 for a make."],
            ["Q", "Shot quality: the average worth of the shots. Shown on the site as Looks."],
            ["M", "Shot making: the average points scored beyond what the shots were worth. Above zero means shooting better than the looks deserved. Shown as Makes."],
            ["Q + M", "Simply points per shot. Nothing is lost by splitting it in two."],
          ]}
        />
        <Plain>
          Q answers &ldquo;how good were the shots?&rdquo; and M answers &ldquo;how well did they
          shoot them?&rdquo; Add the two and you are back to plain points per shot.
        </Plain>
        <p>
          Q is what the shots were worth. M is what was scored beyond that. A team with a high Q is
          getting to the rim and to open threes; a team with a high M is hitting shots harder than
          the ones it is credited for.
        </p>

        <h3>3. Not believing small samples</h3>
        <p>
          Forty shots say less than four hundred. Every Q and M is pulled toward the Division I
          average by an amount that depends on how many shots stand behind it:
        </p>
        <code className="sq-eq">
          {"estimate = mean + (observed - mean) x  t^2 / (t^2 + s^2 / n)"}
        </code>
        <Vars
          rows={[
            ["estimate", "The number we actually use: our best guess at the true level."],
            ["observed", "The raw Q or M straight from the shots."],
            ["mean", "The Division I average for that number."],
            ["n", "How many shots the observed number is built on."],
            ["s^2", "How much a single shot bounces around (its variance). s^2 / n is the noise left in an average of n shots: more shots, less noise."],
            ["t^2", "How much teams (or players) truly differ from one another on this measure, once the noise is taken out."],
            ["t^2 / (t^2 + s^2 / n)", "The share of the raw number that is believed: close to 1 with many shots, close to 0 with few."],
          ]}
        />
        <Plain>
          the less evidence there is, the more a number is pulled back toward average. After ten
          shots almost nothing is believed; after a thousand almost everything is.
        </Plain>
        <p>
          Here s&sup2;/n is the noise in an average of n shots, and t&sup2; is how much teams (or
          players) truly differ. Neither is a setting. The noise is known from the model: for shot
          making, each shot is a weighted coin with known odds, so its variance is
          points&sup2; &times; p(1 &minus; p); for shot quality it is how much the values in the
          shot diet vary. And t&sup2; is measured: the spread actually observed across Division I,
          minus the part of that spread the noise alone would produce.
        </p>
        <p>
          The useful consequence is that the formula decides for itself what to trust. Where teams
          really do differ, t&sup2; is large and the numbers are left nearly alone. Where the
          differences are mostly luck, as with how well opponents happen to shoot, t&sup2; comes
          out small and everything is pulled in hard. This is empirical Bayes estimation, the same
          idea behind regressing a batting average to the mean.
        </p>

        <h3>4. Who they played</h3>
        <p>
          A team that has played three good defenses will have worse looks than one that
          hasn&rsquo;t, through no fault of its own. Every shot is treated as the sum of an
          offense and a defense:
        </p>
        <code className="sq-eq">{"observed = average + offense_i + defense_j + noise"}</code>
        <Vars
          rows={[
            ["observed", "What one shot showed: its worth (for Q) or its points beyond that worth (for M)."],
            ["average", "The Division I average for that number."],
            ["offense_i", "How much better or worse than average team i's offense is. The i just labels which team."],
            ["defense_j", "How much more or less than average team j's defense gives up. The j labels the opponent."],
            ["noise", "Everything else: the luck of one shot."],
          ]}
        />
        <p>and all the offenses and defenses in Division I are solved for together, by minimizing</p>
        <code className="sq-eq">
          {"sum of (observed - average - offense_i - defense_j)^2\n      + k_o x sum of offense_i^2  +  k_d x sum of defense_j^2\n\nwith  k = s^2 / t^2"}
        </code>
        <Vars
          rows={[
            ["first line", "How far the model's explanation is from what happened, squared and added over every shot. Smaller is a better fit."],
            ["k_o, k_d", "Penalties on the offense and defense numbers. They pull every team toward average unless its shots give a reason not to."],
            ["s^2, t^2", "The same noise and true spread as in step 3, which is why this does step 3's job at the same time."],
          ]}
        />
        <Plain>
          instead of grading each team alone, all of them are graded together, like untangling a
          schedule: if your opponents&rsquo; defenses were tough, your looks get extra credit, and
          if they were soft, less.
        </Plain>
        <p>
          This is ridge regression, and with the penalty set to that ratio it is the same
          shrinkage as step 3, so schedule and sample size are handled in one consistent estimate
          instead of two corrections stacked on each other. It is solved by coordinate descent:
          each team&rsquo;s number is recomputed from its shots with its opponents&rsquo; current
          numbers removed, again and again, until nothing moves. It is done once for Q and once
          for M. Players get the same treatment: each shot is compared with what that look is
          worth against that particular defense.
        </p>

        <h3>5. The 0 to 100 scale</h3>
        <code className="sq-eq">{"rating = 50 + 10 x (value - Division I mean) / (Division I standard deviation)"}</code>
        <Vars
          rows={[
            ["rating", "The 0 to 100 number shown on the site."],
            ["value", "The team's or player's number from the steps above, in points per shot."],
            ["Division I mean", "The average of that number across Division I."],
            ["standard deviation", "The typical distance between a team and that average: a measure of how spread out teams are."],
            ["50, 10", "Where the scale is centered, and how many rating points one standard deviation is worth."],
          ]}
        />
        <Plain>
          50 is average. About two teams in three land between 40 and 60, and only a handful get
          past 70 or below 30.
        </Plain>
        <p>
          So 50 is average, 60 is one standard deviation better, 70 is two. An offense is scored
          on Q + M, the points per shot it is good for. A defense is scored on the same thing for
          shots allowed, with the scale flipped so that higher is always better. A team&rsquo;s
          overall rating is its offense minus what its defense allows, put on the same scale.
        </p>
        <p>
          A player&rsquo;s rating is not his points per shot. Scored that way, the top of Division
          I is big men who only dunk: the easiest shots are worth the most, and nothing asks how
          many he takes or who made them possible. So a player&rsquo;s rating puts four things
          together, each on the same 0 to 100 scale:
        </p>
        <code className="sq-eq">
          {`player rating = ${PLAYER_WEIGHTS.making} x Makes + ${PLAYER_WEIGHTS.volume} x Volume + ${PLAYER_WEIGHTS.quality} x Looks + ${PLAYER_WEIGHTS.creation} x Creates`}
        </code>
        <Vars
          rows={[
            ["Makes", "M: points scored beyond what his shots were worth. What he does with a shot counts most."],
            ["Volume", "His shots per game his team has played, on a square-root scale. A scorer who carries an offense faces the defense's attention on every one."],
            ["Looks", "Q: how good his shots are. It still counts, but less: a big man's looks are mostly made for him."],
            ["Creates", "The share of his makes nobody assisted, pulled toward the Division I share while he has few makes."],
          ]}
        />
        <Plain>
          these four weights are our judgment, not something fitted: there is no result to test
          &ldquo;best shooter&rdquo; against. Each part is shown in its own column so you can
          sort by the one you care about.
        </Plain>
        <p>There is also a total, because a rating says nothing about how many points it was worth:</p>
        <code className="sq-eq">{"points added = n x (Q + M - Division I average points per shot)"}</code>
        <Vars
          rows={[
            ["points added", "How many more points the player produced than an average shooter would have on the same number of shots."],
            ["n", "His shots."],
            ["Q + M", "The points per shot he is good for, after steps 3 and 4."],
          ]}
        />
        <Plain>
          a player who is a little better than average on a lot of shots can add more points than
          one who is brilliant on a few.
        </Plain>

        <h2 style={{ marginTop: "3rem" }}>Why trust it</h2>
        {proof ? (
          <>
            <p>
              A model can describe the past perfectly and still be useless. Two tests check that
              this one isn&rsquo;t, both run on {seasonLabel(proof.season)} every time the numbers
              are rebuilt.
            </p>
            <h3>It predicts games it never saw</h3>
            <p>
              The model is fitted on half the games and asked to value every shot in the other
              half ({proof.checks.holdoutShots.toLocaleString("en-US")} of them). Those shots are
              sorted from the hardest to the easiest and cut into ten equal groups. In each group,
              the share the model expected to go in is compared with the share that did.
            </p>
            <div className="sq-proof">
              <div>
                <strong>{proof.checks.calibrationGap.toFixed(1)} pts</strong>
                <span>
                  The largest miss in any of the ten groups, in percentage points. When the model
                  says a kind of shot goes in a certain share of the time, it does.
                </span>
              </div>
            </div>
            <h3>The split is real</h3>
            <p>
              Each team&rsquo;s games are divided into two halves, and the team is rated on each
              half separately ({proof.checks.splitTeams} teams). If a number measures something a
              team actually does, the two halves should agree. The correlation between them, where
              1 is perfect agreement and 0 is none:
            </p>
            <div className="sq-proof">
              <div>
                <strong>{r(proof.checks.splitHalf.offQuality)}</strong>
                <span>Offense, quality of looks</span>
              </div>
              <div>
                <strong>{r(proof.checks.splitHalf.offMaking)}</strong>
                <span>Offense, shot making</span>
              </div>
              <div>
                <strong>{r(proof.checks.splitHalf.defQuality)}</strong>
                <span>Defense, quality of looks allowed</span>
              </div>
              <div>
                <strong>{r(proof.checks.splitHalf.defMaking)}</strong>
                <span>Defense, makes allowed</span>
              </div>
            </div>
            <p>
              The shots a team gets, and the shots it gives up, repeat from one half of the season
              to the other far more than whether they go in. That is the case for valuing the look
              and not just the result, and it is why step 3 pulls shot making toward average
              harder than shot quality: the formula found the same thing on its own.
            </p>
            {live && done && (
              <p>
                The same tests on {seasonLabel(live.season)} so far give{" "}
                {live.checks.calibrationGap.toFixed(1)} points and{" "}
                {r(live.checks.splitHalf.offQuality)}, {r(live.checks.splitHalf.offMaking)},{" "}
                {r(live.checks.splitHalf.defQuality)} and {r(live.checks.splitHalf.defMaking)}.
                They are looser because each half is only a few games; they tighten as the season
                goes on, and the ratings lean on the Division I average more in the meantime.
              </p>
            )}
          </>
        ) : (
          <p>The tests appear here once a season of shots has been rated.</p>
        )}

        <h3>What it can&rsquo;t see</h3>
        <ul>
          <li>
            <strong>The defender.</strong> Play-by-play doesn&rsquo;t record how closely a shot was
            contested. An open three and a guarded one from the same spot get the same value; the
            difference shows up in shot making instead.
          </li>
          <li>
            <strong>The shot clock.</strong> Only the end of a half is known, not a possession
            running out.
          </li>
          <li>
            <strong>Free throws and turnovers.</strong> A drive that draws a foul isn&rsquo;t a
            field goal attempt, so teams that live at the line are underrated here. This is a
            rating of shots, not of whole offenses; the <Link href="/rankings">Top 25</Link> is the
            rating of teams.
          </li>
          <li>
            <strong>Exact spots near the rim.</strong> Locations are recorded courtside and are
            good to about a foot, less near the basket. That is why the type of shot, not the
            charted spot, does most of the work in close.
          </li>
          <li>
            <strong>Early in a season,</strong> every rating sits closer to 50 than it will in
            March. That is step 3 working, not a flaw.
          </li>
        </ul>

        <h3>Where the numbers come from</h3>
        <p className="rank-note" style={{ marginTop: 0 }}>
          Shot records are from CollegeBasketballData&rsquo;s play-by-play, the same source as the{" "}
          <Link href="/shot-chart">shot charts</Link>. The model is fitted on every field goal of a
          season; ratings count games between two Division I teams only
          {live && (
            <>
              {" "}
              ({live.rated.toLocaleString("en-US")} shots in {seasonLabel(live.season)} so far)
            </>
          )}
          . Each season is modeled on its own.
          {built && (
            <>
              {" "}
              Last rebuilt{" "}
              {new Date(built).toLocaleDateString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                timeZone: "America/New_York",
              })}
              .
            </>
          )}
        </p>
      </section>
    </main>
  );
}

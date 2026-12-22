import type { CSSProperties } from "react";
import Link from "@/app/Link";
import TeamBadge from "@/app/TeamBadge";
import { getArticles } from "@/lib/editorial";
import { getRanking, type Ranking } from "@/lib/rankings";
import { FINISHED_SEASON, LIVE_SEASON, getCharted, getMeta, getQuality, getTeams } from "@/lib/static-data";
import LegacyRedirect from "./LegacyRedirect";
import { FormulaMethod, FormulaRanking } from "./rankings/Formula";
import { AllTeamsSection, ConferencesSection } from "./rankings/sections";
import { LogoMark } from "./Logo";
import "./home.css";
import "./rankings/rankings.css";

/**
 * One tab per section. Tabs are links, not client state: each has its own
 * path (/top25, /all, ...), so a tab can be bookmarked or shared and the
 * back button behaves. app/page.tsx renders the overview and
 * app/[tab]/page.tsx the rest.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "top25", label: "Top 25" },
  { key: "all", label: "All teams" },
  { key: "conferences", label: "Conferences" },
  { key: "shots", label: "Shot charts" },
  { key: "method", label: "How it works" },
] as const;

export type TabKey = (typeof TABS)[number]["key"];

export default async function HomeView({ tab }: { tab: TabKey }) {
  const ranking = await getRanking();
  const { formula } = ranking;

  // Counts sit in the header on every tab: every shot charted in both
  // seasons, recounted at each export. Without an export the line is
  // hidden rather than showing zeros.
  const counts = getCharted();

  return (
    <main id="main" className="home">
      {/* Old links to a tab came as /?tab=top25. */}
      {tab === "overview" && <LegacyRedirect from="home" />}
      {tab === "overview" ? (
        <HomeHero ranking={ranking} counts={counts} />
      ) : (
        <header className="home-hero is-compact">
          <span className="home-kicker">
            {formula.stage === "in-season" ? "2026–27 season" : "2026–27 preseason"}
          </span>
          <h1>The teams that work for every possession.</h1>
        </header>
      )}

      <nav className="home-tabs" aria-label="Home sections">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.key === "overview" ? "/" : `/${t.key}`}
            className={tab === t.key ? "is-active" : ""}
            aria-current={tab === t.key ? "page" : undefined}
            scroll={false}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      <div className="home-panel">
        {tab === "overview" && <Overview ranking={ranking} />}
        {tab === "top25" && <Top25 ranking={ranking} />}
        {tab === "all" && (
          <section>
            <h2 className="home-h2">All {formula.teams_rated} teams, 2026-27</h2>
            <p className="home-intro">
              Every Division I team, rated by the same model as the Top 25.
              Arrows show the change since yesterday; the small number under a
              stat is that team&rsquo;s national rank.
            </p>
            <AllTeamsSection formula={formula} />
          </section>
        )}
        {tab === "conferences" && (
          <section>
            <h2 className="home-h2">Conferences, 2026-27</h2>
            <p className="home-intro">
              Each league by conference record once league play starts, by our
              rating until then. Strongest leagues first.
            </p>
            <ConferencesSection formula={formula} />
          </section>
        )}
        {tab === "shots" && <ShotCharts />}
        {tab === "method" && <Method ranking={ranking} />}
      </div>

    </main>
  );
}

// ── Hero ──────────────────────────────────────────────────────────────

type Counts = { shots: number; games: number; players: number };

function rating(t: Ranking["rows"][number]) {
  const r = t.rating ?? 0;
  return `${r > 0 ? "+" : ""}${r.toFixed(1)}`;
}

/**
 * The first screen: what the site is on the left, and the thing itself on
 * the right. The top ten is the real table, today's numbers, not a picture
 * of one.
 */
function HomeHero({ ranking, counts }: { ranking: Ranking; counts: Counts | null | undefined }) {
  const { formula } = ranking;
  const live = formula.stage === "in-season";
  const top = ranking.rows.slice(0, 10);
  const updated = new Date(formula.generated_at).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "America/New_York",
  });

  return (
    <header className="home-hero is-split">
      <div className="home-hero-copy">
        <div className="home-brand">
          <LogoMark size={40} />
          <span className="home-kicker">{live ? "2026–27 season" : "2026–27 preseason"}</span>
        </div>
        <h1>
          The teams that work
          <br />
          for every possession.
        </h1>
        <p className="home-lede">
          CBB ranks college basketball on how games are actually won:
          the shots a team gets and gives up, second chances off the glass,
          the turnover battle, and who is on the floor, every number
          adjusted for who a team played.
        </p>
        <p className="home-actions">
          {/* A full page, not a tab switch: a tab changes below the fold
              without scrolling, which reads as a dead button. */}
          <Link href="/rankings" className="home-action is-primary">
            See the Top 25
          </Link>
          <Link href="/shot-chart" className="home-action">
            Open a shot chart
          </Link>
        </p>
      </div>

      <section className="home-board" aria-labelledby="home-board-title">
        <div className="home-board-head">
          <h2 id="home-board-title">{live ? "Top ten" : "Preseason top ten"}</h2>
          <span>Updated {updated}</span>
        </div>
        <ol className="home-board-list">
          {top.map((t) => (
            <li key={t.team_id} style={{ "--team": t.color ?? "var(--rule)" } as CSSProperties}>
              <span className="home-board-rk">{t.rk}</span>
              <TeamBadge school={t.school} color={t.color} size={26} />
              <Link href={`/team/${t.team_id}`} className="home-board-team">
                {t.school}
              </Link>
              <span className="home-board-conf">
                {live && !t.stub && t.games > 0 && t.wins !== undefined && `${t.wins}-${t.losses} · `}
                {t.conference}
              </span>
              {t.pinned ? (
                <span className="home-board-net" title={t.note ?? "Placed by hand"}>
                  Our pick
                </span>
              ) : (
                <span
                  className="home-board-net"
                  title="Points per 100 possessions better than an average D1 team"
                >
                  {rating(t)}
                </span>
              )}
            </li>
          ))}
        </ol>
        <Link href="/rankings" className="home-board-more">
          Full Top 25
          <span aria-hidden="true">→</span>
        </Link>
      </section>

      {counts && (
        <dl className="home-stats">
          <div>
            <dd>{counts.shots.toLocaleString("en-US")}</dd>
            <dt>shots charted</dt>
          </div>
          <div>
            <dd>{counts.games.toLocaleString("en-US")}</dd>
            <dt>games</dt>
          </div>
          <div>
            <dd>{counts.players.toLocaleString("en-US")}</dd>
            <dt>players</dt>
          </div>
          <div>
            <dd>{formula.teams_rated}</dd>
            <dt>teams rated</dt>
          </div>
        </dl>
      )}
    </header>
  );
}

// ── Overview ──────────────────────────────────────────────────────────

/**
 * Under the hero: one card per section of the site, each showing that
 * section's current leaders, then how the Top 25 is put together.
 */
function Overview({ ranking }: { ranking: Ranking }) {
  const live = ranking.formula.stage === "in-season";
  const teams = new Map(getTeams(LIVE_SEASON).map((t) => [t.id, t]));
  const quality = getQuality(LIVE_SEASON);
  const bestTeams = [...(quality?.teams ?? [])].sort((a, b) => a.rank - b.rank).slice(0, 3);
  const bestPlayers = [...(quality?.players ?? [])]
    .filter((p) => p.rank !== null)
    .sort((a, b) => (a.rank ?? 0) - (b.rank ?? 0))
   .slice(0, 3);
  const offense = [...ranking.formula.rows]
    .filter((r) => typeof r.off_eff === "number")
    .sort((a, b) => b.off_eff - a.off_eff)
    .slice(0, 3);
  const article = getArticles()[0];

  return (
    <>
      <section className="home-explore">
        <h2 className="home-h2">What&rsquo;s on the site</h2>
        <div className="home-cards">
          <Link href="/shot-quality" className="home-card">
            <span className="home-card-kicker">Shot quality</span>
            <h3>Every shot, valued before it goes in</h3>
            {bestTeams.length > 0 && (
              <ol className="home-card-rows">
                {bestTeams.map((t) => (
                  <li key={t.team_id}>
                    <span>{teams.get(t.team_id)?.school ?? "—"}</span>
                    <i style={{ "--w": `${t.rating}%` } as CSSProperties} />
                    <b>{Math.round(t.rating)}</b>
                  </li>
                ))}
              </ol>
            )}
            <span className="home-card-go">
              Team and player ratings <span aria-hidden="true">→</span>
            </span>
          </Link>

          <Link href="/percentiles" className="home-card">
            <span className="home-card-kicker">Leaderboards</span>
            <h3>The best shooters in Division I</h3>
            {bestPlayers.length > 0 && (
              <ol className="home-card-rows">
                {bestPlayers.map((p) => (
                  <li key={p.player_id}>
                    <span>
                      {p.name}
                      <small>{teams.get(p.team_id)?.school}</small>
                    </span>
                    <i style={{ "--w": `${p.rating}%` } as CSSProperties} />
                    <b>{Math.round(p.rating)}</b>
                  </li>
                ))}
              </ol>
            )}
            <span className="home-card-go">
              Sort every player <span aria-hidden="true">→</span>
            </span>
          </Link>

          <Link href="/shot-lab" className="home-card">
            <span className="home-card-kicker">Shot Lab</span>
            <h3>One offense laid over another defense</h3>
            {offense.length > 0 && (
              <ol className="home-card-rows">
                {offense.map((t) => (
                  <li key={t.team_id}>
                    <span>
                      {t.school}
                      <small>points per 100</small>
                    </span>
                    <i style={{ "--w": `${Math.min(100, (t.off_eff / offense[0].off_eff) * 100)}%` } as CSSProperties} />
                    <b>{t.off_eff.toFixed(1)}</b>
                  </li>
                ))}
              </ol>
            )}
            <span className="home-card-go">
              Build a matchup <span aria-hidden="true">→</span>
            </span>
          </Link>
        </div>
      </section>

      <section className="home-built">
        <h2 className="home-h2">
          How the Top 25 is built
          <Link href="/method" className="home-h2-link" scroll={false}>
            The math
          </Link>
        </h2>
        <div className="home-built-body">
          <p>
            One model weighs all of it, with weights fitted to predict real
            games, not picked by us. Then the record has its say: good wins
            move a team up, bad losses move it down.
          </p>
          <p>
            {live ? (
              <>
                The season is underway. Every game now feeds the Top 25,
                adjusted for who a team played and where: beating a weak team
                by a lot earns little, beating a good one earns a lot, and
                the preseason picture fades a little with each game, so one
                night can&rsquo;t swing it.
              </>
            ) : (
              <>
                Until tip-off on November 2 it&rsquo;s a projection: every
                returning player and transfer, followed to his new team and
                measured by what he did last season. Once games start, real
                2026&ndash;27 numbers from the NCAA&rsquo;s official stats take
                over a little more each week.
              </>
            )}
          </p>
          <p>
            Alongside it are a shot chart for every team and player, this
            season and last.
          </p>
        </div>
      </section>

      {article && (
        <section className="home-read">
          <h2 className="home-h2">
            From the editorial
            <Link href="/editorial" className="home-h2-link">
              All articles
            </Link>
          </h2>
          <Link href={`/editorial/${article.slug}`} className="home-read-link">
            <h3>{article.title}</h3>
            {article.summary && <p>{article.summary}</p>}
            <span className="home-card-go">
              Read it, {article.minutes} min <span aria-hidden="true">→</span>
            </span>
          </Link>
        </section>
      )}
    </>
  );
}

// ── Top 25 ────────────────────────────────────────────────────────────

function Top25({ ranking }: { ranking: Ranking }) {
  const live = ranking.formula.stage === "in-season";
  return (
    <section>
      <h2 className="home-h2">
        {live ? "Top 25, 2026-27" : "Top 25, 2026-27 preseason"}
        <Link href="/all" className="home-h2-link" scroll={false}>
          All teams
        </Link>
      </h2>
      <p className="home-intro">
        One model of every Division I team: rosters, experience, size, shot
        quality, turnovers and rebounding, weighted by what predicts real
        games.{" "}
        <Link href="/method" scroll={false}>
          How it works
        </Link>{" "}
        has the math.
      </p>
      <FormulaRanking ranking={ranking} />
    </section>
  );
}

// ── Shot charts (team directory) ──────────────────────────────────────

function ShotCharts() {
  const byConf = new Map<string, { id: number; school: string }[]>();
  for (const t of getTeams(LIVE_SEASON)) {
    const conf = t.conference ?? "Independent";
    if (!byConf.has(conf)) byConf.set(conf, []);
    byConf.get(conf)!.push(t);
  }
  const conferences = [...byConf.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );

  return (
    <section>
      <h2 className="home-h2">
        Shot charts
        <Link href="/shot-chart" className="home-h2-link">
          Search players
        </Link>
      </h2>
      <p className="home-intro">
        Pick a team to open its shot chart. On a team&rsquo;s page, switch to
        &ldquo;Shots allowed&rdquo; to see its defense.
      </p>
      <div className="home-confs">
        {conferences.map(([conf, teams]) => (
          <section key={conf} className="home-conf">
            <h3>{conf}</h3>
            <ul>
              {teams.map((t) => (
                <li key={t.id}>
                  <Link href={`/team/${t.id}`}>{t.school}</Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </section>
  );
}

// ── How it works ──────────────────────────────────────────────────────

function Method({ ranking }: { ranking: Ranking }) {
  return (
    <>
      <section className="home-method">
        <h2 className="home-h2">How the shot charts work</h2>

        <div className="home-method-body">
          <article>
            <h3>Small samples lie, so they&rsquo;re pulled toward average</h3>
            <p>
              A player who goes 2/4 from the corner has shot 50 percent,
              and a chart that paints him bright red is lying to you. Every
              rate here is pulled toward the Division I average by an amount
              fitted to how much players actually differ in that zone —
              hard at the rim, where almost everyone finishes layups alike,
              and gently from three, where the spread between shooters is
              real.
            </p>
            <p>
              The effect is measurable. Sorted by volume, the gap between
              raw percentage and true ability collapses from .325 to .044 as
              attempts rise, which is noise disappearing. After the
              adjustment the gap stays flat around .035 at every volume. No
              player under five attempts reaches a hot or cold color.
            </p>
          </article>

          <article>
            <h3>Every shot has a value before it goes in</h3>
            <p>
              The <Link href="/shot-quality">shot quality ratings</Link> go a
              step further than the charts: each shot is valued from how and
              where it was taken, and teams and players are rated on the looks
              they get separately from whether the shots fall.{" "}
              <Link href="/shot-quality/method">How shot quality works</Link>{" "}
              has the math and the tests behind it.
            </p>
          </article>

          <article>
            <h3>Not enough data is drawn gray, not neutral</h3>
            <p>
              Below the attempt threshold a zone is gray. Gray means
              there isn&rsquo;t enough to say. A neutral color would claim
              the player is exactly average there, which is a different
              statement and an unsupported one.
            </p>
          </article>
        </div>
      </section>

      <FormulaMethod formula={ranking.formula} />

    </>
  );
}

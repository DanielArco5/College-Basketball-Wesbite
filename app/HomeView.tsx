import Link from "@/app/Link";
import { getRanking, type Ranking } from "@/lib/rankings";
import { FINISHED_SEASON, LIVE_SEASON, getMeta, getTeams } from "@/lib/static-data";
import { getWire } from "@/lib/wire";
import LegacyRedirect from "./LegacyRedirect";
import type { WireEntry } from "./LiveWire";
import { FormulaMethod, FormulaRanking } from "./rankings/Formula";
import { AllTeamsSection, ConferencesSection } from "./rankings/sections";
import { LogoMark } from "./Logo";
import "./home.css";
import "./rankings/rankings.css";

/**
 * One tab per section. Tabs are links, not client state: each has its own
 * path (/top25, /wire, ...), so a tab can be bookmarked or shared and the
 * back button behaves. app/page.tsx renders the overview and
 * app/[tab]/page.tsx the rest.
 */
export const TABS = [
  { key: "overview", label: "Overview" },
  { key: "top25", label: "Top 25" },
  { key: "all", label: "All teams" },
  { key: "conferences", label: "Conferences" },
  { key: "shots", label: "Shot charts" },
  { key: "wire", label: "Live Wire" },
  { key: "method", label: "How it works" },
] as const;

export type TabKey = (typeof TABS)[number]["key"];

export default async function HomeView({ tab }: { tab: TabKey }) {
  const ranking = await getRanking();
  const { formula } = ranking;

  // Counts sit in the header on every tab. Without them (no export of
  // last season yet), the line is hidden rather than showing zeros.
  const counts = getMeta(FINISHED_SEASON)?.counts;

  return (
    <main className="home">
      {/* Old links to a tab came as /?tab=top25. */}
      {tab === "overview" && <LegacyRedirect from="home" />}
      <header className="home-hero">
        <div className="home-brand">
          <LogoMark size={56} />
          <span className="home-kicker">
            {formula.stage === "in-season" ? "2026–27 season" : "2026–27 preseason"}
          </span>
        </div>
        <h1>
          The teams that work
          <br />
          for every possession.
        </h1>
        <div className="home-intro-copy">
          <p className="home-lede">
            CBB ranks college basketball on how games are actually won:
            the shots a team gets and gives up, second chances off the glass,
            the turnover battle, and who is on the floor, every number
            adjusted for who a team played. One model weighs all of it, with
            weights fitted to predict real games, not picked by us. Then
            the record has its say: good wins move a team up, bad losses
            move it down.
          </p>
          <p>
            {formula.stage === "in-season" ? (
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
            season and last, and Live Wire, the day&rsquo;s college basketball
            news from ESPN and CBS Sports, running across the top of every
            page.
          </p>
        </div>
        <p className="home-actions">
          {/* A full page, not a tab switch: a tab changes below the fold
              without scrolling, which reads as a dead button. */}
          <Link href="/rankings" className="home-action is-primary">
            See the Top 25
          </Link>
          <a
            href="https://x.com/Cbbtalkdotcom"
            className="home-action"
            target="_blank"
            rel="noopener noreferrer"
          >
            Follow @Cbbtalkdotcom on X
          </a>
        </p>
        {counts && (
          <p className="home-counts">
            {counts.shots.toLocaleString("en-US")} shots charted ·{" "}
            {counts.games.toLocaleString("en-US")} games ·{" "}
            {counts.players.toLocaleString("en-US")} players
          </p>
        )}
      </header>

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
        {tab === "wire" && <Wire />}
        {tab === "method" && <Method ranking={ranking} />}
      </div>

      <footer className="home-foot">
        <p>
          Box scores and shot locations from CollegeBasketballData;
          2026&ndash;27 team stats from NCAA.com once the season starts. Shot
          locations are recorded courtside, accurate to roughly a foot.
        </p>
      </footer>
    </main>
  );
}

// ── Overview ──────────────────────────────────────────────────────────

function Overview({ ranking }: { ranking: Ranking }) {
  const top = ranking.rows.slice(0, 10);
  const live = ranking.formula.stage === "in-season";

  return (
    <>
      <section className="home-top">
        <h2 className="home-h2">
          {live ? "Top ten, 2026-27" : "Top ten, 2026-27 preseason"}
          <Link href="/top25" className="home-h2-link" scroll={false}>
            Full Top 25
          </Link>
        </h2>
        <ol className="home-top-list">
          {top.map((t) => (
            <li key={t.team_id}>
              <span className="home-top-rk">{t.rk}</span>
              <span className="home-top-team">
                <Link href={`/team/${t.team_id}`}>{t.school}</Link>
              </span>
              <span className="home-top-conf">
                {live && !t.stub && t.games > 0 && t.wins !== undefined && `${t.wins}-${t.losses} · `}
                {t.conference}
              </span>
              {t.pinned ? (
                <span className="home-top-net" title={t.note ?? "Placed by hand"}>
                  Our pick
                </span>
              ) : (
                <span
                  className="home-top-net"
                  title="Points per 100 possessions better than an average D1 team"
                >
                  {(t.rating ?? 0) > 0 ? "+" : ""}
                  {(t.rating ?? 0).toFixed(1)}
                </span>
              )}
            </li>
          ))}
        </ol>
      </section>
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

// ── Live Wire ─────────────────────────────────────────────────────────

const KIND_LABEL: Record<WireEntry["kind"], string> = {
  transfer: "Transfer",
  commitment: "Commit",
  injury: "Injury",
  note: "Note",
  live: "Live",
  score: "Final",
  scorer: "Top scorer",
};

function Wire() {
  // Score headlines arrive with ESPN's poll ranks ("No. 3 Florida 84, ...").
  // Those stay in the ticker; on this page the only ranking is ours.
  const entries = getWire().map((e) =>
    e.kind === "score" ? { ...e, headline: e.headline.replace(/\bNo\. \d+ /g, "") } : e,
  );

  return (
    <section>
      <h2 className="home-h2">Live Wire</h2>
      <p className="home-intro">
        The day&rsquo;s biggest final scores and scoring nights first, then
        the past week&rsquo;s injuries, then the rest of the news: headlines
        from ESPN and CBS Sports, plus notes of our own, refreshed each
        time the site is rebuilt. The same items scroll across the top of every page, and you can
        hide that bar with the button at its right edge.
      </p>
      {entries.length === 0 ? (
        <p className="home-empty">Nothing posted yet.</p>
      ) : (
        <ul className="home-wire">
          {entries.map((e) => (
            <li key={e.id}>
              <span className={`wire-kind k-${e.kind}`}>
                {KIND_LABEL[e.kind]} ·{" "}
                {new Date(e.published_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  timeZone: "America/New_York",
                })}
                {e.source && <> · {e.source}</>}
              </span>
              {e.url ? (
                <a href={e.url} target="_blank" rel="noopener noreferrer">
                  {e.headline}
                </a>
              ) : (
                e.headline
              )}
            </li>
          ))}
        </ul>
      )}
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
              A player who goes 2-for-4 from the corner has shot 50 percent,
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

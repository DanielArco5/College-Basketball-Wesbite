"use client";

import Link from "@/app/Link";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  ABOVE_BREAK,
  BASKET_X_FT,
  BASKET_Y_FT,
  LOW_SAMPLE_SHOTS,
  ZONE_LABELS,
  ZONE_ORDER,
  gapOf,
  zoneColor,
  zoneOf,
  type Zone,
} from "@/lib/court";
import Efficiency, { type EffView } from "./Efficiency";
import EntityPicker from "./EntityPicker";
import GameLog, { versus, type GameRow } from "./GameLog";
import Sliders, { type SliderSet } from "./Sliders";
import Tendencies, { type TendencySet } from "./Tendencies";
import QualityStrip, { type QualityLine } from "./QualityStrip";
import Roster, { type RosterSeason } from "./Roster";
import PlayerStats, { type BoxRow } from "./PlayerStats";
import ShotChart, { ZoneLegend, type ZoneStat } from "./ShotChart";
import ShotDots, { type Dot } from "./ShotDots";
import ShotMix, { type LeagueTotals, type SeasonTotals } from "./ShotMix";

/** Everything one season of a player's or team's page shows. */
export type SeasonData = {
  season: number;
  /** "2026–27" */
  label: string;
  live: boolean;
  /** Zone rows, with the combined above-the-break row already added. */
  zones: ZoneStat[];
  totals: SeasonTotals | null;
  league: LeagueTotals | null;
  /** Under the name: the team on a player's page, the conference on a team's. */
  sub: { label: string; href: string } | null;
  /** A team's record that season, overall and in its conference. Players have none. */
  record?: { wins: number; losses: number; confWins: number; confLosses: number } | null;
  accent: string;
  /** Percentile bars against Division I; null with nothing to rank. */
  sliders: SliderSet | null;
  /** How often, against Division I: style, not quality. */
  tendencies: TendencySet | null;
  /** Shot-quality rating for this season; null without enough shots. */
  quality: QualityLine | null;
  /** Free throws and points per possession; null without box scores. */
  eff: EffView | null;
  /** A player's usage rate, 0 to 1; null for a team or under 100 minutes. */
  usage: number | null;
  /** Box-score rows, one per team he played for; players only. */
  box: BoxRow[];
  /** The static file of this season's shot locations, as [x, y, made, value x 100]. */
  shotsUrl: string;
  /** Set when that file holds several players' shots: this one's key in it. */
  shotsKey?: string;
  /** The season's games, newest first: a team's for the side shown, or a player's own. */
  games: GameRow[];
  /**
   * Teams: the static file of every game's shots, keyed by game id.
   * Null for a player, whose shots file already says which game each
   * shot came from (a fifth value on every row).
   */
  gamesUrl: string | null;
};

/** One game's located shots: this team's and its opponent's. */
type GameShots = Record<string, { taken: number[][]; allowed: number[][] }>;

/** Rows of [x, y, made, value x 100] as the dots the chart draws. */
function toDots(shots: number[][]): Dot[] {
  return shots.map(([x, y, made, worth], i) => {
    const zone = zoneOf(x, y);
    return {
      id: i,
      x,
      y,
      made: made === 1,
      value: zone.includes("_3") ? 3 : 2,
      dist_ft: Math.hypot(x - BASKET_X_FT, y - BASKET_Y_FT),
      zone,
      worth: worth === undefined ? null : worth / 100,
    };
  });
}

const EMPTY: SeasonTotals = {
  attempts: 0,
  makes: 0,
  three_attempts: 0,
  three_makes: 0,
  untracked_attempts: 0,
  jumper_attempts: 0,
  jumper_makes: 0,
};

/**
 * A player's or team's shot chart. The page is one static file, so what
 * used to be URL parameters (season, zones or every shot) is state here,
 * and the data for each season arrives as props.
 */
export default function ChartView({
  mode,
  side,
  id,
  name,
  seasons,
  rosters,
}: {
  mode: "player" | "team";
  side: "offense" | "defense";
  id: number;
  name: string;
  /** Newest first; only seasons with something to show. */
  seasons: SeasonData[];
  rosters?: RosterSeason[];
}) {
  // A link can ask for a season: /team/170/#2026 opens on 2025-26. A
  // choice made on the page wins over the link; neither is known when the
  // HTML is built, so it's built for the newest season.
  const hash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  const [picked, setSeason] = useState<number | null>(null);
  const season = picked ?? Number(hash.slice(1));
  const [view, setView] = useState<"zones" | "shots">("zones");
  const [loaded, setLoaded] = useState<{ url: string; shots: number[][] } | null>(null);
  // One game instead of the whole season. Remembered with its season, so
  // switching season goes back to the whole one.
  const [pickedGame, setGame] = useState<{ season: number; id: number } | null>(null);
  const [gameFile, setGameFile] = useState<{ url: string; data: GameShots } | null>(null);

  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  const game =
    pickedGame?.season === cur.season ? (cur.games.find((g) => g.id === pickedGame.id) ?? null) : null;
  const gamesUrl = cur.gamesUrl;
  const gameData = gameFile && gameFile.url === gamesUrl ? gameFile.data : null;

  // Every game's shots for the season are one static file, fetched the
  // first time a game is opened.
  useEffect(() => {
    if (!game || !gamesUrl || gameData) return;
    let cancelled = false;
    fetch(gamesUrl)
      .then((r) => (r.ok ? r.json() : {}))
      .then((d: GameShots) => {
        if (!cancelled) setGameFile({ url: gamesUrl, data: d });
      })
      .catch(() => {
        if (!cancelled) setGameFile({ url: gamesUrl, data: {} });
      });
    return () => {
      cancelled = true;
    };
  }, [game, gamesUrl, gameData]);

  const pickGame = (id: number | null) => {
    setGame(id === null ? null : { season: cur.season, id });
    if (id !== null) window.scrollTo({ top: 0, behavior: "smooth" });
  };
  const { shotsUrl, shotsKey } = cur;
  const source = `${shotsUrl}#${shotsKey ?? ""}`;
  const shots = loaded?.url === source ? loaded.shots : null;

  // Shot locations are a separate static file, fetched the first time
  // "Every shot" is opened for a season and kept after that.
  useEffect(() => {
    // Needed for "Every shot", and for a player's single game.
    if (shots || !(view === "shots" || (game && !gamesUrl))) return;
    let cancelled = false;
    fetch(shotsUrl)
      .then((r) => (r.ok ? r.json() : []))
      .then((d: number[][] | Record<string, number[][]>) => {
        const mine = Array.isArray(d) ? d : ((shotsKey && d[shotsKey]) || []);
        if (!cancelled) setLoaded({ url: source, shots: mine });
      })
      .catch(() => {
        if (!cancelled) setLoaded({ url: source, shots: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [view, shots, shotsUrl, shotsKey, source, game, gamesUrl]);

  const dots: Dot[] | null = useMemo(() => shots && toDots(shots), [shots]);
  const gameDots: Dot[] | null = useMemo(() => {
    if (!game) return null;
    if (!gamesUrl) return shots && toDots(shots.filter((row) => row[4] === game.id));
    if (!gameData) return null;
    const both = gameData[String(game.id)];
    return toDots((side === "defense" ? both?.allowed : both?.taken) ?? []);
  }, [game, gamesUrl, gameData, side, shots]);

  const totals = cur.totals ?? EMPTY;
  const { attempts, makes } = totals;
  const stats = cur.zones;
  const base = `/team/${id}`;

  return (
    <main id="main"
      className="wrap"
      style={{
        ["--accent" as string]: cur.accent,
        ["--accent-ink" as string]: inkOn(cur.accent),
      }}
    >
      <header className="masthead">
        <span className="accent-rule" />
        <h1>
          {name}
          {cur.record && (
            <span className="masthead-record" title="Overall record, with the conference record in parentheses">
              {" "}
              {cur.record.wins}-{cur.record.losses} ({cur.record.confWins}-{cur.record.confLosses})
            </span>
          )}
        </h1>
        <p className="sub">
          {cur.sub && (
            <>
              <Link href={cur.sub.href} className="sub-link">
                {cur.sub.label}
              </Link>
              {" · "}
            </>
          )}
          {cur.label}
          {cur.live ? " so far" : ""} · {attempts.toLocaleString("en-US")} field goal attempts ·{" "}
          {attempts ? ((100 * makes) / attempts).toFixed(1) : "0"}%
          {cur.eff && cur.eff.fta > 0 && (
            <>
              {" "}
              · {((100 * cur.eff.ftm) / cur.eff.fta).toFixed(1)}% on free throws
            </>
          )}
          {cur.eff?.ppp != null && (
            <>
              {" "}
              · {cur.eff.ppp.toFixed(2)} points per possession{" "}
              {mode === "player" ? "used" : side === "defense" ? "allowed" : ""}
            </>
          )}
          {cur.usage != null && (
            <>
              {" "}
              · <span title="The share of his team's possessions he used while on the floor. Shown from 100 minutes played.">{(100 * cur.usage).toFixed(1)}% usage</span>
            </>
          )}
        </p>
        {seasons.length > 1 && (
          <nav className="season-toggle" aria-label="Season">
            {seasons.map((s) => (
              <button
                key={s.season}
                type="button"
                className={s.season === cur.season ? "on" : ""}
                aria-pressed={s.season === cur.season}
                onClick={() => setSeason(s.season)}
              >
                {s.label}
                {s.live ? " · live" : ""}
              </button>
            ))}
          </nav>
        )}
        <EntityPicker mode={mode} selectedName={name} />
        {mode === "team" && (
          <nav className="side-toggle" aria-label="Offense or defense">
            <Link href={base} className={side === "offense" ? "on" : ""} scroll={false}>
              Shots taken
            </Link>
            <Link href={`${base}/defense`} className={side === "defense" ? "on" : ""} scroll={false}>
              Shots allowed
            </Link>
          </nav>
        )}
        {cur.games.length > 0 && (
          <label className="game-picker">
            <span>Game</span>
            <select value={game?.id ?? ""} onChange={(e) => pickGame(e.target.value ? Number(e.target.value) : null)}>
              <option value="">
                Whole season ({cur.games.length} game{cur.games.length === 1 ? "" : "s"})
              </option>
              {cur.games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.date} {versus(g)}
                  {g.result ? ` · ${g.result}` : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        {!game && (
        <nav className="side-toggle" aria-label="How to draw the shots">
          <button
            type="button"
            className={view === "zones" ? "on" : ""}
            aria-pressed={view === "zones"}
            onClick={() => setView("zones")}
          >
            By zone
          </button>
          <button
            type="button"
            className={view === "shots" ? "on" : ""}
            aria-pressed={view === "shots"}
            onClick={() => setView("shots")}
          >
            Every shot
          </button>
        </nav>
        )}
      </header>

      {game ? (
        <>
          <p className="game-open">
            <strong>
              {game.date} {versus(game)}
              {game.result ? ` · ${game.result}` : ""}
            </strong>{" "}
            · {side === "defense" ? "shots allowed" : "shots taken"} ·{" "}
            <button type="button" onClick={() => pickGame(null)}>
              Back to the whole season
            </button>
          </p>
          <EveryShot dots={gameDots} mode={mode} side={side} label={`this game`} />
        </>
      ) : view === "shots" ? (
        <EveryShot dots={dots} mode={mode} side={side} label={cur.label} />
      ) : stats.length === 0 ? (
        <p className="empty-state">
          No tracked shots for this {mode} in {cur.label}
          {cur.live ? " yet" : ""}. Some games have no shot tracking at all, which is most common in
          low-major matchups.
        </p>
      ) : (
        <div className="layout">
          <div className="chart-col">
            <figure className="chart">
              <ShotChart stats={stats} mode={mode} side={side} />
              <ZoneLegend mode={mode} side={side} />
              <figcaption>
                {side === "defense" ? (
                  <>
                    Color compares how opponents shot against this team to the Division I average in
                    each zone.
                  </>
                ) : (
                  <>
                    Color compares {mode === "team" ? "this team" : "this player"}&rsquo;s FG% to the
                    Division I average in each zone.
                  </>
                )}
              </figcaption>
              {/* Green is good on both tabs, so on defense it means low
                  numbers. Worth one line, since that's backwards from offense. */}
              {side === "defense" && (
                <p className="color-note">
                  <strong>Heads up:</strong> <span className="is-good">green is good</span> here too:
                  opponents shoot below average there. <span className="is-bad">Red</span> means they
                  score more than usual.
                </p>
              )}
            </figure>

            <ShotMix totals={totals} league={cur.league} />
          </div>

          <section className="breakdown">
            <table>
              <thead>
                <tr>
                  <th>Zone</th>
                  <th>Shots</th>
                  {mode === "team" && <th>Share</th>}
                  <th>FG%</th>
                  <th>vs D1</th>
                </tr>
              </thead>
              <tbody>
                {ZONE_ORDER.map((zone: Zone) => {
                  const s = stats.find((r) => r.zone === zone);
                  // The spots the chart folds into "above the break" sit
                  // indented under that row.
                  const sub = ABOVE_BREAK.includes(zone) ? " sub" : "";
                  if (!s) {
                    return (
                      <tr key={zone} className={`empty${sub}`}>
                        <td>{ZONE_LABELS[zone]}</td>
                        <td colSpan={mode === "team" ? 4 : 3}>No attempts</td>
                      </tr>
                    );
                  }
                  // Rounded first, so a hair under zero reads 0.0, not -0.0.
                  const diff = Math.round(1000 * gapOf(s)) / 10 || 0;
                  return (
                    <tr key={zone} className={sub.trim() || undefined}>
                      <td>
                        <span
                          className={s.attempts < LOW_SAMPLE_SHOTS ? "swatch low" : "swatch"}
                          style={{ ["--c" as string]: zoneColor(gapOf(s), mode, side) }}
                        />
                        {ZONE_LABELS[zone]}
                      </td>
                      <td className="num">
                        {s.makes}/{s.attempts}
                      </td>
                      {mode === "team" && (
                        <td className="num">{((s.attempt_share ?? 0) * 100).toFixed(1)}%</td>
                      )}
                      <td className="num">{(100 * s.raw_fg_pct).toFixed(1)}</td>
                      <td className="num">{`${diff > 0 ? "+" : ""}${diff.toFixed(1)}`}</td>
                    </tr>
                  );
                })}
                {/* Free throws sit under the zones, never on the court. */}
                {cur.eff && cur.eff.fta > 0 && (
                  <tr className="ft-row">
                    <td>Free throws</td>
                    <td className="num">
                      {cur.eff.ftm}/{cur.eff.fta}
                    </td>
                    {mode === "team" && <td className="num">–</td>}
                    <td className="num">{((100 * cur.eff.ftm) / cur.eff.fta).toFixed(1)}</td>
                    <td className="num">
                      {cur.eff.leagueFtPct == null
                        ? "–"
                        : (() => {
                            const d = Math.round(1000 * (cur.eff.ftm / cur.eff.fta - cur.eff.leagueFtPct)) / 10 || 0;
                            return `${d > 0 ? "+" : ""}${d.toFixed(1)}`;
                          })()}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>

            <p className="accuracy-note">
              Colors and vs D1 compare each zone&rsquo;s FG% straight to the Division I average there,
              in percentage points. Zones with fewer than {LOW_SAMPLE_SHOTS} attempts are striped: the
              color is the real FG%, but it rests on few shots, so a hot or cold streak can swing it.
              Hover a zone on the chart for its numbers.
              {side === "defense" &&
                " Shots allowed are a rough read on defense: they reflect who a team played as much as how it defended, and opponent three-point shooting is largely luck."}
            </p>
          </section>
        </div>
      )}

      {/* The numbers sit under the chart, never above it. */}
      {mode === "player" && !game && <PlayerStats rows={cur.box} seasonLabel={cur.label} />}

      {cur.sliders && <Sliders set={cur.sliders} seasonLabel={cur.label} side={side} />}

      {cur.quality && <QualityStrip line={cur.quality} seasonLabel={cur.label} live={cur.live} />}

      {cur.tendencies && !game && <Tendencies set={cur.tendencies} seasonLabel={cur.label} />}

      {cur.eff && !game && <Efficiency eff={cur.eff} mode={mode} side={side} seasonLabel={cur.label} />}

      <GameLog games={cur.games} mode={mode} side={side} selected={game?.id ?? null} onPick={pickGame} />

      {mode === "team" && rosters && <Roster seasons={rosters} initial={cur.season} />}
    </main>
  );
}

/** Every located shot of the season on the court, with a short tally. */
function EveryShot({
  dots,
  mode,
  side,
  label,
}: {
  dots: Dot[] | null;
  mode: "player" | "team";
  side: "offense" | "defense";
  label: string;
}) {
  if (!dots) return <p className="empty-state">Loading shots…</p>;
  if (dots.length === 0) {
    return (
      <p className="empty-state">
        No shot locations for this {mode} in {label}. Some games have no shot tracking at all.
      </p>
    );
  }

  const line = (pick: (s: Dot) => boolean) => {
    const set = dots.filter(pick);
    const made = set.filter((s) => s.made).length;
    return { made, att: set.length, pct: set.length ? (100 * made) / set.length : null };
  };
  const rows = [
    { label: "Located shots", ...line(() => true) },
    { label: "Threes", ...line((s) => s.value === 3) },
    { label: "Twos", ...line((s) => s.value !== 3) },
    { label: "At the rim", ...line((s) => s.zone === "restricted_area") },
  ];

  return (
    <div className="layout">
      <div className="chart-col">
        <figure className="chart">
          <ShotDots shots={dots} />
          <figcaption>
            {side === "defense"
              ? `Every shot opponents took against this team in ${label}, where it was taken.`
              : `Every shot from ${label}, where it was taken.`}
            {mode === "team" && dots.length >= 4000 && " Only the season's first 4,000 are drawn."}
          </figcaption>
        </figure>
      </div>

      <section className="breakdown">
        <table>
          <thead>
            <tr>
              <th>Shots</th>
              <th>Made</th>
              <th>FG%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <td>{r.label}</td>
                <td className="num">
                  {r.made}/{r.att}
                </td>
                <td className="num">{r.pct === null ? "–" : r.pct.toFixed(1)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <p className="accuracy-note">
          Field goals with a recorded location only: free throws aren&rsquo;t charted, and games
          without shot tracking are missing. Locations are recorded courtside, accurate to roughly a
          foot.
        </p>
      </section>
    </div>
  );
}

function subscribeHash(onChange: () => void) {
  window.addEventListener("hashchange", onChange);
  return () => window.removeEventListener("hashchange", onChange);
}

/** Dark or light text, whichever reads better on a team's color. */
function inkOn(hex: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Crossover where dark (#14110F) and light (#F0EBE3) text tie on contrast.
  return lum > 0.18 ? "#14110F" : "#F0EBE3";
}

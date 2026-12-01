import { AREA_LABEL, TRIP_KINDS, TRIP_LABEL } from "@/lib/efficiency";
import { ZONE_LABELS, type Zone } from "@/lib/court";
import { LIVE_SEASON, SEASONS, getEfficiency, seasonLabel } from "@/lib/static-data";
import Explorer, { type ExplorerSeason } from "./Explorer";
import "@/app/rankings/rankings.css";
import "@/app/shot-quality/quality.css";
import "./explorer.css";

export const metadata = {
  title: "Shot Explorer",
  description:
    "Every Division I player by shot type: restricted area, paint, mid-range, each three-point zone and free throws. Filter by position, team and conference, sort by any column, and share the view.",
};

/** The league-wide shot type table and where each season's player file lives. */
function seasons(): ExplorerSeason[] {
  return SEASONS.flatMap((s): ExplorerSeason[] => {
    const eff = getEfficiency(s);
    if (!eff) return [];
    const league = eff.league;
    const zones = league.zones.map((z) => ({
      key: z.zone,
      label: ZONE_LABELS[z.zone as Zone] ?? z.zone,
      attempts: z.attempts,
      makes: z.makes,
      points: z.points,
    }));
    return [
      {
        season: s,
        label: seasonLabel(s),
        live: s === LIVE_SEASON,
        counted: eff.counted,
        league: [
          ...zones,
          { key: "ft", label: "Free throws", attempts: league.fta, makes: league.ftm, points: league.ftm },
        ],
        trips: league.trips
          ? TRIP_KINDS.filter((k) => k !== "one_made" && league.trips![k][0] > 0).map((k) => ({
              label: TRIP_LABEL[k],
              trips: league.trips![k][0],
              attempts: league.trips![k][1],
              makes: league.trips![k][2],
            }))
          : [],
        ppp: league.ppp,
        url: `/data/${s}/explorer.json`,
      },
    ];
  });
}

// AREA_LABEL is the same grouping the possession tables use; referenced
// here so a renamed area fails the build rather than drifting.
void AREA_LABEL;

export default function ExplorerPage() {
  const data = seasons();
  return (
    <main className="rank">
      <header>
        <span className="rank-season">2025–26 and 2026–27</span>
        <h1>Shot Explorer</h1>
        <p className="rank-lede">
          Every player&rsquo;s shooting, split by where the shot came from, free throws included. Pick a
          shot type, narrow it to a position, a conference or a team, and sort by any column. The line
          above the table answers the question for the whole group before you look at anyone in it.
        </p>
      </header>
      {data.length ? (
        <Explorer seasons={data} />
      ) : (
        <p className="rank-note">Nothing to explore yet.</p>
      )}
      <p className="rank-note">
        Free throws, points, turnovers and rebounds come from box scores; zones come from the shot
        locations recorded courtside, so a shot with no recorded location counts in a player&rsquo;s
        totals but in no zone. Positions are the roster&rsquo;s: guard, forward or center, and Unknown
        where it lists none. A putback is a tip-in or a shot within a few seconds of the same
        team&rsquo;s miss; a quick shot comes within a few seconds of the other team&rsquo;s shot.
      </p>
    </main>
  );
}

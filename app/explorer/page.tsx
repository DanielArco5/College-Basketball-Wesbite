import Explorer, { type ExTeam } from "./Explorer";
import { teamCode } from "@/app/TeamBadge";
import { conferenceOf } from "@/lib/conferences";
import { LIVE_SEASON, accentFor, getRatings, getTeams } from "@/lib/static-data";
import "@/app/rankings/rankings.css";
import "@/app/leaders/sheet.css";
import "@/app/charts/charts.css";
import "./explorer.css";

export const metadata = {
  title: "Explorer",
  description:
    "Pick a team stat, choose which games count, and get a ranked chart: share of minutes led, comebacks, biggest leads, against any slice of the schedule.",
};

const HIGH_MAJOR = new Set(["ACC", "Big Ten", "SEC", "Big 12", "Big East"]);

export default function ExplorerPage() {
  const season = LIVE_SEASON;
  const formula = getRatings(season)?.formula as { rows?: { team_id: number; rk: number }[] } | undefined;
  const rank = new Map((formula?.rows ?? []).map((r) => [r.team_id, r.rk]));
  const teams: ExTeam[] = getTeams(season).map((t) => {
    const conf = conferenceOf(t.id, season, t.conference) ?? "";
    return { id: t.id, school: t.school, code: teamCode(t.school), conf, color: accentFor(t), alt: t.alt_color ?? "", rk: rank.get(t.id) ?? null, hm: HIGH_MAJOR.has(conf) };
  });
  return (
    <main id="main" className="rank rank-wide">
      <header>
        <span className="rank-season">2026–27</span>
        <h1>Explorer</h1>
        <p className="rank-lede">
          Pick a team stat, choose which games count, and see who comes out on top. Every number is
          replayed from the season&rsquo;s made shots and free throws, score by score.
        </p>
      </header>
      <Explorer teams={teams} url={`/data/${season}/flow.json`} />
    </main>
  );
}

import Link from "@/app/Link";
import EntityPicker from "@/app/charts/EntityPicker";
import LegacyRedirect from "@/app/LegacyRedirect";
import "@/app/charts/charts.css";

export const metadata = {
  title: "Shot charts",
  description:
    "Find the shot chart for any Division I player or team: where they shoot from and how well, zone by zone.",
};

/**
 * The way in to the shot charts: search for a player or a team. Charts
 * themselves live at /player/<id> and /team/<id>. This page used to be
 * all of them at once (/shot-chart?player=…); links of that shape still
 * arrive here and are sent on by LegacyRedirect.
 */
export default function ShotChartsPage() {
  return (
    <main id="main" className="wrap">
      <LegacyRedirect from="shot-chart" />
      <header className="masthead">
        <span className="accent-rule" />
        <h1>Shot charts</h1>
        <p className="sub">
          Every Division I player and team, this season and last. Search by name, or{" "}
          <Link href="/shots" className="sub-link">
            browse teams by conference
          </Link>
          .
        </p>
        <EntityPicker mode="player" />
      </header>
    </main>
  );
}

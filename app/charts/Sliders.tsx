import Link from "@/app/Link";
import { zoneColor } from "@/lib/court";

/** One bar: a number and where it stands in Division I. */
export type Slider = {
  label: string;
  group: string;
  /** As printed: "54.2% (32/59)". */
  value: string;
  /** 1 to 99. Higher is always the better end, whatever the stat. */
  pct: number;
  /** This number's national leaderboard. */
  href: string;
};

export type SliderSet = {
  rows: Slider[];
  /** Players: games, starts and minutes. */
  head: string | null;
  /** Who the percentiles are measured against. */
  against: string;
  note: string | null;
};

/** The chart's own scale: red at the bottom of Division I, yellow in the middle, green at the top. */
const color = (pct: number) => zoneColor(((pct - 50) / 50) * 0.12, "player");

/**
 * Percentile bars under the chart, in the manner of a Baseball Savant
 * page: each stat a track from worst to best in Division I, filled to
 * where this player or team stands, with the percentile in the marker.
 */
export default function Sliders({
  set,
  seasonLabel,
  side,
}: {
  set: SliderSet;
  seasonLabel: string;
  side: "offense" | "defense";
}) {
  const groups = [...new Set(set.rows.map((r) => r.group))];
  return (
    <section className="sav" aria-label="Percentile rankings">
      <p className="box-head">
        <strong>
          {seasonLabel} percentile rankings{side === "defense" ? ", defense" : ""}
        </strong>
        {set.head && <> · {set.head}</>}
      </p>
      <div className="sav-groups">
        {groups.map((group) => (
          <div key={group} className="sav-group">
            <div className="sav-row sav-scale" aria-hidden="true">
              <span className="sav-title">{group}</span>
              <span className="sav-ends">
                <span>Poor</span>
                <span>Average</span>
                <span>Great</span>
              </span>
              <span />
            </div>
            {set.rows
              .filter((r) => r.group === group)
              .map((r) => (
                <div key={r.label} className="sav-row">
                  <Link href={r.href} className="sav-label tend-link" title="See the best and worst in Division I">
                    {r.label}
                  </Link>
                  <span
                    className="sav-track"
                    role="img"
                    aria-label={`${r.label}: ${r.value}, ${ordinal(r.pct)} percentile`}
                    style={{ ["--p" as string]: `${r.pct}%`, ["--c" as string]: color(r.pct) }}
                  >
                    <span className="sav-fill" />
                    <span className="sav-dot">{r.pct}</span>
                  </span>
                  <span className="sav-value">{r.value}</span>
                </div>
              ))}
          </div>
        ))}
      </div>
      <p className="accuracy-note">
        Each bar is a percentile among {set.against}: 50 is the middle, 99 the best. The better end is
        always on the right, so a low turnover or foul number sits high. {set.note}
      </p>
    </section>
  );
}

function ordinal(n: number) {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

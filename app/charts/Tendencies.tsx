import Link from "@/app/Link";

/** One tendency: how often, against Division I. */
export type TendencyRow = {
  label: string;
  /** 0 to 100: the share of Division I he or it does this more often than. Not a grade. */
  pct: number;
  /** The rate itself, and Division I's, as printed. Empty for a composite. */
  raw: string;
  d1: string;
  /** What the rate is out of: "of his shots". */
  of: string;
  /** Said beside the number when the column is a stand-in for something. */
  note: string | null;
  /** This tendency's leaderboard. */
  href: string;
};

export type TendencySet = {
  groups: { label: string; rows: TendencyRow[] }[];
  /** Raw counts behind the percentiles: "212 FGA · 96 FGM · 410 minutes · 14 games". */
  counts: string;
  against: string;
  /** Lines under the block: what a column can't see. */
  notes: string[];
};

/**
 * The Tendencies block on a chart page. One color, light to strong: a
 * high number here means "more often", never "better", so it must not
 * look like the red-to-green rating bars above it.
 */
export default function Tendencies({ set, seasonLabel }: { set: TendencySet; seasonLabel: string }) {
  return (
    <section className="tend" aria-label="Tendencies">
      <p className="box-head">
        <strong>{seasonLabel} tendencies: how often, vs D1</strong> · {set.counts}
      </p>
      <p className="tend-lede">
        These describe style, not quality. A 90 means more often than 90% of {set.against}; it is not a
        grade. Click a tendency for the national leaderboard.
      </p>
      <div className="tend-groups">
        {set.groups.map((g) => (
          <table key={g.label} className="tend-table">
            <thead>
              <tr>
                <th scope="col">{g.label}</th>
                <th scope="col" className="tend-bar-head">
                  <span>Rarely</span>
                  <span>Often</span>
                </th>
                <th scope="col" className="num" title="Percentile against Division I">
                  Pctl
                </th>
                <th scope="col" className="num">
                  Rate
                </th>
                <th scope="col" className="num">
                  D1
                </th>
              </tr>
            </thead>
            <tbody>
              {g.rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row">
                    <Link href={r.href} className="tend-link" title={`${r.of}. See who does it most and least.`}>
                      {r.label}
                    </Link>
                    {r.note && <span className="tend-note">{r.note}</span>}
                  </th>
                  <td className="tend-bar">
                    <span className="tend-track">
                      <span className="tend-fill" style={{ width: `${r.pct}%`, opacity: 0.3 + 0.007 * r.pct }} />
                    </span>
                  </td>
                  <td className="num tend-pct">{r.pct}</td>
                  <td className="num">{r.raw || "–"}</td>
                  <td className="num tend-d1">{r.d1 || "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ))}
      </div>
      {set.notes.map((n) => (
        <p key={n} className="accuracy-note">
          {n}
        </p>
      ))}
    </section>
  );
}

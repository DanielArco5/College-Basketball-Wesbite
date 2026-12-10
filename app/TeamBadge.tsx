/**
 * A small badge for a team, drawn here from nothing but its name and its
 * color: a two- or three-letter code on a patch. It is ours, not the
 * school's mark, so it can go anywhere on the site without a licence.
 *
 * The patch's outline is one of four, picked from the name, so a column
 * of teams doesn't read as a column of identical chips, and a team keeps
 * the same badge on every page.
 */

/** Names a code can't be worked out from. */
const CODES: Record<string, string> = {
  "Miami (OH)": "MOH",
  "Saint Mary's": "SMC",
  "St. John's": "SJU",
  "Texas A&M": "A&M",
  "North Carolina": "UNC",
  "NC State": "NCS",
  "Ole Miss": "MIS",
  UConn: "UCN",
  UMass: "UMA",
  Penn: "PEN",
  Pittsburgh: "PIT",
};

const SMALL = new Set(["of", "the", "at", "and", "&"]);

export function teamCode(school: string): string {
  if (CODES[school]) return CODES[school];
  const words = school
    .replace(/[.'’()]/g, "")
    .split(/[\s-]+/)
    .filter((w) => w && !SMALL.has(w.toLowerCase()));
  // Already initials: UCLA, BYU, LSU.
  if (words.length === 1 && words[0] === words[0].toUpperCase() && words[0].length <= 4) return words[0];
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  // An all-capitals first word leads on its own letters: UNC Wilmington, UT Arlington.
  return words
    .map((w) => (w === w.toUpperCase() && w.length <= 3 ? w : w[0]))
    .join("")
    .replace(/&/g, "")
    .slice(0, 3)
    .toUpperCase();
}

/** Whether cream or near-black letters read better on a color. */
function inkOn(hex: string): string {
  const m = hex.replace("#", "");
  const full = m.length === 3 ? [...m].map((c) => c + c).join("") : m;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255);
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const light = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  return light > 0.36 ? "#191512" : "#FFF4F0";
}

const SHAPES = [
  // Shield
  "M3 3.5h26v13.2c0 6.4-5 10.5-13 12.8C8 27.2 3 23.1 3 16.7z",
  // Roundel
  "M16 2a14 14 0 1 1 0 28 14 14 0 0 1 0-28z",
  // Six sides
  "M16 1.8 28.3 8.9v14.2L16 30.2 3.7 23.1V8.9z",
  // Patch
  "M8 3h16a5 5 0 0 1 5 5v16a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8a5 5 0 0 1 5-5z",
];

function shapeOf(school: string): string {
  let h = 0;
  for (const ch of school) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SHAPES[h % SHAPES.length];
}

export default function TeamBadge({
  school,
  color,
  size = 34,
}: {
  school: string;
  color: string | null | undefined;
  size?: number;
}) {
  const fill = color && /^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(color) ? color : "#6B5D4F";
  const code = teamCode(school);
  return (
    <svg
      className="team-badge"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      {/* The pale edge keeps a black or navy badge visible on the dark page. */}
      <path d={shapeOf(school)} fill={fill} stroke="rgba(255, 240, 225, 0.28)" strokeWidth="1.2" />
      <text
        x="16"
        y="16.6"
        textAnchor="middle"
        dominantBaseline="central"
        fill={inkOn(fill)}
        fontSize={code.length >= 4 ? 9.5 : code.length === 3 ? 12.5 : code.length === 2 ? 14 : 17}
        fontWeight="700"
        letterSpacing={code.length >= 3 ? "-0.2" : "0"}
      >
        {code}
      </text>
    </svg>
  );
}

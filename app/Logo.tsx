/**
 * The site mark: a basketball that is also a speech bubble, for a site
 * called College Basketball Talk, beside a slanted "CBB" and a quieter
 * "TALK". Colors come from the site palette, so the mark reads on the dark
 * hardwood background everywhere it appears. app/icon.svg is the same
 * mark, for the browser tab, and scripts/tweet/render.ts draws it on the
 * post graphics.
 */
export function LogoMark({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
      className="logo-mark"
    >
      <path
        d="M16 1.5a13.5 13.5 0 1 1-6.9 25.1L3 30.5l2.3-6.9A13.5 13.5 0 0 1 16 1.5z"
        fill="#D04A32"
      />
      <g
        fill="none"
        stroke="#191512"
        strokeWidth="1.7"
        strokeLinecap="round"
        transform="rotate(-18 16 15)"
      >
        <path d="M16 2.4v25.2" />
        <path d="M3.4 15h25.2" />
        <path d="M6.6 5.4c3.2 2.9 4.8 6.1 4.8 9.6s-1.6 6.7-4.8 9.6" />
        <path d="M25.4 5.4c-3.2 2.9-4.8 6.1-4.8 9.6s1.6 6.7 4.8 9.6" />
      </g>
    </svg>
  );
}

export default function Logo({ size = 28 }: { size?: number }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word" style={{ fontSize: size * 0.88 }}>
        <b>CBB</b>
        <span>TALK</span>
      </span>
    </span>
  );
}

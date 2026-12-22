"use client";

import Link from "@/app/Link";
import { usePathname } from "next/navigation";
import Logo from "./Logo";

/**
 * Season labels are part of the navigation, not decoration. The shot
 * charts describe a finished season and the ratings project the one
 * about to start, so a reader who sees only "Shot charts" and "Top 25"
 * has no way to know they aren't about the same games.
 */
const LINKS = [
  { href: "/", label: "Home", season: null, ready: true },
  {
    href: "/shot-chart",
    label: "Shot charts",
    season: "2025-26 to 2026-27",
    ready: true,
    // A player's or team's chart is part of this section too.
    also: ["/player", "/team", "/shots"],
  },
  { href: "/shot-quality", label: "Shot quality", season: "2025-26 to 2026-27", ready: true },
  { href: "/percentiles", label: "Leaderboards", season: "2025-26 to 2026-27", ready: true, also: ["/tendencies"] },
  { href: "/shot-lab", label: "Shot Lab", season: "2025-26 to 2026-27", ready: true },
  { href: "/explorer", label: "Explorer", season: "2026-27", ready: true },
  { href: "/rankings", label: "Top 25", season: "2026-27", ready: true },
  { href: "/editorial", label: "Editorial", season: null, ready: true },
] as { href: string; label: string; season: string | null; ready: boolean; also?: string[] }[];

export default function SiteNav() {
  const path = usePathname();

  return (
    <header className="siteheader">
    <a href="#main" className="skip-link">Skip to content</a>
    <nav className="sitenav" aria-label="Main">
      <Link href="/" className="sitenav-mark" aria-label="CBB home">
        <Logo size={26} />
      </Link>

      <ul>
        {LINKS.filter((l) => l.href !== "/").map((l) => {
          const active = [l.href, ...(l.also ?? [])].some((h) => path === h || path.startsWith(`${h}/`));

          if (!l.ready) {
            return (
              <li key={l.href}>
                <span className="sitenav-link is-pending" aria-disabled="true">
                  {l.label}
                  <span className="sitenav-season">{l.season}</span>
                </span>
              </li>
            );
          }

          return (
            <li key={l.href}>
              <Link
                href={l.href}
                className={`sitenav-link${active ? " is-active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                {l.label}
                {l.season && (
                  <span className="sitenav-season">{l.season}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>

      <a
        href="https://x.com/Cbbtalkdotcom"
        className="sitenav-follow"
        target="_blank"
        rel="noopener noreferrer"
        aria-label="Follow @Cbbtalkdotcom on X"
      >
        <svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
          <path
            fill="currentColor"
            d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"
          />
        </svg>
        Follow
      </a>
    </nav>
    </header>
  );
}

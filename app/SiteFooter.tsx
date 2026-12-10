import Link from "@/app/Link";
import Logo from "./Logo";

const COLUMNS = [
  {
    title: "Ratings",
    links: [
      { href: "/rankings", label: "Top 25" },
      { href: "/rankings/all", label: "All teams" },
      { href: "/rankings/conferences", label: "Conferences" },
      { href: "/method", label: "How it works" },
    ],
  },
  {
    title: "Shots",
    links: [
      { href: "/shot-chart", label: "Shot charts" },
      { href: "/shot-quality", label: "Shot quality" },
      { href: "/percentiles", label: "Leaderboards" },
      { href: "/shot-lab", label: "Shot Lab" },
    ],
  },
  {
    title: "More",
    links: [
      { href: "/editorial", label: "Editorial" },
      { href: "https://x.com/Cbbtalkdotcom", label: "@Cbbtalkdotcom on X", external: true },
    ],
  },
] as { title: string; links: { href: string; label: string; external?: boolean }[] }[];

/** The footer under every page: the same sections as the header, and where the data comes from. */
export default function SiteFooter() {
  return (
    <footer className="sitefoot">
      <div className="sitefoot-in">
        <div className="sitefoot-brand">
          <Logo size={26} />
          <p>College basketball ratings and a shot chart for every Division I team and player.</p>
        </div>
        {COLUMNS.map((c) => (
          <nav key={c.title} aria-label={c.title}>
            <h2>{c.title}</h2>
            <ul>
              {c.links.map((l) => (
                <li key={l.href}>
                  {l.external ? (
                    <a href={l.href} target="_blank" rel="noopener noreferrer">
                      {l.label}
                    </a>
                  ) : (
                    <Link href={l.href}>{l.label}</Link>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
        <p className="sitefoot-credit">
          Box scores and shot locations from CollegeBasketballData; 2026&ndash;27 team stats from NCAA.com.
          Shot locations are recorded courtside, accurate to roughly a foot.
        </p>
      </div>
    </footer>
  );
}

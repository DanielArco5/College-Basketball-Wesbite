import Link from "@/app/Link";

const TABS = [
  { key: "percentiles", href: "/percentiles", label: "Percentile rankings" },
  { key: "tendencies", href: "/tendencies", label: "Tendencies" },
] as const;

/** The two leaderboard pages, as tabs under the title. */
export default function LeaderTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="rank-tabs" aria-label="Leaderboards">
      {TABS.map((t) => (
        <Link key={t.key} href={t.href} className={t.key === active ? "is-active" : ""} aria-current={t.key === active ? "page" : undefined}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

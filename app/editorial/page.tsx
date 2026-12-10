import Link from "@/app/Link";
import { getArticles, longDate } from "@/lib/editorial";
import "@/app/rankings/rankings.css";
import "./editorial.css";

export const metadata = {
  title: "Editorial",
  description: "Articles on college basketball from CBB: what the numbers on this site say, and what they don't.",
};

export default function EditorialPage() {
  const articles = getArticles();
  return (
    <main id="main" className="rank">
      <header>
        <span className="rank-season">From CBB</span>
        <h1>Editorial</h1>
        <p className="rank-lede">
          Articles on college basketball: what the numbers on this site say, and what they don&rsquo;t.
        </p>
        <p className="rank-lede">
          Each piece in the series below takes one statistic, says what it answers, shows it working on a real
          player or team, and then says what it cannot tell you. Figures are from this site&rsquo;s own data
          through the end of November of the 2026-27 season unless noted. Last season means 2025-26.
        </p>
      </header>
      {articles.length === 0 ? (
        <p className="rank-note">Nothing published yet.</p>
      ) : (
        <ul className="ed-list">
          {articles.map((a) => (
            <li key={a.slug}>
              <p className="ed-meta">
                {longDate(a.date)}
                {a.author && ` · ${a.author}`} · {a.minutes} min read
              </p>
              <h2>
                <Link href={`/editorial/${a.slug}`}>{a.title}</Link>
              </h2>
              {a.summary && <p className="ed-summary">{a.summary}</p>}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

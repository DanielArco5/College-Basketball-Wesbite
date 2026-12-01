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
    <main className="rank">
      <header>
        <span className="rank-season">From CBB</span>
        <h1>Editorial</h1>
        <p className="rank-lede">
          Articles on college basketball: what the numbers on this site say, and what they don&rsquo;t.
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

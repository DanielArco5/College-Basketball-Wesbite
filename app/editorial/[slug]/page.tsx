import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/app/Link";
import { getArticle, getArticles, longDate } from "@/lib/editorial";
import "@/app/rankings/rankings.css";
import "../editorial.css";

/** A static export can't have a route with no pages, so before the first
 *  article is published this one stands in. Nothing links to it. */
const PLACEHOLDER = "soon";

// One page per Markdown file in content/editorial.
export function generateStaticParams() {
  const articles = getArticles();
  return articles.length ? articles.map((a) => ({ slug: a.slug })) : [{ slug: PLACEHOLDER }];
}

export const dynamicParams = false;

export async function generateMetadata({ params }: PageProps<"/editorial/[slug]">): Promise<Metadata> {
  const article = getArticle((await params).slug);
  if (!article) return { title: "Editorial", robots: { index: false } };
  return { title: article.title, description: article.summary || undefined };
}

export default async function ArticlePage({ params }: PageProps<"/editorial/[slug]">) {
  const { slug } = await params;
  const article = getArticle(slug);
  if (!article && slug === PLACEHOLDER) {
    return (
      <main id="main" className="rank">
        <header>
          <h1>Editorial</h1>
          <p className="rank-lede">
            Nothing published yet. <Link href="/editorial">Back to Editorial</Link>
          </p>
        </header>
      </main>
    );
  }
  if (!article) notFound();
  return (
    <main id="main" className="rank ed-article">
      <header>
        <Link href="/editorial" className="rank-season">
          Editorial
        </Link>
        <h1>{article.title}</h1>
        <p className="ed-meta">
          {longDate(article.date)}
          {article.author && ` · ${article.author}`} · {article.minutes} min read
        </p>
      </header>
      {/* The article's own Markdown, written by the site's owner and rendered at build time. */}
      <div className="ed-body" dangerouslySetInnerHTML={{ __html: article.html }} />
      <p className="ed-back">
        <Link href="/editorial">All articles</Link>
      </p>
    </main>
  );
}

/**
 * The Editorial section: articles written as Markdown files in
 * content/editorial/. Build time only, like lib/static-data.ts.
 *
 * One file per article, named for its address: my-first-piece.md is
 * served at /editorial/my-first-piece/. It starts with a short header:
 *
 *     ---
 *     title: The headline
 *     date: 2026-12-01
 *     author: Daniel
 *     summary: One or two sentences for the list page and link previews.
 *     order: 2        (optional: place among pieces dated the same day)
 *     ---
 *
 *     The article, in Markdown.
 *
 * `draft: true` in the header keeps a piece off the site. Images go in
 * public/articles/ and are written ![caption](/articles/name.png).
 */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { marked } from "marked";

const DIR = join(process.cwd(), "content", "editorial");

export type Article = {
  slug: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  author: string | null;
  summary: string;
  html: string;
  minutes: number;
  /** Place within a series published on one day; lower comes first. */
  order: number;
};

let cache: Article[] | null = null;

/** Published articles, newest first. */
export function getArticles(): Article[] {
  if (cache) return cache;
  const out: Article[] = [];
  for (const file of existsSync(DIR) ? readdirSync(DIR) : []) {
    if (!file.endsWith(".md")) continue;
    const raw = readFileSync(join(DIR, file), "utf8");
    const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
    const head: Record<string, string> = {};
    for (const line of (m?.[1] ?? "").split(/\r?\n/)) {
      const i = line.indexOf(":");
      if (i > 0) head[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim().replace(/^["']|["']$/g, "");
    }
    if (head.draft === "true") continue;
    const body = m ? raw.slice(m[0].length) : raw;
    const slug = file.replace(/\.md$/, "");
    // Without a headline in the header, the file's name stands in.
    const title = head.title || slug.replace(/-/g, " ");
    out.push({
      slug,
      title,
      date: /^\d{4}-\d{2}-\d{2}$/.test(head.date ?? "") ? head.date : "",
      author: head.author || null,
      summary: head.summary ?? "",
      html: marked.parse(body, { async: false }),
      order: Number(head.order) || 0,
      minutes: Math.max(1, Math.round(body.split(/\s+/).filter(Boolean).length / 230)),
    });
  }
  cache = out.sort((a, b) => b.date.localeCompare(a.date) || a.order - b.order || a.title.localeCompare(b.title));
  return cache;
}

export const getArticle = (slug: string) => getArticles().find((a) => a.slug === slug);

/** "December 1, 2026" for 2026-12-01. */
export function longDate(date: string) {
  return date
    ? new Date(`${date}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })
    : "";
}

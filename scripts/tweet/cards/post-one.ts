/**
 * Post one approved card from scripts/tweet/cards/queue to X: the text and
 * image, then the site link as a reply. Used by the one-time workflow
 * .github/workflows/holiday-posts.yml (Dec 25, 2026) while the owner's
 * laptop is closed. This is not the paused daily posting.
 *
 *   npx tsx scripts/tweet/cards/post-one.ts vanderbilt [--dry]
 *
 * queue/<name>.txt is the post, a line "Reply underneath:", then the
 * reply; queue/<name>.png is the card; queue/<name>.alt its alt text.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { authHeader, xCredentials } from "../x";

const [name, flag] = process.argv.slice(2);
if (!name || !/^[a-z-]+$/.test(name)) throw new Error("usage: post-one.ts <name> [--dry]");
const dir = join(import.meta.dirname, "queue");
const [text, reply] = readFileSync(join(dir, `${name}.txt`), "utf8").split("Reply underneath:").map((s) => s.trim());
const alt = readFileSync(join(dir, `${name}.alt`), "utf8").trim();
const png = readFileSync(join(dir, `${name}.png`));
if (!text || /https?:/.test(text) || !/collegebasketballtalk\.com/.test(reply ?? "")) throw new Error("text or reply is not as expected");
console.log(`${text}\n---\n${reply}\n---\nalt: ${alt}\nimage: ${png.length} bytes`);

const creds = xCredentials();
if ("missing" in creds) throw new Error(`missing ${creds.missing.join(", ")}`);
if (flag === "--dry") { console.log("dry run: nothing posted"); process.exit(0); }

const API = "https://api.x.com/2";
async function call(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { Authorization: authHeader(creds as never, "POST", url), "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const t = await res.text();
  if (!res.ok) throw new Error(`${new URL(url).pathname} ${res.status}: ${t.slice(0, 400)}`);
  return JSON.parse(t);
}
async function main() {
  const up = await call(`${API}/media/upload`, { media: png.toString("base64"), media_category: "tweet_image" });
  const mid = up.data?.id;
  if (!mid) throw new Error("no media id");
  await call(`${API}/media/metadata`, { id: mid, metadata: { alt_text: { text: alt } } }).catch((e) => console.error("alt not set:", e.message));
  const post = await call(`${API}/tweets`, { text, media: { media_ids: [mid] } });
  console.log(`POSTED https://x.com/Cbbtalkdotcom/status/${post.data.id}`);
  const rep = await call(`${API}/tweets`, { text: reply, reply: { in_reply_to_tweet_id: post.data.id } });
  console.log(`link reply ${rep.data.id}`);
}
main().catch((e) => { console.error(`POST FAILED ${name}: ${e.message}`); process.exit(1); });

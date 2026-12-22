/**
 * Sends the drafts in tweet-previews/analysis/ to X, one every 5 to 10
 * minutes, each with its card and the site link in a reply underneath.
 *
 *   tsx --env-file=.env.local scripts/analysis/post.ts            # list what would go out
 *   tsx --env-file=.env.local scripts/analysis/post.ts --post     # send them
 *   ... --only 03,07                                              # just those numbers
 *
 * Every post is written to tweet-queue/batch-<today>.log, and a draft
 * already in that log is not sent again, so a stopped run can be restarted.
 */

import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { easternDay } from "../tweet/day";
import { postWithImages, reply, SITE_URL, xCredentials, xLength } from "../tweet/x";

const args = process.argv.slice(2);
const opt = (k: string) => (args.includes(k) ? args[args.indexOf(k) + 1] : undefined);
/** --dir niche sends tweet-previews/niche/; --gap 30 waits 30 minutes between posts (default: 5 to 10). */
const DIR = `tweet-previews/${opt("--dir") ?? "analysis"}`;
/** --gap 30 is a fixed wait in minutes; --gap 22-48 picks a new random wait in that range each time. */
const GAP_RANGE = (opt("--gap") ?? "5-10").split("-").map(Number);
const gapMs = () => {
  const [lo, hi = lo] = GAP_RANGE;
  return Math.round((lo + Math.random() * (hi - lo)) * 60000);
};
/** --lead waits one gap before the first post, to carry on from an earlier run. */
const LEAD = args.includes("--lead");
const POST = args.includes("--post");
const only = args.includes("--only") ? args[args.indexOf("--only") + 1].split(",") : null;

mkdirSync("tweet-queue", { recursive: true });
const LOG = `tweet-queue/batch-${easternDay(new Date())}.log`;
const say = (s: string) => {
  console.log(s);
  if (POST) appendFileSync(LOG, s + "\n");
};
const wait = (ms: number) => new Promise((res) => setTimeout(res, ms));

async function main() {
  // Every day's log counts, so a run that carries past midnight or resumes later never resends.
  const done = existsSync("tweet-queue")
    ? readdirSync("tweet-queue")
        .filter((f) => /^batch-.*\.log$/.test(f))
        .map((f) => readFileSync(join("tweet-queue", f), "utf8"))
        .join("\n")
    : "";
  const slugs = readdirSync(DIR)
    .filter((f) => f.endsWith(".txt"))
    .map((f) => f.slice(0, -4))
    .filter((s) => !only || only.includes(s.match(/\d+/)?.[0] ?? ""))
    .filter((s) => !done.includes(` ${s}: https://`))
    .sort();
  const list = slugs.map((slug) => {
    const text = readFileSync(join(DIR, `${slug}.txt`), "utf8").split("\nReply underneath:")[0].trim();
    return { slug, text, png: readFileSync(join(DIR, `${slug}.png`)) };
  });
  for (const d of list) console.log(`--- ${d.slug} (${xLength(d.text)})\n${d.text}\n`);
  if (!POST) return;

  const creds = xCredentials();
  if ("missing" in creds) throw new Error(`missing ${creds.missing.join(", ")}`);
  say(`${list.length} posts to send from ${DIR}`);
  if (LEAD) {
    const ms = gapMs();
    say(`first in ${Math.round(ms / 60000)} minutes`);
    await wait(ms);
  }
  for (const [i, d] of list.entries()) {
    if (xLength(d.text) > 280 || d.text.includes("http")) {
      say(`SKIPPED ${d.slug}: too long or has a link`);
      continue;
    }
    const alt = `Card from collegebasketballtalk.com. ${d.text.replace(/\n+/g, " ")}`;
    // A network failure (the Mac waking from sleep) is retried; any answer from X is not.
    let id = "";
    for (let tries = 0; ; tries++) {
      try {
        id = await postWithImages(creds, d.text, [d.png], [alt]);
        break;
      } catch (e) {
        if (tries >= 8 || !(e instanceof Error) || !/fetch failed/.test(e.message)) throw e;
        say(`network down, retrying ${d.slug} in 2 minutes`);
        await wait(120000);
      }
    }
    const r = await reply(creds, id, SITE_URL).catch((e) => `reply failed: ${e instanceof Error ? e.message : e}`);
    say(`${new Date().toISOString()} ${d.slug}: https://x.com/i/status/${id} reply ${r}`);
    if (i < list.length - 1) {
      const ms = gapMs();
      say(`next in ${Math.round(ms / 60000)} minutes`);
      await wait(ms);
    }
  }
  say("done");
}

main().catch((e) => {
  say(`STOPPED: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
});

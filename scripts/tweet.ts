/**
 * Posts for the site's X (Twitter) account.
 *
 *   npm run tweet -- shooters                 # preview yesterday's hot and cold shooters
 *   npm run tweet -- teams                    # ... and hot and cold shooting teams
 *   npm run tweet -- shooters --date 2026-11-14
 *   npm run tweet -- chart --team "Alabama"   # a team's season shot chart (by hand only)
 *   npm run tweet -- auto --post              # what the scheduled job runs
 *
 * Without --post nothing is sent: the images and the text are written to
 * tweet-previews/ to look at. With --post it goes out, and needs the four X_
 * values described in scripts/tweet/x.ts.
 *
 * Each daily post is three images: the list of five hottest and five
 * coldest, then the game shot chart of the hottest and of the coldest.
 *
 * `auto` posts whatever is due and nothing twice, each for yesterday and
 * each once the day's full import (scripts/due.ts) is done:
 *   shooters  from 6 a.m. Eastern
 *   teams     from noon Eastern
 * What's been posted is remembered in ingest_checkpoints (jobs
 * tweet:shooters and tweet:teams). Read-only otherwise, and no
 * CollegeBasketballData calls.
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { toPng } from "./tweet/render";
import { easternDay } from "./tweet/day";
import { shootersPost, teamsPost } from "./tweet/shooters";
import { teamChartPost } from "./tweet/team-chart";
import { postWithImages, xCredentials, xLength } from "./tweet/x";

const SEASON = 2027;

const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"), {
  auth: { persistSession: false },
});

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(name);
const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const POST = flag("--post");

async function main() {
  const kind = args[0];
  if (kind === "shooters" || kind === "teams") await daily(kind, option("--date") ?? easternDay(daysAgo(1)), false);
  else if (kind === "chart") await chart(option("--date") ?? easternDay(daysAgo(1)));
  else if (kind === "auto") await auto();
  else {
    console.error("Usage: npm run tweet -- shooters|teams|chart|auto [--date YYYY-MM-DD] [--team NAME] [--post]");
    process.exit(1);
  }
}

/** Post what's due. One failing doesn't stop the other. */
async function auto() {
  const hour = Number(
    new Date().toLocaleString("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }),
  );
  // Until the X account is connected the scheduled job has nothing to
  // do; that's not a failure.
  const creds = xCredentials();
  if (POST && "missing" in creds) {
    return console.log(`X isn't set up (${creds.missing.join(", ")} not set); nothing posted.`);
  }
  let failed = false;
  const attempt = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      failed = true;
      console.error(`${name}: ${err instanceof Error ? err.message : err}`);
    }
  };

  // Players in the morning, teams at midday.
  for (const [kind, from] of [["shooters", 6], ["teams", 12]] as const) {
    await attempt(kind, async () => {
      const day = easternDay(daysAgo(1));
      const posted = await checkpoint(`tweet:${kind}`);
      if (posted && posted >= day) return console.log(`${kind}: ${day} already posted.`);
      if (hour < from) return console.log(`${kind}: waiting until ${from === 12 ? "noon" : `${from} a.m.`} Eastern.`);
      // The once-a-day work (scripts/due.ts) re-imports yesterday after the
      // late games (West Coast, Hawai'i) are over. Before it, the list
      // could be missing a third of the night.
      if ((await checkpoint("daily:morning")) !== easternDay(new Date())) {
        return console.log(`${kind}: last night's games aren't all imported yet; next run.`);
      }
      await daily(kind, day, true);
    });
  }

  if (failed) process.exit(1);
}

async function daily(kind: "shooters" | "teams", day: string, record: boolean) {
  const post = await (kind === "shooters" ? shootersPost : teamsPost)(db, SEASON, day);
  if ("skip" in post) {
    console.log(`${kind}: nothing to post, ${post.skip}.`);
    // A day off is settled, not retried every hour.
    if (record && POST) await setCheckpoint(`tweet:${kind}`, day);
    return;
  }
  console.log(post.summary);
  const sent = await send(`${kind}-${day}`, post.text, post.svgs);
  if (sent && record) await setCheckpoint(`tweet:${kind}`, day);
}

/** A team's season shot chart. By hand only; the scheduled job doesn't post it. */
async function chart(day: string) {
  const post = await teamChartPost(db, SEASON, { skipTeams: [], team: option("--team"), day });
  if ("skip" in post) return console.log(`chart: nothing to post, ${post.skip}.`);
  console.log(post.summary);
  await send(`chart-${post.slug}`, post.text, [post.svg]);
}

/**
 * Post it, or with no --post write it to tweet-previews/. True only when it
 * actually went out.
 */
async function send(name: string, text: string, svgs: string[]) {
  const length = xLength(text);
  if (length > 280) throw new Error(`Post is ${length} characters; X allows 280:\n${text}`);
  const pngs = svgs.map(toPng);

  if (!POST) {
    const dir = join(process.cwd(), "tweet-previews");
    mkdirSync(dir, { recursive: true });
    const files = pngs.map((png, i) => {
      const file = `${name}${i ? `-${i + 1}` : ""}.png`;
      writeFileSync(join(dir, file), png);
      return `tweet-previews/${file}`;
    });
    writeFileSync(join(dir, `${name}.txt`), text + "\n");
    console.log(`\n${text}\n\n(${length}/280) Preview only, nothing posted. Images: ${files.join(", ")}`);
    return false;
  }

  const creds = xCredentials();
  if ("missing" in creds) {
    throw new Error(`Can't post: ${creds.missing.join(", ")} not set. See scripts/tweet/x.ts.`);
  }
  const id = await postWithImages(creds, text, pngs);
  console.log(`\n${text}\n\nPosted: https://x.com/i/status/${id}`);
  return true;
}

// ── What's been posted (ingest_checkpoints) ────────────────────────────

async function checkpointRow(job: string) {
  const { data, error } = await db
    .from("ingest_checkpoints")
    .select("cursor,updated_at")
    .eq("job", job)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data as { cursor: string | null; updated_at: string } | null;
}

async function checkpoint(job: string) {
  return (await checkpointRow(job))?.cursor ?? null;
}

async function setCheckpoint(job: string, cursor: string) {
  const { error } = await db
    .from("ingest_checkpoints")
    .upsert({ job, cursor, updated_at: new Date().toISOString() }, { onConflict: "job" });
  // The post is already out; say so loudly, since the next run will repeat it.
  if (error) throw new Error(`Posted, but couldn't record it (${error.message}). The next run may post it again.`);
}

// ── Dates ──────────────────────────────────────────────────────────────

function daysAgo(n: number) {
  return new Date(Date.now() - n * 86_400_000);
}

function env(name: string) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing ${name}`);
  return v;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

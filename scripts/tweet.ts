/**
 * Posts for the site's X (Twitter) account.
 *
 *   npm run tweet -- shooters                 # preview yesterday's ten hottest shooters (The Hot Hand)
 *   npm run tweet -- teams                    # ... and the hot and cold shooting teams (Hot & Cold)
 *   npm run tweet -- zones                    # hottest shooter from every zone, last full week
 *   npm run tweet -- zones --day 2026-11-29   # the same for one day (by hand only)
 *   npm run tweet -- shooters --date 2026-11-14
 *   npm run tweet -- week                     # shooter of the week: the last full Monday to Sunday
 *   npm run tweet -- week --date 2026-11-29   # ... through that day
 *   npm run tweet -- movers                   # biggest movers in our rankings over the week
 *   npm run tweet -- ratings                  # our top 25, the weekly ratings graphic
 *   npm run tweet -- versus --a Texas --b Vanderbilt [--pick Texas]
 *                                             # The Verdict: two teams in one image, and a pick (by hand only)
 *   npm run tweet -- duel --a "Utah State" --b "BYU" [--last 5]
 *                                             # one game, both teams' shots and where the points came from (by hand only)
 *   npm run tweet -- chart --team "Alabama"   # a team's season shot chart (by hand only)
 *   npm run tweet -- auto --post              # what the scheduled job runs
 *
 * Without --post nothing is sent: the images and the text are written to
 * tweet-previews/ to look at. With --post it goes out, and needs the four X_
 * values described in scripts/tweet/x.ts.
 *
 * The players post (The Hot Hand) is the ten hottest and the hottest's
 * game shot chart: never a cold night by name. The teams post (Hot & Cold)
 * is five hottest, five coldest and a game shot chart of each.
 *
 * `auto` posts whatever is due and nothing twice. One post a day, for
 * yesterday, once the day's full import (scripts/due.ts) is done:
 *   shooters  from 6 a.m. Eastern
 * (the teams post, Hot & Cold, is by hand only since December 2026: two
 * automatic posts a day crowded the feed and neither was being read),
 * and once a week, from Monday:
 *   ratings   from 9 a.m. Eastern: our top 25
 *   week      from 10 a.m. Eastern: the shooter of the week, Monday to Sunday
 *   movers    from 2 p.m. Eastern: the rankings' biggest risers and fallers
 *   zones     from 4 p.m. Eastern: the week's hottest shooter from every zone
 * What's been posted is remembered in ingest_checkpoints (jobs
 * tweet:shooters, tweet:ratings, tweet:zones, tweet:week and tweet:movers). Read-only otherwise, and no
 * CollegeBasketballData calls.
 */

import { midRangePost, threesPost } from "./tweet/finding";
import { drafts } from "./tweet/drafts";
import { findPost, type Candidate, type Posted } from "./tweet/find";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { toPng } from "./tweet/render";
import { easternDay } from "./tweet/day";
import { moversPost } from "./tweet/movers";
import { ratingsPost } from "./tweet/ratings";
import { versusPost } from "./tweet/versus";
import { duelPost } from "./tweet/duel";
import { shootersPost, teamsPost, weekPost } from "./tweet/shooters";
import { teamChartPost } from "./tweet/team-chart";
import { postWithImages, reply, splitLink, xCredentials, xLength } from "./tweet/x";
import { zonesPost } from "./tweet/zones";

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
  if (kind === "shooters" || kind === "teams") // By hand for yesterday, the players post counts as the day's, so the scheduled job doesn't send it again.
  await daily(kind, option("--date") ?? easternDay(daysAgo(1)), kind === "shooters" && !option("--date"));
  else if (kind === "zones" && option("--day")) await zonesDay(option("--day")!);
  else if (kind === "week" || kind === "zones") {
    // By hand: the last full Monday-to-Sunday week, and with --post it
    // counts as this week's, so the scheduled job doesn't send it again.
    const sunday = addDays(lastMonday(), -1);
    const end = option("--date") ?? sunday;
    await weekly(kind, end, end === sunday, lastMonday());
  }
  else if (kind === "movers" || kind === "ratings") // By hand for today, it counts as this week's.
    await weekly(kind, option("--date") ?? easternDay(new Date()), !option("--date"), lastMonday());
  else if (kind === "duel") {
    // By hand only: one game, both teams' shots in one image.
    //   npm run tweet -- duel --a "Utah State" --b "BYU" [--last 5] [--tag "THE NAME"] [--where "Provo, December 9."] [--caption "..."]
    const [a, b] = [option("--a"), option("--b")];
    if (!a || !b) throw new Error('Usage: npm run tweet -- duel --a "Utah State" --b "BYU" [--last 5] [--tag "..."] [--where "..."] [--caption "..."] [--post]');
    const post = await duelPost(db, SEASON, { a, b, lastMinutes: option("--last") ? Number(option("--last")) : undefined, tag: option("--tag"), where: option("--where"),
      turnovers: option("--turnovers") ? (option("--turnovers")!.split(",").map(Number) as [number, number]) : undefined });
    if ("skip" in post) return console.log(`duel: nothing to post, ${post.skip}.`);
    console.log(post.summary);
    // A caption written for the occasion replaces the plain one; "\n" in it is a line break.
    const caption = option("--caption")?.replace(/\\n/g, "\n");
    await send(`duel-${post.slug}`, caption ?? post.text, post.svgs);
  }
  else if (kind === "versus") {
    // By hand only: which two teams is a call about the day's news.
    const [a, b] = [option("--a"), option("--b")];
    if (!a || !b) throw new Error('Usage: npm run tweet -- versus --a "Texas" --b "Vanderbilt" [--pick "Texas"] [--status "unbeaten"] [--post]');
    const post = versusPost(SEASON, { a, b, pick: option("--pick"), status: option("--status"), detail: flag("--detail"), caption: option("--caption")?.replace(/\\n/g, "\n") });
    if ("skip" in post) return console.log(`versus: nothing to post, ${post.skip}.`);
    console.log(post.summary);
    await send(`versus-${post.slug}`, post.text, post.svgs);
  }
  else if (kind === "chart") await chart(option("--date") ?? easternDay(daysAgo(1)));
  else if (kind === "drafts") {
    // By hand only, and never sent: a folder of captions and cards to post by hand.
    const dir = join(process.cwd(), "tweet-previews", "drafts");
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    // The link is kept out of every draft: it goes in a reply underneath.
    const all = drafts(SEASON).map((d) => ({ ...d, ...splitLink(d.text) }));
    all.forEach((d, i) => {
      const name = `${String(i + 1).padStart(2, "0")}-${slug(d.slug)}`;
      writeFileSync(join(dir, `${name}.png`), toPng(d.svg));
      writeFileSync(join(dir, `${name}.txt`), `${d.text}\n\nReply underneath:\n${d.link}\n`);
      console.log(`\n── ${name} (${xLength(d.text)}/280) ──\n${d.text}`);
    });
    // One file to paste into a chat with Claude: the brief, then every draft.
    const brief = [
      "# CBB Talk: post drafts to sharpen",
      "",
      `Generated ${new Date().toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/New_York" })} from collegebasketballtalk.com's own data. Every number below is computed, not remembered: keep the numbers exactly as written.`,
      "",
      "## What I want from you",
      "",
      "Rewrite each draft below into two or three stronger versions for X (Twitter). Keep what is true, improve the hook.",
      "",
      "## The account",
      "",
      "- @Cbbtalkdotcom, the account of collegebasketballtalk.com: shot charts, shot quality and ratings for Division I men's basketball.",
      "- Each post goes out with one image (named beside each draft). The site link is never in the post: it goes in a reply underneath.",
      "",
      "## Rules",
      "",
      "- 280 characters at most, and no link in the post. Short beats long; the image carries the detail.",
      "- One number against one comparison. Lead with the finding, not the method.",
      "- Do not change, round differently or add any number, record or name. If a line needs a fact that is not here, leave it out.",
      "- Nothing unkind about a player by name. Teams are fair game.",
      "- Do not claim what shot data cannot see: intent, play types, injuries, effort.",
      "- No hashtags, no emoji strings, no 'BREAKING'. Plain, confident, a little dry.",
      "- Formats that have worked for accounts like this: a loaded question, 'Imagine...', 'We live in a world where...', one player against a whole team, a small club, a deadpan last line.",
      "",
      "## Drafts",
      "",
    ];
    const body = all.flatMap((d, i) => {
      const name = `${String(i + 1).padStart(2, "0")}-${slug(d.slug)}`;
      return [`### ${i + 1}. ${d.slug.replace(/-/g, " ")}`, "", `Image: ${name}.png`, "", "```", d.text, "```", ""];
    });
    writeFileSync(join(dir, "drafts-for-claude.md"), [...brief, ...body].join("\n"));
    console.log(`\n${all.length} drafts written to ${dir}, with drafts-for-claude.md to paste into a chat. Nothing posted.`);
  }
  else if (kind === "finding") {
    // By hand only: a one-off finding from the exported data.
    //   npm run tweet -- finding                  mid-range share against records
    //   npm run tweet -- finding --about threes   the top three-point shooter against whole teams
    const about = option("--about") ?? "mid-range";
    const post = about === "threes" ? threesPost(SEASON) : midRangePost(SEASON);
    if ("skip" in post) return console.log(`finding: nothing to post, ${post.skip}.`);
    console.log(post.summary);
    await send(`finding-${about}-${easternDay(new Date())}`, post.text, post.svgs);
  }
  else if (kind === "find") await (flag("--approve") ? approveFind() : flag("--skip") ? skipFind() : find(option("--date") ?? easternDay(daysAgo(1))));
  else if (kind === "auto") await auto();
  else {
    console.error("Usage: npm run tweet -- shooters|teams|zones|week|movers|ratings|versus|chart|auto [--date YYYY-MM-DD] [--team NAME] [--post]");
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

  // One post a day: the players. The teams post is by hand only.
  for (const [kind, from] of [["shooters", 6]] as const) {
    await attempt(kind, async () => {
      const day = easternDay(daysAgo(1));
      const posted = await checkpoint(`tweet:${kind}`);
      if (posted && posted >= day) return console.log(`${kind}: ${day} already posted.`);
      if (hour < from) {
        return console.log(`${kind}: waiting until ${from} a.m. Eastern.`);
      }
      // The once-a-day work (scripts/due.ts) re-imports yesterday after the
      // late games (West Coast, Hawai'i) are over. Before it, the list
      // could be missing a third of the night.
      if (!(await nightImported(hour, from + 4))) {
        return console.log(`${kind}: last night's games aren't all imported yet; next run.`);
      }
      await daily(kind, day, true);
    });
  }

  // Once a week, from Monday: the shooter of the week (the seven days
  // through Sunday) mid-morning, the rankings' biggest movers mid-afternoon.
  // A Monday that's missed is made up on the next run, any day.
  const monday = lastMonday();
  for (const [kind, from] of [["ratings", 9], ["week", 10], ["movers", 14], ["zones", 16]] as const) {
    await attempt(kind, async () => {
      const posted = await checkpoint(`tweet:${kind}`);
      if (posted && posted >= monday) return console.log(`${kind}: this week's already posted.`);
      if (easternDay(new Date()) === monday && hour < from) {
        return console.log(`${kind}: waiting until ${from > 12 ? `${from - 12} p.m.` : `${from} a.m.`} Eastern.`);
      }
      // Only on the Monday itself can Sunday's late games still be missing.
      const ranking = kind === "movers" || kind === "ratings";
      if (!ranking && easternDay(new Date()) === monday && !(await nightImported(hour, from + 2))) {
        return console.log(`${kind}: last night's games aren't all imported yet; next run.`);
      }
      // The week is the seven days before its Monday.
      await weekly(kind, ranking ? easternDay(new Date()) : addDays(monday, -1), true, monday);
    });
  }

  if (failed) process.exit(1);
}

/**
 * Whether last night's games are all in. The daily job marks its
 * once-a-day import done (scripts/due.ts), and that's the sure sign. But
 * that mark depends on three steps all succeeding, and a post shouldn't
 * be lost to one of them: from `giveUp` o'clock Eastern, it's enough
 * that the shot import has reached yesterday.
 */
async function nightImported(hour: number, giveUp: number) {
  if ((await checkpoint("daily:morning")) === easternDay(new Date())) return true;
  const reached = await checkpoint(`shots:${SEASON}`);
  return hour >= giveUp && !!reached && reached >= easternDay(daysAgo(1));
}

/** One day's zone leaders, by hand only; the scheduled post is the week's. */
async function zonesDay(day: string) {
  const post = await zonesPost(db, SEASON, day, false);
  if ("skip" in post) return console.log(`zones: nothing to post, ${post.skip}.`);
  console.log(post.summary);
  await send(`zones-day-${day}`, post.text, post.svgs);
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

/** `day` is the last day of the week for the shooters, the day of the ranking for the movers and the ratings. */
async function weekly(kind: "week" | "movers" | "zones" | "ratings", day: string, record: boolean, monday = "") {
  const post =
    kind === "week"
      ? await weekPost(db, SEASON, addDays(day, -6), day)
      : kind === "zones"
        ? await zonesPost(db, SEASON, day, true)
        : kind === "ratings"
          ? await ratingsPost(db, SEASON, day)
          : await moversPost(db, SEASON, day);
  if ("skip" in post) {
    console.log(`${kind}: nothing to post, ${post.skip}.`);
    // Settled for the week, unless it only needs more days to pass.
    if (record && POST && !("later" in post && post.later)) await setCheckpoint(`tweet:${kind}`, monday);
    return;
  }
  console.log(post.summary);
  const sent = await send(`${kind}-${day}`, post.text, post.svgs);
  if (sent && record) await setCheckpoint(`tweet:${kind}`, monday);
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
async function send(name: string, caption: string, svgs: string[]) {
  // The link never rides in the post: it goes out as a reply underneath.
  const { text, link } = splitLink(caption);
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
    writeFileSync(join(dir, `${name}.txt`), `${text}\n\nReply underneath:\n${link}\n`);
    console.log(`\n${text}\n\nReply underneath: ${link}\n\n(${length}/280) Preview only, nothing posted. Images: ${files.join(", ")}`);
    return false;
  }

  const creds = xCredentials();
  if ("missing" in creds) {
    throw new Error(`Can't post: ${creds.missing.join(", ")} not set. See scripts/tweet/x.ts.`);
  }
  const id = await postWithImages(creds, text, pngs);
  console.log(`\n${text}\n\nPosted: https://x.com/i/status/${id}`);
  // The post is out either way; a reply that fails is reported, not fatal.
  try {
    console.log(`Link reply: https://x.com/i/status/${await reply(creds, id, link)}`);
  } catch (err) {
    console.error(`The post went out but the link reply did not: ${err instanceof Error ? err.message : err}`);
  }
  return true;
}

// ── The nightly find (scripts/tweet/find.ts) ───────────────────────────
//
//   npm run tweet -- find              pick last night's find and queue it for approval
//   npm run tweet -- find --approve    post what's queued: image and caption, then the link as a reply
//   npm run tweet -- find --skip       drop what's queued without posting
//
// Nothing is posted until it is approved. The queue is tweet-queue/:
// pending.json and pending.png are the post awaiting a yes, history.json
// is what has gone out (it feeds the no-repeat rules), log.txt is every
// candidate the last run looked at and why it passed each over.

const QUEUE = join(process.cwd(), "tweet-queue");
type Pending = Omit<Candidate, "svg"> & { day: string; backup: string | null };

function history(): Posted[] {
  const file = join(QUEUE, "history.json");
  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Posted[]) : [];
}

async function find(day: string) {
  // Never from stale data: last night's games must all be in.
  if (day === easternDay(daysAgo(1)) && (await checkpoint("daily:morning")) !== easternDay(new Date())) {
    return console.log("find: last night's import hasn't finished (daily:morning isn't today's). Nothing queued.");
  }
  if (existsSync(join(QUEUE, "PAUSED"))) return console.log("find: posting is paused (tweet-queue/PAUSED exists). Nothing queued.");
  const found = await findPost(db, SEASON, day, history());
  mkdirSync(QUEUE, { recursive: true });
  writeFileSync(join(QUEUE, "log.txt"), found.log.join("\n") + "\n");
  console.log(found.log.join("\n"));
  for (const f of ["pending.json", "pending.png", "backup.png"]) rmSync(join(QUEUE, f), { force: true });
  if (!found.pick) return;
  const { svg, ...rest } = found.pick;
  const length = xLength(rest.text);
  if (length > 280) throw new Error(`Post is ${length} characters; X allows 280:\n${rest.text}`);
  writeFileSync(join(QUEUE, "pending.png"), toPng(svg));
  if (found.backup) writeFileSync(join(QUEUE, "backup.png"), toPng(found.backup.svg));
  const pending: Pending = { ...rest, day, backup: found.backup?.label ?? null };
  writeFileSync(join(QUEUE, "pending.json"), JSON.stringify(pending, null, 2) + "\n");
  console.log(`\n${rest.text}\n\nReply: ${rest.link}\nAlt: ${rest.alt}\n\n(${length}/280) Queued for approval, nothing posted. Image: tweet-queue/pending.png`);
}

async function approveFind() {
  const file = join(QUEUE, "pending.json");
  if (!existsSync(file)) return console.log("find: nothing is queued.");
  if (existsSync(join(QUEUE, "PAUSED"))) return console.log("find: posting is paused (tweet-queue/PAUSED exists).");
  const p = JSON.parse(readFileSync(file, "utf8")) as Pending;
  const log = history();
  const today = easternDay(new Date());
  if (log.some((h) => h.day === p.day && h.detector === p.detector && h.teamId === p.teamId && h.playerId === p.playerId)) {
    return console.log("find: this one has already been posted.");
  }
  // One find a day, at most.
  if (log.some((h) => h.posted === today)) return console.log("find: one has already gone out today.");
  const creds = xCredentials();
  if ("missing" in creds) throw new Error(`Can't post: ${creds.missing.join(", ")} not set.`);
  const id = await postWithImages(creds, p.text, [readFileSync(join(QUEUE, "pending.png"))], [p.alt]);
  console.log(`\n${p.text}\n\nPosted: https://x.com/i/status/${id}`);
  // Recorded before the reply, so a failed reply can't lead to a second post.
  log.push({ day: p.day, detector: p.detector, teamId: p.teamId, playerId: p.playerId, score: p.score, posted: today, id });
  writeFileSync(join(QUEUE, "history.json"), JSON.stringify(log, null, 2) + "\n");
  for (const f of ["pending.json", "pending.png", "backup.png"]) rmSync(join(QUEUE, f), { force: true });
  try {
    console.log(`Link reply: https://x.com/i/status/${await reply(creds, id, p.link)}`);
  } catch (err) {
    console.error(`The post is up but the link reply failed: ${err instanceof Error ? err.message : err}`);
  }
}

function skipFind() {
  for (const f of ["pending.json", "pending.png", "backup.png"]) rmSync(join(QUEUE, f), { force: true });
  console.log("find: queue cleared, nothing posted.");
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

function addDays(day: string, n: number) {
  return new Date(Date.parse(`${day}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** The most recent Monday, today included, as an Eastern date. */
function lastMonday() {
  const today = easternDay(new Date());
  const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 0 Sunday
  return addDays(today, -((weekday + 6) % 7));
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

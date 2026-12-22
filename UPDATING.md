# Updating the site

Most of it updates itself. This is what you do by hand, and where.

## Runs on its own (GitHub Actions)

| What | When | Where to check |
|---|---|---|
| Shot charts and Top 25: today's finished games | Several times a day (scheduled hourly; GitHub runs about 4) | GitHub → Actions → **Daily update** |
| Box scores, player stats, yesterday's late games | Once a day, in the first run after 3 a.m. ET; retried by the next run if it fails | GitHub → Actions → **Daily update** |
| X post: yesterday's hottest shooters (The Hot Hand) | Once a day, first run after 6 a.m. ET | The **Post to X** step of Daily update |
| X posts, weekly: our top 25, shooter of the week, biggest movers, hottest from every zone | Mondays, from 9 a.m. ET | Same |

To run either job now: Actions → pick the job → **Run workflow**. Running
Daily update by hand also pulls in today's games that have finished.
GitHub's scheduled runs often start late, sometimes by hours.
A red ✗ there means a run failed; click it to see why. The site keeps
showing the last good data in the meantime.

## Rebuild the static site

**It rebuilds itself once a night** (`.github/workflows/site.yml`, about
4:30 a.m. Eastern): export, build, deploy to Cloudflare. It needs two
repository secrets, `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
To do it now from this Mac instead, one command (about 25 minutes):

```
caffeinate -is npm run site
```


The site is plain files in `out/`, built from a snapshot of the database.
Nothing on it changes until it's rebuilt and uploaded again:

```
cd ~/Documents/cbb-website
EXPORT_SEASON=2027 npm run export-data   # this season: ~3 minutes
npm run build                            # ~15 minutes, writes out/
```

Last season (`EXPORT_SEASON=2026`, ~10 minutes) only needs exporting
again if the export script itself changed. Stop `npm run dev` before
building.

The shot quality ratings (/shot-quality) need nothing extra: the export
refits the model on every shot and re-rates every team and player each
time it runs. The math is in `lib/shot-quality.ts` and explained on the
site at /shot-quality/method.

The Explorer (/explorer) reads one file, `public/data/2027/flow.json`:
who led every game and for how long, a row per team. The 2026-27 export
writes it every time it runs (`scripts/game-flow.ts`), from the shots and
free throws already in the database, so the nightly rebuild keeps it
current with no extra step and no new API calls. It stops the export if
seconds led and seconds trailed don't match. Two things to know: opponent
ranks in it are the ratings snapshot the same export read, and neutral
floors come from the results file `npm run results` saves on the machine
doing the export. `npm run site` runs that first; the nightly job on
GitHub now does too (`npm run results -- --no-save`).

## Change the Top 25 by hand

Supabase → **Table Editor** → `top25_overrides` → **Insert row**:

- `school`: as the site spells it (`UConn`, `St. John's`, `Miami`)
- `rank`: 1–25, 26–35 for honorable mentions, `0` to drop a team
- `note`: optional; shows when someone hovers the "Our pick" tag

It shows on the site within 5 minutes. To undo, uncheck `is_active` or
delete the row. Teams you don't pin keep the formula's daily order.

## The X (Twitter) account

One-time setup, about ten minutes:

1. Sign in to the X developer site (developer.x.com) as the account
   that should post. Create an app, and add API credits: X bills per
   post, about 1.5 cents each when this was written, so roughly $3 a
   season. Check the current price there.
2. In the app's settings, set user authentication to **Read and Write**.
3. Under Keys and tokens, generate the **API Key and Secret** and the
   **Access Token and Secret**. Generate the access token *after* step 2,
   or it will be read-only.
4. GitHub → Settings → Secrets and variables → Actions → add four
   secrets: `X_API_KEY`, `X_API_SECRET`, `X_ACCESS_TOKEN`,
   `X_ACCESS_TOKEN_SECRET`. (Add the same four lines to `.env.local` to
   post from your own machine.)

Until the secrets exist, the job skips posting and nothing breaks.

See a post before it goes out; this sends nothing and saves the image
to `tweet-previews/`:

```
npm run tweet -- shooters                    # The Hot Hand: yesterday's ten hottest shooters
npm run tweet -- teams                       # yesterday's hot and cold teams (by hand only)
npm run tweet -- ratings                     # our top 25, the weekly graphic (posts itself on Mondays)
npm run tweet -- versus --a Texas --b Vanderbilt   # The Verdict: two teams in one image, and a pick (by hand only)
npm run tweet -- shooters --date 2026-11-14
npm run tweet -- zones                       # the week's hottest shooter from every zone (Mondays)
npm run tweet -- week                        # shooter of the week (posts itself on Mondays)
npm run tweet -- movers                      # biggest movers in the rankings (Mondays)
npm run tweet -- chart --team "Alabama"      # a team's season chart, by hand only
```
### The nightly find

Instead of the same post every day, this looks through last night's games
for the most unusual thing (a player scoring far more than his shots were
worth, a defense that pushed a team into an odd set of shots) and puts
forward one post. Nothing goes out until you approve it.

```
npm run tweet -- find              # pick one and queue it; posts nothing
open tweet-queue/pending.png       # look at the image; the caption is in pending.json
npm run tweet -- find --approve    # post it, then reply to it with the link
npm run tweet -- find --skip       # or throw it away
```

`tweet-queue/log.txt` lists everything it considered and why each was
passed over. To stop all of it, create an empty file named
`tweet-queue/PAUSED`; delete the file to resume. Some nights nothing is
unusual enough and it queues nothing; that is on purpose.


The players post (The Hot Hand) is the ten hottest shooters and one
game shot chart, the hottest shooter's; it never names a player for a
cold night. It is the only post that goes out every day. The teams post (Hot & Cold) is
the list and a game shot chart of the hottest and of the coldest, and
goes out only when you send it. Add `--post` to send any of them by
hand. To change the rules: the shot minimums are `MIN_SHOTS` and
`MIN_TEAM_SHOTS` in `scripts/tweet/shooters.ts`.

The Verdict (`versus`) is for the day's biggest game or storyline: two
teams' shot charts and their Looks and Makes scores in one image, and a
pick. The pick is the higher of the two in our ratings unless you add
`--pick "Vanderbilt"`. It says what the two share ("both unbeaten",
"both in our top 10") when that is true; otherwise give it with
`--status "one loss from the top of the SEC"`. It reads the exported
data, so run it after `npm run export-data`.

No post carries the site link: it goes in a reply underneath, sent
automatically.

## Free throws, points per possession

All of it is made by the export (`npm run export-data`) and needs no
step of its own:

- `data/<season>/eff.json`: free throws, possessions and how they end,
  for every team and player (`lib/efficiency.ts` has the arithmetic).

Free throws live in their own table, `free_throw_events`
(`supabase/free-throws.sql`), filled by every shot import from 2026-27
on. If a day's free throws are missing, re-import the day
(`npm run ingest -- --date 2026-11-21 --no-archive`, one API call) or,
when the raw plays are archived, `npm run backfill-free-throws -- --write`
(no API calls). 2025-26 has no free-throw events: its trips to the line
are estimated as 0.44 of attempts, and the pages say so.

Importing shots by hand: `npm run ingest -- --resume` catches the
current season up to today. `--from`/`--to` (without `--resume`) redo
specific days.

## Write an article (Editorial)

Each article is one text file in `content/editorial/`. The file's name
is its address: `duke-preview.md` appears at `/editorial/duke-preview/`.
Start it with this header, then write below it:

```
---
title: The headline
date: 2026-12-08
author: Daniel
summary: One or two sentences shown on the list page.
---

First paragraph.

## A subheading

More text. **Bold**, *italic*, [a link](https://example.com).
```

- The easy way to add one: on github.com open `content/editorial`,
  **Add file → Create new file**, name it, paste, **Commit changes**.
- Add `draft: true` to the header to keep a piece off the site.
- Pictures go in `public/articles/` and are written
  `![caption](/articles/picture.png)`.
- It shows up the next time the site is rebuilt (nightly, or
  `npm run site`). To remove an article, delete its file.

## Change code or design

Edit locally (or ask Claude), then:

```
cd ~/Documents/cbb-website
git add -A
git commit -m "what changed"
git push
```

Vercel redeploys on every push, in a minute or two.

## Never

- Commit `.env.local` (it's ignored; keep it that way).
- Put the service-role key anywhere with a `NEXT_PUBLIC_` name.

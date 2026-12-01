# Updating the site

Most of it updates itself. This is what you do by hand, and where.

## Runs on its own (GitHub Actions)

| What | When | Where to check |
|---|---|---|
| Live Wire news (ESPN, CBS Sports) | Every 3 hours | GitHub → Actions → **Live Wire news** |
| Shot charts and Top 25: today's finished games | Several times a day (scheduled hourly; GitHub runs about 4) | GitHub → Actions → **Daily update** |
| Box scores, player stats, yesterday's late games | Once a day, in the first run after 3 a.m. ET; retried by the next run if it fails | GitHub → Actions → **Daily update** |
| Scores and top scorers in the ticker | Live, every 2 minutes | Nothing to do |
| X posts: yesterday's hot and cold shooters | Once a day, first run after 6 a.m. ET | The **Post to X** step of Daily update |
| X posts: the day's team shot chart (a team that played yesterday) | Once a day, first run after noon ET | Same |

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

## Change the Top 25 by hand

Supabase → **Table Editor** → `top25_overrides` → **Insert row**:

- `school`: as the site spells it (`UConn`, `St. John's`, `Miami`)
- `rank`: 1–25, 26–35 for honorable mentions, `0` to drop a team
- `note`: optional; shows when someone hovers the "Our pick" tag

It shows on the site within 5 minutes. To undo, uncheck `is_active` or
delete the row. Teams you don't pin keep the formula's daily order.

## Post your own Live Wire item

Supabase → **Table Editor** → `live_wire_entries` → **Insert row**:

- `kind`: `injury`, `transfer`, `commitment` or `note`
- `headline`: one line
- `url`: link to the source (optional)
- `is_live`: check it, or it stays a hidden draft

Injuries from the past week run right after the scores, so a big injury
gets seen. To pull a bad auto-fetched headline, uncheck its `is_live`.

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
npm run tweet -- shooters                    # yesterday's hot and cold players
npm run tweet -- teams                       # yesterday's hot and cold teams
npm run tweet -- shooters --date 2026-11-14
npm run tweet -- zones                       # the week's hottest shooter from every zone (Mondays)
npm run tweet -- week                        # shooter of the week (posts itself on Mondays)
npm run tweet -- movers                      # biggest movers in the rankings (Mondays)
npm run tweet -- chart --team "Alabama"      # a team's season chart, by hand only
```

Each daily post is three images: the list, then the game shot chart of
the hottest and of the coldest. Add `--post` to send one by hand. To
change the rules: the shot minimums are `MIN_SHOTS` and `MIN_TEAM_SHOTS`
in `scripts/tweet/shooters.ts`. Each post ends
with a link to the site; X charged 20 cents for a post with a link when
this was written.

## Free throws, points per possession, the Shot Explorer

All of it is made by the export (`npm run export-data`) and needs no
step of its own:

- `data/<season>/eff.json`: free throws, possessions and how they end,
  for every team and player (`lib/efficiency.ts` has the arithmetic).
- `public/data/<season>/explorer.json`: one row per player for
  `/explorer`. Its columns and filters are lists in
  `app/explorer/fields.ts`; a new filter is one entry there.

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

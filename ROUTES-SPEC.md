# Route restructure — spec for the agent

Goal: no page reads `searchParams`. Reading it at all makes a route
dynamic in Next, which is what has been silently defeating every
`revalidate` in this project and generating thirty queries per view.

`lib/static-data.ts` (delivered alongside this) is the only module that
touches the exported JSON. Nothing else should read from `data/`.

---

## New routes

```
app/
  player/[id]/page.tsx          ← replaces /shot-chart?player=
  team/[id]/page.tsx            ← replaces /shot-chart?team=
  team/[id]/defense/page.tsx    ← replaces &side=defense
  rankings/page.tsx             ← drop its searchParams
  rankings/offense/page.tsx     ← replaces ?tab=offense
  rankings/defense/page.tsx     ← replaces ?tab=defense
```

The existing `/rankings/ap`, `/rankings/all` and `/rankings/conferences`
already work this way — follow their shape.

Delete `app/shot-chart/` once the new routes render correctly. Keep it
until then so there's something to compare against.

---

## The pattern, using the player page

```tsx
import { notFound } from "next/navigation";
import {
  getPlayers, getPlayer, getPlayerZones, getTeams, getTeam,
  seasonsFor, accentFor, FINISHED_SEASON, LIVE_SEASON,
} from "@/lib/static-data";

// Every page that can exist, enumerated at build time. This is what
// replaces the query string: Next writes one HTML file per id here.
export function generateStaticParams() {
  const ids = new Set<number>();
  for (const s of [FINISHED_SEASON, LIVE_SEASON] as const) {
    for (const p of getPlayers(s)) ids.add(p.id);
  }
  return [...ids].map((id) => ({ id: String(id) }));
}

export function generateMetadata({ params }: { params: { id: string } }) {
  const p = getPlayer(LIVE_SEASON, Number(params.id))
         ?? getPlayer(FINISHED_SEASON, Number(params.id));
  if (!p) return {};
  return {
    title: `${p.name} shot chart`,
    description: `Where ${p.name} shoots from and how well, zone by zone, measured against the Division I average.`,
  };
}

export default function PlayerPage({ params }: { params: { id: string } }) {
  const id = Number(params.id);
  const seasons = seasonsFor(id);
  if (seasons.length === 0) notFound();

  const season = seasons[0];            // newest season with data
  const player = getPlayer(season, id) ?? getPlayer(seasons[1]!, id);
  if (!player) notFound();

  const zones = getPlayerZones(season, id);
  const team  = getTeam(season, player.teamId);

  return (
    <PlayerView
      player={player}
      team={team}
      zones={zones}
      seasons={seasons}
      season={season}
      accent={accentFor(team)}
    />
  );
}
```

`PlayerView` is a client component holding the pieces that used to be
driven by URL params. It receives everything as props — it must never
import `static-data.ts`.

Note `params` is **not** a Promise here. That's only for dynamic routes;
with `generateStaticParams` it's a plain object.

---

## The view toggle

`?view=zones|shots` becomes component state.

```tsx
"use client";

const [view, setView] = useState<"zones" | "shots">("zones");
const [shots, setShots] = useState<number[][] | null>(null);

useEffect(() => {
  if (view !== "shots" || shots) return;
  let cancelled = false;
  fetch(`/data/${season}/shots/player-${player.id}.json`)
    .then((r) => (r.ok ? r.json() : []))
    .then((d) => { if (!cancelled) setShots(d); })
    .catch(() => { if (!cancelled) setShots([]); });
  return () => { cancelled = true; };
}, [view, shots, season, player.id]);
```

Three things that matter here:

**The dependency array is complete.** An effect missing one is how a
page ends up fetching forever — the exact failure we spent today
chasing, just on the client side instead.

**It fetches once.** The `if (view !== "shots" || shots) return;` guard
means switching back and forth doesn't refetch.

**The file is a static asset**, served by the CDN. No function runs, no
database is touched. A 404 renders an empty chart rather than throwing.

Shots arrive as `[x, y, made]` triples, so `ShotDots` needs to map them:

```ts
const dots = (shots ?? []).map(([x, y, made]) => ({ x, y, made: made === 1 }));
```

---

## Team pages

Same shape. `generateStaticParams` over `getTeams`, and
`/team/[id]/defense` is a separate route reading `getTeamZones(s, id).defense`.

Two routes rather than a toggle because the defensive view answers a
different question and deserves its own shareable URL — and because
Twitter and Google both handle paths better than they handle params.

---

## Config

`next.config.ts`:

```ts
const nextConfig = {
  output: "export",
  images: { unoptimized: true },  // the image optimiser needs a server
  trailingSlash: true,            // static hosts serve /player/123/index.html
};
```

Then remove, everywhere:

- every `export const revalidate` — meaningless without a server
- every `searchParams` prop on a page component
- anything calling `cookies()` or `headers()`

The build fails loudly on anything incompatible, so let it tell you.

---

## Redirects

Old URLs are already shared and indexed. `public/_redirects`, which both
Cloudflare Pages and Netlify read:

```
/shot-chart  /player/:player  302
/rankings    /rankings        301
```

Query-string redirects are limited on static hosts. If it won't map
cleanly, a small client-side redirect on a kept `/shot-chart` page is
the fallback: read the param in the browser, `router.replace` to the new
path. That one page being client-rendered costs nothing.

---

## Order

1. `lib/static-data.ts` in place
2. `/player/[id]` working in dev, compared against the old page
3. `/team/[id]` and `/team/[id]/defense`
4. Rankings sub-routes
5. `output: "export"`, then fix whatever the build complains about
6. `npm run build` and confirm the page count (~5,000 for 2026 plus
   ~2,000 for 2027)
7. Delete `app/shot-chart/`
8. Deploy `out/` to Cloudflare Pages

Step 5 is where surprises surface. Everything before it still runs on a
normal dev server, so it's safe to work incrementally.

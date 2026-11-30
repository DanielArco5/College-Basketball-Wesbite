/**
 * Trims the static build to what the host will take. Runs after
 * `next build`, as the second half of `npm run build`.
 *
 * Beside every page, Next writes a handful of `__next.*.txt` files: the
 * page cut into pieces, for prefetching a link before it's clicked. With
 * ~5,500 pages that is ~22,000 extra files, and Cloudflare Pages' free
 * plan stops at 20,000 files per site. The site doesn't prefetch
 * (app/Link.tsx), and when one of these is missing Next falls back to the
 * page's index.txt, which stays. So they're deleted here.
 *
 * Checked by hand on Next 16.3: with them gone, links still swap pages in
 * place. If a Next upgrade changes that, clicking a link becomes an
 * ordinary full page load, which still works.
 *
 * Fails, rather than publishing something broken, if the build has no
 * player pages or is still over the limit.
 */

import { readdirSync, rmSync, statSync } from "node:fs";
import { join } from "node:path";

const OUT = "out";
/** Cloudflare Pages, free plan. */
const FILE_LIMIT = 20_000;
/** Stop this far short of it, while there's time to do something. */
const HEADROOM = 2_000;

let removed = 0;
let kept = 0;
let players = 0;

function walk(dir: string) {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      walk(path);
    } else if (name.startsWith("__next.") && name.endsWith(".txt")) {
      rmSync(path);
      removed++;
    } else {
      kept++;
      if (name === "index.html" && dir.startsWith(join(OUT, "player"))) players++;
    }
  }
}

walk(OUT);
console.log(`out/: removed ${removed} prefetch files, ${kept} files left, ${players} player pages.`);

if (players === 0) {
  console.error(
    "No player pages were built, so data/ is empty or missing. Run `npm run export-data` for each season first.",
  );
  process.exit(1);
}
if (kept > FILE_LIMIT) {
  console.error(`That is over the host's limit of ${FILE_LIMIT} files; it would refuse the deploy.`);
  process.exit(1);
}
if (kept > FILE_LIMIT - HEADROOM) {
  console.warn(`Warning: within ${HEADROOM} files of the host's limit of ${FILE_LIMIT}.`);
}

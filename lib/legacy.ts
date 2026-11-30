/**
 * Where the old query-string URLs live now. The site used to be one
 * /shot-chart page and a tabbed home page, both steered by parameters;
 * those links are still out there, shared and indexed. A static host
 * can't read a query string, so the browser does: see LegacyRedirect.
 */

const HOME_TABS = new Set(["top25", "all", "conferences", "ap", "shots", "wire", "method"]);

const slug = (conference: string) => conference.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** The new path for an old /shot-chart?… link, or null to stay put. */
export function shotChartTarget(q: URLSearchParams): string | null {
  const season = /^\d{4}$/.test(q.get("season") ?? "") ? `#${q.get("season")}` : "";
  const player = q.get("player");
  const team = q.get("team");
  const conference = q.get("conference");

  if (conference) return `/rankings/conferences#${slug(conference)}`;
  if (team && /^\d+$/.test(team)) {
    return `/team/${team}${q.get("side") === "defense" ? "/defense" : ""}${season}`;
  }
  if (team) return "/shots"; // ?team=all was the team list
  if (player && /^\d+$/.test(player)) return `/player/${player}${season}`;
  return null;
}

/** The new path for an old /?tab=… link, or null to stay put. */
export function homeTarget(q: URLSearchParams): string | null {
  const tab = q.get("tab");
  return tab && HOME_TABS.has(tab) ? `/${tab}` : null;
}

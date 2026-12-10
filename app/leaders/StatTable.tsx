"use client";

import Link from "@/app/Link";
import { useEffect, useMemo, useState } from "react";
import { CELLS_AT, type Sheet, type SheetColumn, type SheetRow } from "./types";

export type TableKind = {
  key: string;
  label: string;
  /** "players" or "teams". */
  noun: string;
  /** Where a name links: /player/<id> or /team/<id>, plus `suffix` ("/defense"). */
  path: "player" | "team";
  suffix?: string;
};

export type TableSeason = { season: number; label: string; live: boolean; urls: Record<string, string> };

type Row = {
  id: number;
  name: string;
  sub: string;
  conf: string;
  pos: string;
  linked: boolean;
  games: number;
  minutes: number;
  fga: number;
  /** Per column: the number and the percentile, or null. */
  v: (number | null)[];
  p: (number | null)[];
};

const PAGE = 100;
const loaded = new Map<string, Promise<Sheet>>();

function decode(r: SheetRow, columns: number): Row {
  const num = (i: number) => Number(r[i]);
  // A percentile of -1 marks a column he has no number in.
  const none = (c: number) => num(CELLS_AT + 2 * c + 1) === -1;
  return {
    id: num(0),
    name: String(r[1]),
    sub: String(r[2]),
    conf: String(r[3]),
    pos: String(r[4]),
    linked: num(5) === 1,
    games: num(6),
    minutes: num(7),
    fga: num(8),
    v: Array.from({ length: columns }, (_, c) => (none(c) ? null : num(CELLS_AT + 2 * c))),
    p: Array.from({ length: columns }, (_, c) => (none(c) ? null : num(CELLS_AT + 2 * c + 1))),
  };
}

const print = (c: SheetColumn, v: number) => (v * c.format.mult).toFixed(c.format.places) + c.format.suffix;

/** Green above the middle of Division I and red below, or one warm color that deepens with "more often". */
function tint(mode: "grade" | "amount", pct: number) {
  if (mode === "amount") return `rgba(242, 154, 48, ${(0.42 * pct) / 100})`;
  const far = Math.abs(pct - 50) / 50;
  return pct >= 50 ? `rgba(77, 207, 110, ${0.34 * far})` : `rgba(233, 64, 57, ${0.34 * far})`;
}

/**
 * A leaderboard as a spreadsheet: every qualified player or team in the
 * rows, every number in the columns. Click a heading to sort by it, type
 * in a filter to narrow the rows. The choice of table and sort lives in
 * the address after the #, so a view can be linked to.
 */
export default function StatTable({
  seasons,
  kinds,
  start,
  shade,
}: {
  seasons: TableSeason[];
  kinds: TableKind[];
  /** The column sorted on arrival. */
  start: string;
  /** How cells are colored: as a grade, or as an amount with no good end. */
  shade: "grade" | "amount";
}) {
  const [kind, setKind] = useState(kinds[0].key);
  const [season, setSeason] = useState(seasons[0]?.season);
  const [sort, setSort] = useState(start);
  const [down, setDown] = useState<boolean | null>(null);
  const [show, setShow] = useState<"value" | "pct">("value");
  const [group, setGroup] = useState("");
  const [query, setQuery] = useState("");
  const [conf, setConf] = useState("");
  const [pos, setPos] = useState("");
  const [minGames, setMinGames] = useState("");
  const [minMinutes, setMinMinutes] = useState("");
  const [minShots, setMinShots] = useState("");
  const [limit, setLimit] = useState(PAGE);
  const [data, setData] = useState<{ url: string; sheet: Sheet } | null>(null);
  const [failed, setFailed] = useState(false);

  // The address decides on arrival and whenever it changes.
  useEffect(() => {
    const read = () => {
      const [k, c, s] = window.location.hash.slice(1).split("/");
      if (!kinds.some((x) => x.key === k)) return;
      setKind(k);
      if (c) {
        setSort(c);
        setDown(null);
      }
      if (seasons.some((x) => x.season === Number(s))) setSeason(Number(s));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [seasons, kinds]);

  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  const who = kinds.find((k) => k.key === kind && cur?.urls[k.key]) ?? kinds.find((k) => cur?.urls[k.key]) ?? kinds[0];
  const url = cur?.urls[who.key];

  useEffect(() => {
    if (!url) return;
    let live = true;
    if (!loaded.has(url)) {
      loaded.set(
        url,
        fetch(url).then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json() as Promise<Sheet>;
        }),
      );
    }
    loaded
      .get(url)!
      .then((sheet) => {
        if (!live) return;
        setFailed(false);
        setData({ url, sheet });
      })
      .catch(() => {
        loaded.delete(url);
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [url]);

  const sheet = data?.url === url ? data.sheet : null;
  const rows = useMemo(() => (sheet ? sheet.rows.map((r) => decode(r, sheet.columns.length)) : []), [sheet]);
  const columns = useMemo(() => sheet?.columns ?? [], [sheet]);
  const at = Math.max(0, columns.findIndex((c) => c.key === sort));
  const sorted = columns[at];
  // Best first unless told otherwise: the low end leads where low is good.
  const descending = down ?? !(show === "value" && sorted?.low);

  const isPlayers = who.path === "player";
  const has = (f: "games" | "minutes" | "fga") => rows.some((r) => r[f] >= 0);
  const confs = useMemo(() => [...new Set(rows.map((r) => r.conf).filter(Boolean))].sort(), [rows]);
  const spots = useMemo(() => [...new Set(rows.map((r) => r.pos).filter(Boolean))].sort(), [rows]);
  const groups = useMemo(() => [...new Set(columns.map((c) => c.group))], [columns]);
  // Columns of a group sit together, groups in the order they first appear.
  const visible = columns
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => !group || c.group === group)
    .sort((a, b) => groups.indexOf(a.c.group) - groups.indexOf(b.c.group) || a.i - b.i);

  const matched = useMemo(() => {
    const q = query.trim().toLowerCase();
    const least = (text: string) => (text.trim() === "" ? -Infinity : Number(text) || 0);
    const [g, m, s] = [least(minGames), least(minMinutes), least(minShots)];
    const pick = show === "pct" ? "p" : "v";
    return rows
      .filter(
        (r) =>
          (!q || r.name.toLowerCase().includes(q) || r.sub.toLowerCase().includes(q)) &&
          (!conf || r.conf === conf) &&
          (!pos || r.pos === pos) &&
          r.games >= g &&
          r.minutes >= m &&
          r.fga >= s,
      )
      .sort((a, b) => {
        const [x, y] = [a[pick][at], b[pick][at]];
        if (x == null || y == null) return (x == null ? 1 : 0) - (y == null ? 1 : 0) || a.name.localeCompare(b.name);
        return (descending ? y - x : x - y) || a.name.localeCompare(b.name);
      });
  }, [rows, query, conf, pos, minGames, minMinutes, minShots, show, at, descending]);

  if (!cur || !url) return <p className="rank-note">No table yet.</p>;

  const go = (k: string, c: string, s: number) => {
    setKind(k);
    setSort(c);
    setSeason(s);
    setLimit(PAGE);
    window.history.replaceState(null, "", `#${k}/${c}/${s}`);
  };
  const sortBy = (c: SheetColumn) => {
    if (c.key === sorted?.key) setDown(!descending);
    else {
      setDown(null);
      go(who.key, c.key, cur.season);
    }
  };
  const narrowed = () => setLimit(PAGE);
  const reset = () => {
    setQuery("");
    setConf("");
    setPos("");
    setMinGames("");
    setMinMinutes("");
    setMinShots("");
    setGroup("");
    narrowed();
  };
  const filtered = Boolean(query || conf || pos || minGames || minMinutes || minShots);

  const csv = () => {
    const head = [isPlayers ? "Player" : "Team", isPlayers ? "Team" : "Conference", ...(has("games") ? ["GP"] : []), ...(has("minutes") ? ["MIN"] : []), ...(has("fga") ? ["FGA"] : []), ...columns.flatMap((c) => [c.label, `${c.label} pctl`])];
    const quote = (v: string | number) => (typeof v === "string" && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : String(v));
    const body = matched.map((r) =>
      [r.name, r.sub, ...(has("games") ? [r.games] : []), ...(has("minutes") ? [r.minutes] : []), ...(has("fga") ? [r.fga] : []), ...columns.flatMap((c, i) => [r.v[i] == null ? "" : print(c, r.v[i]!), r.p[i] ?? ""])].map(quote).join(","),
    );
    const blob = new Blob([[head.map(quote).join(","), ...body].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${who.key}-${cur.season}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const number = (label: string, value: string, set: (v: string) => void) => (
    <label className="sheet-min">
      <span>{label}</span>
      <input
        type="number"
        inputMode="numeric"
        min={0}
        value={value}
        placeholder="Any"
        onChange={(e) => {
          set(e.target.value);
          narrowed();
        }}
      />
    </label>
  );

  const shown = matched.slice(0, limit);
  const spans = groups.map((g) => ({ g, n: visible.filter(({ c }) => c.group === g).length })).filter((s) => s.n);
  const info = [has("games") && "GP", has("minutes") && "MIN", has("fga") && "FGA"].filter(Boolean) as string[];

  return (
    <>
      <div className="rank-tools sheet-tools">
        {kinds.filter((k) => cur.urls[k.key]).length > 1 && (
          <div className="tb-kind" role="tablist" aria-label="Who is ranked">
            {kinds
              .filter((k) => cur.urls[k.key])
              .map((k) => (
                <button key={k.key} type="button" role="tab" aria-selected={k.key === who.key} className={k.key === who.key ? "on" : ""} onClick={() => { setDown(null); go(k.key, sort, cur.season); }}>
                  {k.label}
                </button>
              ))}
          </div>
        )}
        {seasons.length > 1 && (
          <label>
            <span>Season</span>
            <select value={cur.season} onChange={(e) => go(who.key, sort, Number(e.target.value))}>
              {seasons.map((s) => (
                <option key={s.season} value={s.season}>
                  {s.label}
                  {s.live ? " (so far)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          <span>{isPlayers ? "Player or team" : "Team"}</span>
          <input type="search" value={query} placeholder="Search" onChange={(e) => { setQuery(e.target.value); narrowed(); }} />
        </label>
        <label>
          <span>Conference</span>
          <select value={conf} onChange={(e) => { setConf(e.target.value); narrowed(); }}>
            <option value="">All</option>
            {confs.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </label>
        {spots.length > 1 && (
          <label>
            <span>Position</span>
            <select value={pos} onChange={(e) => { setPos(e.target.value); narrowed(); }}>
              <option value="">All</option>
              {spots.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
          </label>
        )}
        {has("games") && number("Min. games", minGames, setMinGames)}
        {has("minutes") && number("Min. minutes", minMinutes, setMinMinutes)}
        {has("fga") && number("Min. shots", minShots, setMinShots)}
      </div>

      <div className="sheet-bar">
        <div className="tb-chips" aria-label="Columns">
          <button type="button" className={group === "" ? "on" : ""} aria-pressed={group === ""} onClick={() => setGroup("")}>
            All columns
          </button>
          {groups.length > 1 &&
            groups.map((g) => (
              <button key={g} type="button" className={group === g ? "on" : ""} aria-pressed={group === g} onClick={() => setGroup(g)}>
                {g}
              </button>
            ))}
        </div>
        <div className="tb-kind sheet-show" role="group" aria-label="Show">
          <button type="button" className={show === "value" ? "on" : ""} aria-pressed={show === "value"} onClick={() => { setShow("value"); setDown(null); }}>
            Numbers
          </button>
          <button type="button" className={show === "pct" ? "on" : ""} aria-pressed={show === "pct"} onClick={() => { setShow("pct"); setDown(null); }}>
            Percentiles
          </button>
        </div>
      </div>

      <p className="sheet-count">
        {sheet ? (
          <>
            <strong>{matched.length.toLocaleString("en-US")}</strong>
            {matched.length !== rows.length && <> of {rows.length.toLocaleString("en-US")}</>} {who.noun} · sorted by{" "}
            <strong>{sorted?.label}</strong>, {descending ? "high to low" : "low to high"} · {cur.label}
            {cur.live ? " so far" : ""}
            {filtered && (
              <button type="button" className="sheet-link" onClick={reset}>
                Clear filters
              </button>
            )}
            <button type="button" className="sheet-link" onClick={csv}>
              Download CSV
            </button>
          </>
        ) : failed ? (
          "The table didn't load. Reload the page to try again."
        ) : (
          "Loading the table…"
        )}
      </p>

      {sheet && (
        <div className="sheet-scroll">
          <table className="sheet" data-sort-own>
            <thead>
              <tr className="sheet-groups">
                <th className="sheet-rk" />
                <th className="sheet-name" />
                {info.length > 0 && <th colSpan={info.length} />}
                {spans.map((s) => (
                  <th key={s.g} colSpan={s.n} scope="colgroup">
                    {s.g}
                  </th>
                ))}
              </tr>
              <tr>
                <th className="sheet-rk" scope="col">#</th>
                <th className="sheet-name" scope="col">{isPlayers ? "Player" : "Team"}</th>
                {info.map((i) => (
                  <th key={i} scope="col" className="num sheet-info">
                    {i}
                  </th>
                ))}
                {visible.map(({ c }, n) => (
                  <th
                    key={c.key}
                    scope="col"
                    title={c.title || undefined}
                    className={`num${c.key === sorted?.key ? " is-sorted" : ""}${n === 0 || visible[n - 1].c.group !== c.group ? " sheet-edge" : ""}`}
                    aria-sort={c.key === sorted?.key ? (descending ? "descending" : "ascending") : undefined}
                  >
                    <button type="button" onClick={() => sortBy(c)}>
                      {c.label}
                      {c.key === sorted?.key && <span aria-hidden="true">{descending ? " ▼" : " ▲"}</span>}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.id}>
                  <td className="sheet-rk num">{i + 1}</td>
                  <th scope="row" className="sheet-name">
                    {r.linked ? <Link href={`/${who.path}/${r.id}${who.suffix ?? ""}#${cur.season}`}>{r.name}</Link> : r.name}
                    <span>{isPlayers ? [r.sub, r.pos && r.pos[0]].filter(Boolean).join(" · ") : r.sub}</span>
                  </th>
                  {has("games") && <td className="num sheet-info">{r.games >= 0 ? r.games : ""}</td>}
                  {has("minutes") && <td className="num sheet-info">{r.minutes >= 0 ? r.minutes : ""}</td>}
                  {has("fga") && <td className="num sheet-info">{r.fga >= 0 ? r.fga : ""}</td>}
                  {visible.map(({ c, i: at }, n) => {
                    const [v, p] = [r.v[at], r.p[at]];
                    const edge = n === 0 || visible[n - 1].c.group !== c.group ? " sheet-edge" : "";
                    if (v == null || p == null) return <td key={c.key} className={`num sheet-none${edge}`}>–</td>;
                    return (
                      <td
                        key={c.key}
                        className={`num${c.key === sorted?.key ? " is-sorted" : ""}${edge}`}
                        style={{ backgroundColor: tint(shade, p) }}
                        title={show === "pct" ? print(c, v) : `${ordinal(p)} percentile`}
                      >
                        {show === "pct" ? p : print(c, v)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {matched.length === 0 && <p className="rank-note">Nothing matches those filters.</p>}
        </div>
      )}
      {matched.length > shown.length && (
        <p className="sq-more">
          <button type="button" onClick={() => setLimit(limit + PAGE)}>
            Show {Math.min(PAGE, matched.length - shown.length)} more
          </button>
          <button type="button" onClick={() => setLimit(matched.length)}>
            Show all {matched.length.toLocaleString("en-US")}
          </button>
          <span>
            {shown.length} of {matched.length.toLocaleString("en-US")}
          </span>
        </p>
      )}
    </>
  );
}

function ordinal(n: number) {
  const tens = n % 100;
  const suffix = tens >= 11 && tens <= 13 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${suffix}`;
}

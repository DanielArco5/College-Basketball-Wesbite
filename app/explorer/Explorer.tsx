"use client";

import Link from "@/app/Link";
import { useEffect, useMemo, useState } from "react";
import {
  METRICS,
  SHOT_TYPES,
  TEXT_FIELDS,
  decode,
  format,
  groupValue,
  metric,
  shotType,
  valueOf,
  type Metric,
  type Player,
  type RawPlayer,
  type ShotType,
} from "./fields";

/** One row of the league-wide shot type table. */
export type LeagueRow = { key: string; label: string; attempts: number; makes: number; points: number };
export type TripRow = { label: string; trips: number; attempts: number; makes: number };

export type ExplorerSeason = {
  season: number;
  label: string;
  live: boolean;
  /** Whether free-throw trips were counted (true) or can only be estimated. */
  counted: boolean;
  league: LeagueRow[];
  trips: TripRow[];
  ppp: number | null;
  url: string;
};

type File = { teams: [number, string, string][]; players: RawPlayer[] };

/** Everything the link remembers. */
type View = {
  season: number;
  zone: string;
  sort: string;
  dir: "asc" | "desc";
  /** Null follows the shot type's own minimum. */
  min: number | null;
  q: string;
  wide: boolean;
  /** Tendency percentiles in place of the season columns. */
  tend: boolean;
  text: Record<string, string[]>;
  range: Record<string, [string, string]>;
};

const SEP = "~";
const PAGE = 100;

function fromHash(hash: string, fallback: number): View {
  const p = new URLSearchParams(hash.replace(/^#/, ""));
  const text: View["text"] = {};
  for (const f of TEXT_FIELDS) {
    const v = p.get(f.key);
    if (v) text[f.key] = v.split(SEP).filter(Boolean);
  }
  const range: View["range"] = {};
  for (const m of METRICS) {
    const v = p.get(m.key);
    if (v && v.includes("..")) {
      const [lo, hi] = v.split("..");
      range[m.key] = [lo ?? "", hi ?? ""];
    }
  }
  const min = p.get("min");
  return {
    season: Number(p.get("s")) || fallback,
    zone: shotType(p.get("zone") ?? "fg").key,
    sort: p.get("sort") ?? "att",
    dir: p.get("dir") === "asc" ? "asc" : "desc",
    min: min !== null && min !== "" && Number.isFinite(Number(min)) ? Number(min) : null,
    q: p.get("q") ?? "",
    wide: p.get("wide") === "1",
    tend: p.get("tend") === "1",
    text,
    range,
  };
}

function toHash(v: View, newest: number) {
  const p = new URLSearchParams();
  if (v.season !== newest) p.set("s", String(v.season));
  for (const f of TEXT_FIELDS) if (v.text[f.key]?.length) p.set(f.key, v.text[f.key].join(SEP));
  if (v.zone !== "fg") p.set("zone", v.zone);
  if (v.min !== null) p.set("min", String(v.min));
  for (const [k, [lo, hi]] of Object.entries(v.range)) if (lo !== "" || hi !== "") p.set(k, `${lo}..${hi}`);
  if (v.sort !== "att") p.set("sort", v.sort);
  if (v.dir !== "desc") p.set("dir", v.dir);
  if (v.q) p.set("q", v.q);
  if (v.wide) p.set("wide", "1");
  if (v.tend) p.set("tend", "1");
  return p.toString();
}

type Column = {
  key: string;
  label: string;
  title: string;
  metric: Metric;
  type: ShotType | null;
  /** Wide view: the shot type this column sits under. */
  group?: string;
  /** Shown as makes and misses, "12–8"; still sorted by its metric (attempts). */
  split?: boolean;
};

/** What the box above the table shows for the players listed, taken together. */
const SUMMARY = ["att", "made", "miss", "pct", "pps", "share", "ppp", "torate"];

export default function Explorer({ seasons }: { seasons: ExplorerSeason[] }) {
  const newest = seasons[0].season;
  const [view, setView] = useState<View>(() => fromHash("", newest));
  const [ready, setReady] = useState(false);
  const [files, setFiles] = useState<Record<number, File | "failed">>({});
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState("");
  const [copied, setCopied] = useState(false);

  // The link is the state: read it on arrival and whenever it changes,
  // write it back as the view changes.
  useEffect(() => {
    const read = () => {
      setView(fromHash(window.location.hash, newest));
      setReady(true);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [newest]);
  useEffect(() => {
    if (!ready) return;
    const hash = toHash(view, newest);
    if (hash !== window.location.hash.replace(/^#/, "")) {
      window.history.replaceState(null, "", hash ? `#${hash}` : window.location.pathname);
    }
  }, [view, ready, newest]);

  const cur = seasons.find((s) => s.season === view.season) ?? seasons[0];
  const file = files[cur.season];
  useEffect(() => {
    if (file) return;
    let cancelled = false;
    fetch(cur.url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((d: File) => !cancelled && setFiles((f) => ({ ...f, [cur.season]: d })))
      .catch(() => !cancelled && setFiles((f) => ({ ...f, [cur.season]: "failed" })));
    return () => {
      cancelled = true;
    };
  }, [cur.season, cur.url, file]);

  const players: Player[] = useMemo(() => {
    if (!file || file === "failed") return [];
    const teams = new Map(file.teams.map(([id, school, conf]) => [id, { school, conf }]));
    return file.players.map((r) => decode(r, teams));
  }, [file]);

  // Tendencies this season has at all: last season has no game box scores,
  // so its rebound rates and trips to the line don't exist and aren't offered.
  const has = useMemo(() => {
    const out = new Set<string>();
    for (const m of METRICS) if (m.tendency && players.some((p) => m.get!(p) !== null)) out.add(m.key);
    return out;
  }, [players]);
  const offered = (m: Metric) => !m.tendency || has.has(m.key);

  const type = shotType(view.zone);
  const min = view.min ?? type.min;
  const set = (patch: Partial<View>) => {
    setView((v) => ({ ...v, ...patch }));
    setLimit(PAGE);
  };

  const columns: Column[] = useMemo(() => {
    const plain = (m: Metric): Column => ({ key: m.key, label: m.label, title: m.title, metric: m, type: null });
    if (view.tend) {
      return [
        ...METRICS.filter((m) => m.byType && (m.key === "att" || m.key === "pct")).map(plain),
        ...METRICS.filter((m) => m.tendency && has.has(m.key)).map((m) => ({ ...plain(m), group: "Tendencies: how often, vs D1 (percentile)" })),
      ];
    }
    const rest = METRICS.filter((m) => !m.byType && !m.tendency).map(plain);
    if (!view.wide) return [...METRICS.filter((m) => m.byType).map(plain), ...rest];
    const [att, pct] = [metric("att")!, metric("pct")!];
    return [
      ...SHOT_TYPES.flatMap((t): Column[] => [
        { key: `mm:${t.key}`, label: "Made–Miss", title: `${t.label}: makes and misses. Sorts by attempts`, metric: att, type: t, group: t.short, split: true },
        { key: `pct:${t.key}`, label: "%", title: `${t.label}: makes over attempts`, metric: pct, type: t, group: t.short },
      ]),
      ...rest,
    ];
  }, [view.wide, view.tend, has]);

  const shown = useMemo(() => {
    const words = view.q.toLowerCase().split(/\s+/).filter(Boolean);
    const text = TEXT_FIELDS.map((f) => [f, new Set(view.text[f.key] ?? [])] as const).filter(([, s]) => s.size);
    const ranges = Object.entries(view.range)
      .map(([k, [lo, hi]]) => [metric(k), lo === "" ? null : Number(lo), hi === "" ? null : Number(hi)] as const)
      .filter(([m, lo, hi]) => m && offered(m) && (lo !== null || hi !== null));
    const rows = players.filter((p) => {
      if (type.att(p) < min) return false;
      // Every word has to turn up somewhere: his name, team, conference or position.
      if (words.length) {
        const hay = `${p.name} ${p.team} ${p.conf} ${p.pos}`.toLowerCase();
        // A single letter is a position (G, F, C); anything longer can sit anywhere.
        if (!words.every((w) => (w.length === 1 ? p.pos.toLowerCase().startsWith(w) : hay.includes(w)))) return false;
      }
      for (const [f, wanted] of text) if (!wanted.has(f.get(p))) return false;
      for (const [m, lo, hi] of ranges) {
        const v = valueOf(m!, p, type);
        if (v === null || (lo !== null && v < lo) || (hi !== null && v > hi)) return false;
      }
      return true;
    });
    const col = columns.find((c) => c.key === view.sort) ?? columns.find((c) => c.key === "att") ?? columns[0];
    // Sorted by a tendency, the list is the players ranked on it: those
    // with enough attempts for it, not everyone with a dash at the bottom.
    const ranked = col.metric.tendency ? rows.filter((p) => col.metric.get!(p) !== null) : rows;
    const sign = view.dir === "asc" ? 1 : -1;
    const of = (p: Player) => valueOf(col.metric, p, col.type ?? type);
    return ranked.sort((a, b) => {
      const [x, y] = [of(a), of(b)];
      // Nothing to show always sinks, whichever way the column is sorted.
      if (x === null || y === null) return x === y ? 0 : x === null ? 1 : -1;
      return sign * (x - y) || type.att(b) - type.att(a) || a.name.localeCompare(b.name);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [players, view, type, min, columns, has]);

  const options = useMemo(
    () => Object.fromEntries(TEXT_FIELDS.map((f) => [f.key, [...new Set(players.map((p) => f.get(p)))].filter(Boolean).sort()])),
    [players],
  );

  const sortBy = (key: string) =>
    set(view.sort === key ? { dir: view.dir === "desc" ? "asc" : "desc" } : { sort: key, dir: "desc" });
  const toggle = (field: string, value: string) => {
    const have = view.text[field] ?? [];
    set({ text: { ...view.text, [field]: have.includes(value) ? have.filter((v) => v !== value) : [...have, value] } });
  };
  const setRange = (key: string, i: 0 | 1, value: string) => {
    const r: [string, string] = [...(view.range[key] ?? ["", ""])] as [string, string];
    r[i] = value;
    set({ range: { ...view.range, [key]: r } });
  };
  const dropRange = (key: string) => {
    const range = { ...view.range };
    delete range[key];
    set({ range });
  };

  const filtered = TEXT_FIELDS.flatMap((f) => view.text[f.key] ?? []);
  const who = [...filtered, view.q.trim() ? `\u201c${view.q.trim()}\u201d` : ""].filter(Boolean).join(", ") || "Everyone";
  // Wide view: a row of shot type names over the pairs of columns.
  const groups: { label: string; span: number }[] = [];
  for (const c of columns) {
    const label = c.group ?? "";
    const last = groups[groups.length - 1];
    if (last && last.label === label) last.span += 1;
    else groups.push({ label, span: 1 });
  }

  return (
    <>
      <ShotTypes season={cur} />

      <h2 className="ex-h2">Every player, by shot type</h2>
      <div className="rank-tools ex-tools">
        {seasons.length > 1 && (
          <label>
            <span>Season</span>
            <select value={cur.season} onChange={(e) => set({ season: Number(e.target.value) })}>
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
          <span>Shot type</span>
          <select value={type.key} onChange={(e) => set({ zone: e.target.value, min: null, sort: view.wide ? `mm:${e.target.value}` : "att", dir: "desc" })}>
            {SHOT_TYPES.map((t) => (
              <option key={t.key} value={t.key}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        <label className="ex-narrow">
          <span>Min. attempts</span>
          <input
            type="number"
            min={0}
            value={min}
            onChange={(e) => set({ min: e.target.value === "" ? 0 : Math.max(0, Number(e.target.value)) })}
          />
        </label>
        {TEXT_FIELDS.map((f) => {
          const picked = view.text[f.key] ?? [];
          return (
            <div key={f.key} className="ex-field">
              <span>{f.label}</span>
              <details className="ex-multi">
                <summary>{picked.length === 0 ? "All" : picked.length === 1 ? picked[0] : `${picked.length} picked`}</summary>
                <div className="ex-multi-list">
                  {(options[f.key] ?? []).map((o) => (
                    <label key={o}>
                      <input type="checkbox" checked={picked.includes(o)} onChange={() => toggle(f.key, o)} />
                      {o}
                    </label>
                  ))}
                </div>
              </details>
            </div>
          );
        })}
        <label>
          <span>Sort by</span>
          <select
            value={columns.some((c) => c.key === view.sort) ? view.sort : columns[0].key}
            onChange={(e) => set({ sort: e.target.value, dir: "desc" })}
          >
            {columns.map((c) => (
              <option key={c.key} value={c.key}>
                {c.type && c.group ? `${c.group}: ${c.split ? "attempts" : "make %"}` : c.metric.tendency ? `${c.label} (percentile)` : c.key === "att" ? "Attempts" : c.key === "pct" ? `Make % (${type.short})` : c.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Search</span>
          <input type="search" value={view.q} placeholder="Player, team, conference, position" onChange={(e) => set({ q: e.target.value })} />
        </label>
        <label>
          <span>Add a number filter</span>
          <select
            value={adding}
            onChange={(e) => {
              if (e.target.value) set({ range: { ...view.range, [e.target.value]: view.range[e.target.value] ?? ["", ""] } });
              setAdding("");
            }}
          >
            <option value="">Pick a column…</option>
            {METRICS.filter((m) => !(m.key in view.range) && offered(m)).map((m) => (
              <option key={m.key} value={m.key}>
                {m.byType ? `${m.label} (${type.short})` : m.tendency ? `${m.label} (percentile)` : m.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {Object.keys(view.range).length > 0 && (
        <div className="ex-ranges">
          {Object.entries(view.range).map(([key, [lo, hi]]) => {
            const m = metric(key);
            if (!m || !offered(m)) return null;
            return (
              <span key={key} className="ex-range" title={m.title}>
                <strong>{m.byType ? `${m.label} (${type.short})` : m.tendency ? `${m.label} percentile` : m.label}</strong>
                <input type="number" inputMode="decimal" placeholder="min" value={lo} aria-label={`${m.label} minimum`} onChange={(e) => setRange(key, 0, e.target.value)} />
                to
                <input type="number" inputMode="decimal" placeholder="max" value={hi} aria-label={`${m.label} maximum`} onChange={(e) => setRange(key, 1, e.target.value)} />
                <button type="button" aria-label={`Remove the ${m.label} filter`} onClick={() => dropRange(key)}>
                  ×
                </button>
              </span>
            );
          })}
        </div>
      )}

      <div className="ex-bar">
        <p className="ex-answer">
          {file === "failed" ? (
            "Couldn't load this season's players."
          ) : !file ? (
            "Loading players…"
          ) : shown.length === 0 ? (
            "No player matches these filters."
          ) : (
            <>
              {shown.length.toLocaleString("en-US")} player{shown.length === 1 ? "" : "s"} with at least {min}{" "}
              attempt{min === 1 ? "" : "s"}, most attempts first unless you sort by something else.
            </>
          )}
        </p>
        <label className="ex-check">
          <input type="checkbox" checked={view.wide} onChange={(e) => set({ wide: e.target.checked, tend: false, sort: e.target.checked ? `mm:${type.key}` : "att", dir: "desc" })} />
          Every shot type side by side
        </label>
        <label className="ex-check" title="Percentiles against Division I: how often a player does each thing, not how well">
          <input type="checkbox" checked={view.tend} onChange={(e) => set({ tend: e.target.checked, wide: false, sort: "att", dir: "desc" })} />
          Tendencies
        </label>
        <button
          type="button"
          className="ex-button"
          onClick={() => {
            navigator.clipboard?.writeText(window.location.href).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? "Copied" : "Copy link to this view"}
        </button>
        <button type="button" className="ex-button" onClick={() => set(fromHash(`s=${cur.season}`, newest))}>
          Reset
        </button>
      </div>

      {shown.length > 0 && (
        <section className="ex-sum" aria-live="polite" aria-label="The players listed, taken together">
          <p className="ex-sum-head">
            <strong>{who}</strong> · {type.label} · {shown.length.toLocaleString("en-US")} player
            {shown.length === 1 ? "" : "s"}, taken together
          </p>
          <dl className="ex-sum-grid">
            {SUMMARY.map((key) => {
              const m = metric(key)!;
              return (
                <div key={key} title={m.title}>
                  <dt>{key === "att" ? "Attempts" : key === "pct" ? "Make %" : m.label}</dt>
                  <dd>
                    {format(m, groupValue(m, shown, type))}
                    {m.scale === 100 && groupValue(m, shown, type) !== null ? "%" : ""}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>
      )}

      {view.tend && shown.length > 0 && (
        <p className="rank-note">
          Tendencies describe style, not quality: a 90 means more often than 90% of Division I players with
          100 or more minutes, and is not a grade. A dash means too few attempts to rank. Rim pressure is a
          stand-in built from rim attempts, free throws and unassisted finishes, not a count of drives;
          rebound, steal, block and usage figures are prorated by minutes.
        </p>
      )}

      {shown.length > 0 && (
        <div className="ratings-scroll">
          <table className="ratings rank-top sq-table ex-table">
            <thead>
              {(view.wide || view.tend) && (
                <tr className="ex-groups">
                  <th colSpan={2} />
                  {groups.map((g, i) => (
                    <th key={i} scope="colgroup" colSpan={g.span} className={g.label ? "ex-group" : undefined}>
                      {g.label || (view.tend ? type.short : "Season")}
                    </th>
                  ))}
                </tr>
              )}
              <tr>
                <th scope="col" className="num">#</th>
                <th scope="col">Player</th>
                {columns.map((c) => (
                  <th
                    key={c.key}
                    scope="col"
                    className={`num${view.sort === c.key ? " is-sorted" : ""}${c.split ? " ex-first" : ""}`}
                    title={c.title}
                    aria-sort={view.sort === c.key ? (view.dir === "desc" ? "descending" : "ascending") : undefined}
                  >
                    <button type="button" onClick={() => sortBy(c.key)}>
                      {c.label}
                      {view.sort === c.key ? (view.dir === "desc" ? " ↓" : " ↑") : ""}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {shown.slice(0, limit).map((p, i) => (
                <tr key={p.id}>
                  <td className="num ratings-rk">{i + 1}</td>
                  <td className="rank-team">
                    {p.page ? <Link href={`/player/${p.id}#${cur.season}`}>{p.name}</Link> : p.name}
                    <span className="ratings-team-conf">
                      {p.pos === "Unknown" ? "" : `${p.pos} · `}
                      <Link href={`/team/${p.teamId}#${cur.season}`}>{p.team}</Link>
                    </span>
                  </td>
                  {columns.map((c) => (
                    <td key={c.key} className={`num${c.split ? " ex-first" : ""}${view.sort === c.key ? " is-sorted" : ""}${c.metric.tendency ? " ex-tend" : ""}`}>
                      {c.split
                        ? c.type!.att(p)
                          ? `${c.type!.made(p)}–${c.type!.att(p) - c.type!.made(p)}`
                          : "–"
                        : format(c.metric, valueOf(c.metric, p, c.type ?? type))}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {shown.length > limit && (
            <p className="ex-more">
              <button type="button" className="ex-button" onClick={() => setLimit(limit + PAGE)}>
                Show {Math.min(PAGE, shown.length - limit)} more
              </button>{" "}
              Showing {limit} of {shown.length.toLocaleString("en-US")}.
            </p>
          )}
        </div>
      )}
    </>
  );
}

/** Part one: every shot type across Division I, best value first. */
function ShotTypes({ season }: { season: ExplorerSeason }) {
  const [sort, setSort] = useState<"pps" | "pct" | "attempts">("pps");
  const of = (r: LeagueRow) => (sort === "pps" ? r.points / r.attempts : sort === "pct" ? r.makes / r.attempts : r.attempts);
  const rows = [...season.league].filter((r) => r.attempts > 0).sort((a, b) => of(b) - of(a));
  const head = (key: typeof sort, label: string, title: string) => (
    <th scope="col" className={`num${sort === key ? " is-sorted" : ""}`} title={title}>
      <button type="button" onClick={() => setSort(key)}>
        {label}
      </button>
    </th>
  );
  return (
    <section className="ex-league">
      <h2 className="ex-h2">
        Every shot type across Division I, {season.label}
        {season.live ? " so far" : ""}
      </h2>
      <div className="ex-league-grid">
        <div className="ratings-scroll">
          <table className="ratings sq-table">
            <thead>
              <tr>
                <th scope="col">Shot type</th>
                {head("attempts", "Attempts", "How many were taken")}
                {head("pct", "Make %", "Makes over attempts")}
                {head("pps", "Points per shot", "Points scored per attempt")}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.key} className={r.key === "ft" ? "ex-ft" : undefined}>
                  <td>{r.label}</td>
                  <td className="num">{r.attempts.toLocaleString("en-US")}</td>
                  <td className="num">{((100 * r.makes) / r.attempts).toFixed(1)}%</td>
                  <td className="num">{(r.points / r.attempts).toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {season.trips.length > 0 && (
          <div className="ratings-scroll">
            <table className="ratings">
              <thead>
                <tr>
                  <th scope="col">Free-throw trip</th>
                  <th scope="col" className="num">Trips</th>
                  <th scope="col" className="num">FT%</th>
                  <th scope="col" className="num" title="Points per trip to the line">Points per trip</th>
                </tr>
              </thead>
              <tbody>
                {season.trips.map((t) => (
                  <tr key={t.label}>
                    <td>{t.label}</td>
                    <td className="num">{t.trips.toLocaleString("en-US")}</td>
                    <td className="num">{((100 * t.makes) / t.attempts).toFixed(1)}%</td>
                    <td className="num">{(t.makes / t.trips).toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <p className="rank-note">
        Points per shot, not per possession: a possession can also end in a turnover or carry on after an
        offensive rebound, which a single shot doesn&rsquo;t show. A free throw is worth less than any
        field goal attempt taken one at a time, but they come in trips
        {season.counted
          ? ", counted here from the play-by-play, and a two-shot trip is worth more than any shot on the floor."
          : "; trips aren't recorded for this season, so only the single attempt is shown."}
        {season.ppp != null && ` Across Division I a possession is worth ${season.ppp.toFixed(2)} points.`}
      </p>
    </section>
  );
}

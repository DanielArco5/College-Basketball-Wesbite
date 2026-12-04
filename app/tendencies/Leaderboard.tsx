"use client";

import Link from "@/app/Link";
import { useEffect, useState } from "react";

/** id, name, team or conference, rate as printed, percentile, has a page (1/0), place in the order. */
export type BoardRow = [number, string, string, string, number, number, number];

export type Board = {
  key: string;
  label: string;
  /** "Shot diet", "Creation", ... */
  group: string;
  /** What the rate is out of: "of his shots". */
  of: string;
  note: string | null;
  /** Division I's rate, as printed; empty for a composite. */
  d1: string;
  ranked: number;
  /** Who is ranked: "50+ FGA". */
  floor: string;
  top: BoardRow[];
  bottom: BoardRow[];
};

/** Each kind's boards for one season, keyed by the kind's key. */
export type BoardSeason = { season: number; label: string; live: boolean; boards: Record<string, Board[]> };

/** One choice of who is ranked: players, teams, or teams' defenses. */
export type BoardKind = {
  key: string;
  label: string;
  /** "players" or "teams", for "2,804 players ranked". */
  noun: string;
  /** Where a name links: /player/<id> or /team/<id>, plus `suffix` ("/defense"). */
  path: "player" | "team";
  suffix?: string;
};

const SHORT = 25;

/**
 * Pick players or teams, a season and a tendency; see who does it most
 * and least. The choice lives in the address after the #, so a list can
 * be linked to.
 */
export default function Leaderboard({
  seasons,
  kinds,
  ends,
  start,
}: {
  seasons: BoardSeason[];
  kinds: BoardKind[];
  /** What the two lists are called: ["Highest", "Lowest"] or ["Best", "Worst"]. */
  ends: [string, string];
  /** The board shown on arrival. */
  start: string;
}) {
  const [kind, setKind] = useState(kinds[0].key);
  const [season, setSeason] = useState(seasons[0]?.season);
  const [key, setKey] = useState(start);
  const [deep, setDeep] = useState(false);

  // The address decides on arrival and whenever it changes.
  useEffect(() => {
    const read = () => {
      const [k, t, s] = window.location.hash.slice(1).split("/");
      if (!kinds.some((x) => x.key === k)) return;
      setKind(k);
      if (t) setKey(t);
      if (seasons.some((x) => x.season === Number(s))) setSeason(Number(s));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [seasons, kinds]);

  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  if (!cur) return <p className="rank-note">No tendencies yet.</p>;
  const boards = cur.boards[kind] ?? [];
  const who = kinds.find((k) => k.key === kind) ?? kinds[0];
  const board = boards.find((b) => b.key === key) ?? boards[0];
  if (!board) return <p className="rank-note">No tendencies yet.</p>;

  const go = (k: string, t: string, s: number) => {
    setKind(k);
    setKey(t);
    setSeason(s);
    setDeep(false);
    window.history.replaceState(null, "", `#${k}/${t}/${s}`);
  };

  const groups = [...new Set(boards.map((b) => b.group))];
  const noun = who.noun;
  const n = deep ? board.top.length : Math.min(SHORT, board.top.length);

  const table = (title: string, rows: BoardRow[], fromEnd: boolean) => (
    <div className="tb-list">
      <h3>{title}</h3>
      <table className="ratings rank-top">
        <thead>
          <tr>
            <th scope="col" className="num">#</th>
            <th scope="col">{who.path === "player" ? "Player" : "Team"}</th>
            <th scope="col" className="num" title={board.of || undefined}>{board.d1 || board.of ? "Rate" : "Value"}</th>
            <th scope="col" className="num" title="Percentile against Division I">Pctl</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, n).map((r) => (
            <tr key={r[0]}>
              <td className="num ratings-rk">
                <span className="rank-rk">{fromEnd ? board.ranked - r[6] + 1 : r[6]}</span>
              </td>
              <td className="rank-team">
                {r[5] ? <Link href={`/${who.path}/${r[0]}${who.suffix ?? ""}#${cur.season}`}>{r[1]}</Link> : r[1]}
                <span className="ratings-team-conf">{r[2]}</span>
              </td>
              <td className="num rank-rating">{r[3] || "–"}</td>
              <td className="num">{r[4]}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <>
      <div className="rank-tools">
        <div className="tb-kind" role="tablist" aria-label="Who is ranked">
          {kinds.map((k) => (
            <button
              key={k.key}
              type="button"
              role="tab"
              aria-selected={k.key === kind}
              className={k.key === kind ? "on" : ""}
              onClick={() => go(k.key, (cur.boards[k.key] ?? []).some((b) => b.key === board.key) ? board.key : start, cur.season)}
            >
              {k.label}
            </button>
          ))}
        </div>
        {seasons.length > 1 && (
          <label>
            <span>Season</span>
            <select value={cur.season} onChange={(e) => go(kind, board.key, Number(e.target.value))}>
              {seasons.map((s) => (
                <option key={s.season} value={s.season}>
                  {s.label}
                  {s.live ? " (so far)" : ""}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="tb-pick" aria-label="Tendency">
        {groups.map((g) => (
          <div key={g} className="tb-group">
            <span className="tb-group-name">{g}</span>
            <div className="tb-chips">
              {boards
                .filter((b) => b.group === g)
                .map((b) => (
                  <button
                    key={b.key}
                    type="button"
                    aria-pressed={b.key === board.key}
                    className={b.key === board.key ? "on" : ""}
                    onClick={() => go(kind, b.key, cur.season)}
                  >
                    {b.label}
                  </button>
                ))}
            </div>
          </div>
        ))}
      </div>

      <section className="tb-board" aria-label={board.label}>
        <h2>{board.label}</h2>
        <p className="tb-meta">
          {board.of && <>{board.of[0].toUpperCase() + board.of.slice(1)} · </>}
          {board.d1 && <>Division I: {board.d1} · </>}
          {board.ranked.toLocaleString("en-US")} {noun} ranked
          {board.floor && <> ({board.floor})</>} · {cur.label}
          {cur.live ? " so far" : ""}
        </p>
        {board.note && <p className="tb-meta">{board.note}</p>}
        <div className="tb-lists">
          {table(ends[0], board.top, false)}
          {table(ends[1], board.bottom, true)}
        </div>
        {board.top.length > SHORT && (
          <p className="sq-more">
            <button type="button" onClick={() => setDeep(!deep)}>
              {deep ? `Show ${SHORT}` : `Show ${board.top.length}`}
            </button>
          </p>
        )}
      </section>
    </>
  );
}

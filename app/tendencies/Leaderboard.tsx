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

export type BoardSeason = { season: number; label: string; live: boolean; player: Board[]; team: Board[] };

type Kind = "player" | "team";
const SHORT = 25;

/**
 * Pick players or teams, a season and a tendency; see who does it most
 * and least. The choice lives in the address after the #, so a list can
 * be linked to.
 */
export default function Leaderboard({ seasons }: { seasons: BoardSeason[] }) {
  const [kind, setKind] = useState<Kind>("player");
  const [season, setSeason] = useState(seasons[0]?.season);
  const [key, setKey] = useState("three");
  const [deep, setDeep] = useState(false);

  // The address decides on arrival and whenever it changes.
  useEffect(() => {
    const read = () => {
      const [k, t, s] = window.location.hash.slice(1).split("/");
      if (k !== "player" && k !== "team") return;
      setKind(k);
      if (t) setKey(t);
      if (seasons.some((x) => x.season === Number(s))) setSeason(Number(s));
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [seasons]);

  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  if (!cur) return <p className="rank-note">No tendencies yet.</p>;
  const boards = cur[kind];
  const board = boards.find((b) => b.key === key) ?? boards[0];
  if (!board) return <p className="rank-note">No tendencies yet.</p>;

  const go = (k: Kind, t: string, s: number) => {
    setKind(k);
    setKey(t);
    setSeason(s);
    setDeep(false);
    window.history.replaceState(null, "", `#${k}/${t}/${s}`);
  };

  const groups = [...new Set(boards.map((b) => b.group))];
  const noun = kind === "player" ? "players" : "teams";
  const n = deep ? board.top.length : Math.min(SHORT, board.top.length);

  const table = (title: string, rows: BoardRow[], fromEnd: boolean) => (
    <div className="tb-list">
      <h3>{title}</h3>
      <table className="ratings rank-top">
        <thead>
          <tr>
            <th scope="col" className="num">#</th>
            <th scope="col">{kind === "player" ? "Player" : "Team"}</th>
            <th scope="col" className="num" title={board.of}>Rate</th>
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
                {r[5] ? <Link href={`/${kind}/${r[0]}#${cur.season}`}>{r[1]}</Link> : r[1]}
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
        <div className="tb-kind" role="tablist" aria-label="Players or teams">
          {(["player", "team"] as Kind[]).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={k === kind}
              className={k === kind ? "on" : ""}
              onClick={() => go(k, seasons.find((s) => s.season === cur.season)![k].some((b) => b.key === board.key) ? board.key : "three", cur.season)}
            >
              {k === "player" ? "Players" : "Teams"}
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
          {board.of[0].toUpperCase() + board.of.slice(1)}
          {board.d1 && <> · Division I: {board.d1}</>} · {board.ranked.toLocaleString("en-US")} {noun} ranked
          {board.floor && <> ({board.floor})</>} · {cur.label}
          {cur.live ? " so far" : ""}
        </p>
        {board.note && <p className="tb-meta">{board.note}</p>}
        <div className="tb-lists">
          {table("Highest", board.top, false)}
          {table("Lowest", board.bottom, true)}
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

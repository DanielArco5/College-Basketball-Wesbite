"use client";

import Link from "@/app/Link";
import { useState } from "react";

/**
 * id, name, team, rank, rating, quality rating, making rating, volume
 * rating, creation rating, shots, expected points per shot, points added.
 */
export type PlayerRow = [number, string, string, number, number, number, number, number, number, number, number, number];

export type PlayerSeason = {
  season: number;
  label: string;
  live: boolean;
  minAttempts: number;
  rows: PlayerRow[];
};

const COLUMNS: { at: number; label: string; title: string }[] = [
  { at: 4, label: "Rating", title: "Shot making, volume, looks and self-creation together, on a 0-100 scale. 50 is the average ranked player; every 10 points is one standard deviation" },
  { at: 6, label: "Makes", title: "Shot making: points scored beyond what his shots were worth. The largest part of the rating" },
  { at: 7, label: "Volume", title: "How many shots he takes: field goal attempts per team game" },
  { at: 5, label: "Looks", title: "Shot quality: the average value of the shots he takes" },
  { at: 8, label: "Creates", title: "How many of his makes he gets on his own: the share nobody assisted" },
  { at: 9, label: "Shots", title: "Field goal attempts in games between Division I teams" },
  { at: 10, label: "Pts/shot", title: "Expected points per shot, from the looks alone" },
  { at: 11, label: "Added", title: "Points beyond what an average Division I shot diet gives on as many shots" },
];

const STEP = 100;

/** Ranked players, best first; search covers all of them. */
export default function PlayersTable({ seasons }: { seasons: PlayerSeason[] }) {
  const [season, setSeason] = useState(seasons[0]?.season);
  const [sort, setSort] = useState(4);
  // Best first to start; a second click on the same heading flips it.
  const [down, setDown] = useState(true);
  const sortBy = (at: number) => {
    if (at === sort) setDown((d) => !d);
    else {
      setSort(at);
      setDown(true);
    }
    setLimit(STEP);
  };
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(STEP);
  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  if (!cur) return <p className="rank-note">No shot-quality ratings yet.</p>;

  const q = query.trim().toLowerCase();
  const matched = cur.rows
    .filter((r) => !q || r[1].toLowerCase().includes(q) || r[2].toLowerCase().includes(q))
    .sort((a, b) => ((b[sort] as number) - (a[sort] as number)) * (down ? 1 : -1) || a[3] - b[3]);
  const shown = matched.slice(0, limit);

  return (
    <>
      <div className="rank-tools">
        {seasons.length > 1 && (
          <label>
            <span>Season</span>
            <select
              value={cur.season}
              onChange={(e) => {
                setSeason(Number(e.target.value));
                setLimit(STEP);
              }}
            >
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
          <span>Player or team</span>
          <input
            type="search"
            value={query}
            placeholder="Search players"
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(STEP);
            }}
          />
        </label>
        <span className="rank-tools-count">
          {cur.rows.length.toLocaleString("en-US")} players with {cur.minAttempts}+ shots
        </span>
      </div>

      <div className="ratings-scroll">
        <table className="ratings rank-top sq-table" data-sort-own>
          <thead>
            <tr>
              <th scope="col" className="num">#</th>
              <th scope="col">Player</th>
              {COLUMNS.map((c) => (
                <th
                  key={c.at}
                  scope="col"
                  className={`num${sort === c.at ? " is-sorted" : ""}`}
                  title={c.title}
                  aria-sort={sort === c.at ? (down ? "descending" : "ascending") : undefined}
                >
                  <button type="button" onClick={() => sortBy(c.at)}>
                    {c.label}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r[0]}>
                <td className="num ratings-rk">
                  <span className="rank-rk">{r[3]}</span>
                </td>
                <td className="rank-team">
                  <Link href={`/player/${r[0]}#${cur.season}`}>{r[1]}</Link>
                  <span className="ratings-team-conf">{r[2]}</span>
                </td>
                <td className="num rank-rating">{r[4]}</td>
                <td className="num">{r[6]}</td>
                <td className="num">{r[7]}</td>
                <td className="num">{r[5]}</td>
                <td className="num">{r[8]}</td>
                <td className="num">{r[9]}</td>
                <td className="num">{r[10].toFixed(2)}</td>
                <td className="num">
                  {r[11] > 0 ? "+" : ""}
                  {r[11].toFixed(1)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {matched.length === 0 && <p className="rank-note">No player matches.</p>}
      </div>
      {matched.length > shown.length && (
        <p className="sq-more">
          <button type="button" onClick={() => setLimit(limit + STEP)}>
            Show {Math.min(STEP, matched.length - shown.length)} more
          </button>
          <span>
            {shown.length} of {matched.length.toLocaleString("en-US")}
          </span>
        </p>
      )}
    </>
  );
}

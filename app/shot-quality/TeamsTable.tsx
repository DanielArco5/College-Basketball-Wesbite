"use client";

import Link from "@/app/Link";
import TeamBadge from "@/app/TeamBadge";
import { useState } from "react";
import { Stat, teamColor } from "@/app/rankings/bits";

export type TeamQualityRow = {
  id: number;
  school: string;
  conference: string;
  color: string;
  rank: number;
  rating: number;
  off: number;
  offRank: number;
  offQuality: number;
  offMaking: number;
  offPerShot: number;
  def: number;
  defRank: number;
  defQuality: number;
  defMaking: number;
  defPerShot: number;
};

export type TeamSeason = { season: number; label: string; live: boolean; rows: TeamQualityRow[] };

type SortKey = "rating" | "off" | "offQuality" | "offMaking" | "def" | "defQuality" | "defMaking";

const COLUMNS: { key: SortKey; label: string; title: string }[] = [
  { key: "rating", label: "Rating", title: "Offense and defense together. 50 is the Division I average; every 10 points is one standard deviation" },
  { key: "off", label: "Offense", title: "Points per shot this offense is good for: the looks it gets plus how it makes them" },
  { key: "offQuality", label: "Looks", title: "Shot quality: the average value of the shots this team takes" },
  { key: "offMaking", label: "Makes", title: "Shot making: points scored beyond what those shots were worth" },
  { key: "def", label: "Defense", title: "The same, for shots allowed. Higher is better: 60 is a good defense" },
  { key: "defQuality", label: "Looks", title: "How poor the shots are that opponents get. Higher means worse looks for them" },
  { key: "defMaking", label: "Makes", title: "How far below expected opponents shoot. Higher means they miss more than the looks deserve" },
];

/** Every Division I team's shot-quality rating, sortable and searchable. */
export default function TeamsTable({ seasons }: { seasons: TeamSeason[] }) {
  const [season, setSeason] = useState(seasons[0]?.season);
  const [sort, setSort] = useState<SortKey>("rating");
  // Best first to start; a second click on the same heading flips it.
  const [down, setDown] = useState(true);
  const sortBy = (key: SortKey) => {
    if (key === sort) setDown((d) => !d);
    else {
      setSort(key);
      setDown(true);
    }
  };
  const [conf, setConf] = useState("");
  const [query, setQuery] = useState("");
  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  if (!cur) return <p className="rank-note">No shot-quality ratings yet.</p>;

  const conferences = [...new Set(cur.rows.map((r) => r.conference))].sort();
  const q = query.trim().toLowerCase();
  const shown = cur.rows
    .filter((r) => (!conf || r.conference === conf) && (!q || r.school.toLowerCase().includes(q)))
    .sort((a, b) => (down ? b[sort] - a[sort] : a[sort] - b[sort]) || a.rank - b.rank);

  return (
    <>
      <div className="rank-tools">
        {seasons.length > 1 && (
          <label>
            <span>Season</span>
            <select value={cur.season} onChange={(e) => setSeason(Number(e.target.value))}>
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
          <span>Conference</span>
          <select value={conf} onChange={(e) => setConf(e.target.value)}>
            <option value="">All conferences</option>
            {conferences.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span>Team</span>
          <input
            type="search"
            value={query}
            placeholder="Search teams"
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <span className="rank-tools-count">
          {shown.length === cur.rows.length
            ? `${cur.rows.length} teams`
            : `${shown.length} of ${cur.rows.length} teams`}
        </span>
      </div>

      <div className="ratings-scroll">
        <table className="ratings rank-top sq-table" data-sort-own>
          <thead>
            <tr>
              <th scope="col" className="num">#</th>
              <th scope="col">Team</th>
              {COLUMNS.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className={`num${sort === c.key ? " is-sorted" : ""}${c.key === "off" || c.key === "def" ? " sq-group" : ""}`}
                  title={c.title}
                  aria-sort={sort === c.key ? (down ? "descending" : "ascending") : undefined}
                >
                  <button type="button" onClick={() => sortBy(c.key)}>
                    {c.label}
                  </button>
                </th>
              ))}
              <th scope="col" className="num sq-group" title="Expected points per shot taken, and per shot allowed">
                Pts/shot
              </th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.id} style={teamColor(r.color)}>
                <td className="num ratings-rk">
                  <span className="rank-rk">{r.rank}</span>
                </td>
                <td className="rank-team">
                  <TeamBadge school={r.school} color={r.color} />
                  <Link href={`/team/${r.id}#${cur.season}`}>{r.school}</Link>
                  <span className="ratings-team-conf">{r.conference}</span>
                </td>
                <td className="num rank-rating">{Math.round(r.rating)}</td>
                <td className="num sq-group">
                  <Stat value={String(Math.round(r.off))} rank={r.offRank} />
                </td>
                <td className="num">{Math.round(r.offQuality)}</td>
                <td className="num">{Math.round(r.offMaking)}</td>
                <td className="num sq-group">
                  <Stat value={String(Math.round(r.def))} rank={r.defRank} />
                </td>
                <td className="num">{Math.round(r.defQuality)}</td>
                <td className="num">{Math.round(r.defMaking)}</td>
                <td className="num sq-group">
                  {r.offPerShot.toFixed(2)}
                  <span className="ratings-sub">{r.defPerShot.toFixed(2)} allowed</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {shown.length === 0 && <p className="rank-note">No team matches.</p>}
      </div>
    </>
  );
}

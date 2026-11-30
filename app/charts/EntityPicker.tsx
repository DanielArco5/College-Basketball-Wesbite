"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { SEASONS } from "@/lib/seasons";

type Kind = "player" | "team";

/** [id, name, team or conference], as scripts/export-data.ts writes them. */
type Row = [number, string, string];
type Lists = { players: Row[]; teams: Row[] };

/**
 * Search box for players and teams. The names aren't in the page: with
 * thousands of pages, carrying the full list in each would dwarf the
 * chart itself. They're one static file per season, fetched the first
 * time the box is used and merged, so a player who only has a chart for
 * last season is still found.
 */
export default function EntityPicker({ mode, selectedName }: { mode: Kind; selectedName?: string }) {
  const router = useRouter();
  const [kind, setKind] = useState<Kind>(mode);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [wanted, setWanted] = useState(false);
  const [lists, setLists] = useState<Lists | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!wanted || lists) return;
    let cancelled = false;
    const empty: Lists = { players: [], teams: [] };
    // A season whose file is missing or unreadable just adds no names.
    const one = (season: number) =>
      fetch(`/data/${season}/picker.json`)
        .then((r) => (r.ok ? (r.json() as Promise<Lists>) : empty))
        .catch(() => empty);
    Promise.all(SEASONS.map(one)).then((all) => {
      if (!cancelled) setLists(merge(all));
    });
    return () => {
      cancelled = true;
    };
  }, [wanted, lists]);

  const matches = useMemo(() => {
    const items = (kind === "player" ? lists?.players : lists?.teams) ?? [];
    const q = query.trim().toLowerCase();
    if (!q) return items.slice(0, 40);
    // Name matches first, then team/conference matches, so typing "duke"
    // finds the school before it finds players who happen to play there.
    const byName: Row[] = [];
    const byDetail: Row[] = [];
    for (const it of items) {
      if (it[1].toLowerCase().includes(q)) byName.push(it);
      else if (it[2].toLowerCase().includes(q)) byDetail.push(it);
    }
    return [...byName, ...byDetail].slice(0, 40);
  }, [query, lists, kind]);

  function choose(item: Row) {
    setOpen(false);
    setQuery("");
    inputRef.current?.blur();
    router.push(`/${kind}/${item[0]}`);
  }

  function switchTo(next: Kind) {
    setKind(next);
    setActive(0);
    setWanted(true);
    inputRef.current?.focus();
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, matches.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && open && matches[active]) {
      e.preventDefault();
      choose(matches[active]);
    } else if (e.key === "Escape") {
      setOpen(false);
      setQuery("");
    }
  }

  const label = kind === "player" ? "Search players" : "Search teams";


  return (
    <div className="controls">
      <div className="modes" role="group" aria-label="Search for">
        <button
          type="button"
          className={kind === "player" ? "on" : ""}
          aria-pressed={kind === "player"}
          onClick={() => switchTo("player")}
        >
          Players
        </button>
        <button
          type="button"
          className={kind === "team" ? "on" : ""}
          aria-pressed={kind === "team"}
          onClick={() => switchTo("team")}
        >
          Teams
        </button>
      </div>

      <div className="search">
        <input
          ref={inputRef}
          type="search"
          value={query}
          placeholder={label}
          aria-label={label}
          aria-expanded={open}
          role="combobox"
          aria-controls="picker-list"
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
            setOpen(true);
          }}
          onFocus={() => {
            setWanted(true);
            setOpen(true);
          }}
          onBlur={() => window.setTimeout(() => setOpen(false), 120)}
          onKeyDown={onKeyDown}
        />

        {open && matches.length > 0 && (
          <ul id="picker-list" className="results" role="listbox">
            {matches.map((item, i) => (
              <li key={item[0]} role="option" aria-selected={i === active}>
                <button
                  type="button"
                  className={i === active ? "active" : ""}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(item)}
                >
                  <span className="r-name">{item[1]}</span>
                  <span className="r-detail">{item[2]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {open && !lists && (
          <ul className="results">
            <li className="no-match">Loading names…</li>
          </ul>
        )}

        {open && lists && query.trim() && matches.length === 0 && (
          <ul className="results">
            <li className="no-match">
              Nothing matches “{query.trim()}”. Try a last name or a school.
            </li>
          </ul>
        )}
      </div>

      {selectedName && <p className="showing">Showing {selectedName}</p>}
    </div>
  );
}

/**
 * Seasons arrive newest first. Each player and team is kept once, as the
 * newest season lists him, and the players go back into name order.
 */
function merge(all: Lists[]): Lists {
  const unique = (rows: Row[]) => [...new Map([...rows].reverse().map((r) => [r[0], r])).values()];
  return {
    players: unique(all.flatMap((l) => l.players)).sort((a, b) => a[1].localeCompare(b[1])),
    teams: unique(all.flatMap((l) => l.teams)).sort((a, b) => a[1].localeCompare(b[1])),
  };
}

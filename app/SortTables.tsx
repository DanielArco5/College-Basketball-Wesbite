"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

/**
 * Makes every table on the site sortable by its column headings: click
 * one to sort, click it again to flip the order.
 *
 * It works on the page as drawn, not on any table's data, so a table
 * needs nothing added to take part: the Top 25, a team's zones, a game
 * log, a table in an article. Tables that already sort themselves (the
 * leaderboards and the shot-quality tables, which sort rows that aren't
 * on screen yet) say so with data-sort-own and are left alone.
 *
 * Rules a table can rely on:
 *   - a row with class "sub" stays under the row above it;
 *   - a row with class "ft-row" or data-sort-fixed stays at the bottom;
 *   - a cell can give its own sort value in data-sort-value;
 *   - an empty cell or a dash always sorts last, in either direction.
 */

type Sort = { col: number; dir: 1 | -1; watch: MutationObserver };

const sorts = new WeakMap<HTMLTableElement, Sort>();

const MONTHS = ["jul", "aug", "sep", "oct", "nov", "dec", "jan", "feb", "mar", "apr", "may", "jun"];
/** Headings that read best smallest-first: a rank of 1 belongs on top. */
const SMALL_FIRST = /^(#|rk|rank|no\.?)$/i;

/** The heading a click or key press landed on, if its table sorts here. */
function headingOf(target: EventTarget | null): HTMLTableCellElement | null {
  if (!(target instanceof Element)) return null;
  // A link or button inside a heading keeps its own job.
  if (target.closest("a, button, input, select")) return null;
  const th = target.closest<HTMLTableCellElement>("thead th");
  const table = th?.closest("table");
  if (!th || !table || table.hasAttribute("data-sort-own")) return null;
  const rows = table.tHead?.rows;
  // Only the bottom heading row names single columns.
  if (!rows || th.parentElement !== rows[rows.length - 1]) return null;
  return th;
}

function columnOf(th: HTMLTableCellElement): number {
  let col = 0;
  for (let c = th.previousElementSibling; c; c = c.previousElementSibling) {
    col += (c as HTMLTableCellElement).colSpan || 1;
  }
  return col;
}

function cellAt(row: HTMLTableRowElement, col: number): HTMLTableCellElement | null {
  let at = 0;
  for (const cell of row.cells) {
    const span = cell.colSpan || 1;
    if (at === col) return span === 1 ? cell : null;
    if (at > col) return null;
    at += span;
  }
  return null;
}

function valueOf(cell: HTMLTableCellElement | null): number | string | null {
  if (!cell) return null;
  const text = (cell.dataset.sortValue ?? cell.textContent ?? "")
    .replace(/[−–—]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
  if (!text || text === "-") return null;
  const date = text.match(/^([A-Za-z]{3})[a-z]*\.? (\d{1,2})\b/);
  if (date && MONTHS.includes(date[1].toLowerCase())) {
    return MONTHS.indexOf(date[1].toLowerCase()) * 100 + Number(date[2]);
  }
  const number = text.match(/^[#$]?([+-]?(?:\d[\d,]*\.?\d*|\.\d+))/);
  if (number) return Number(number[1].replace(/,/g, ""));
  return text.toLowerCase().replace(/^(vs\.?|at) /, "");
}

/** Puts a table's rows in the order its remembered sort asks for. */
function apply(table: HTMLTableElement) {
  const sort = sorts.get(table);
  if (!sort) return;
  sort.watch.disconnect();

  for (const body of table.tBodies) {
    // A row and the "sub" rows under it move as one.
    const groups: { rows: HTMLTableRowElement[]; value: number | string | null; at: number }[] = [];
    const fixed: HTMLTableRowElement[] = [];
    for (const row of body.rows) {
      if (row.classList.contains("ft-row") || row.hasAttribute("data-sort-fixed")) fixed.push(row);
      else if (row.classList.contains("sub") && groups.length) groups[groups.length - 1].rows.push(row);
      else groups.push({ rows: [row], value: valueOf(cellAt(row, sort.col)), at: groups.length });
    }
    // A column is numbers if most of what's in it is; then words in it count as empty.
    const filled = groups.filter((g) => g.value !== null);
    const numeric = filled.filter((g) => typeof g.value === "number").length * 2 >= filled.length;
    for (const g of groups) {
      if (numeric ? typeof g.value !== "number" : typeof g.value !== "string") {
        g.value = numeric || g.value === null ? null : String(g.value);
      }
    }
    groups.sort((a, b) => {
      if (a.value === null || b.value === null) {
        return a.value === b.value ? a.at - b.at : a.value === null ? 1 : -1;
      }
      const order =
        typeof a.value === "number" ? a.value - (b.value as number) : a.value.localeCompare(b.value as string);
      return order * sort.dir || a.at - b.at;
    });
    const wanted = [...groups.flatMap((g) => g.rows), ...fixed];
    if (wanted.some((row, i) => body.rows[i] !== row)) body.append(...wanted);
  }

  // If the page redraws the rows (a filter, another game), sort them again.
  for (const body of table.tBodies) {
    sort.watch.observe(body, { childList: true, subtree: true, characterData: true });
  }
}

function sortBy(th: HTMLTableCellElement) {
  const table = th.closest("table")!;
  const col = columnOf(th);
  const was = sorts.get(table);

  let dir: 1 | -1;
  if (was?.col === col) dir = was.dir === 1 ? -1 : 1;
  else {
    // Numbers start biggest-first, names and ranks smallest-first.
    const sample = [...table.tBodies].flatMap((b) => [...b.rows]).map((r) => valueOf(cellAt(r, col)));
    const filled = sample.filter((v) => v !== null);
    if (!filled.length) return;
    const numeric = filled.filter((v) => typeof v === "number").length * 2 >= filled.length;
    dir = numeric && !SMALL_FIRST.test((th.textContent ?? "").trim()) ? -1 : 1;
  }

  let frame = 0;
  const watch =
    was?.watch ??
    new MutationObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => apply(table));
    });
  sorts.set(table, { col, dir, watch });

  const rows = table.tHead!.rows;
  for (const cell of rows[rows.length - 1].cells) cell.removeAttribute("aria-sort");
  th.setAttribute("aria-sort", dir === 1 ? "ascending" : "descending");
  table.setAttribute("data-sorted", "");
  apply(table);
}

/** Headings can be reached and pressed from the keyboard. */
function prepare() {
  for (const th of document.querySelectorAll<HTMLTableCellElement>(
    "table:not([data-sort-own]) thead tr:last-child th:not([tabindex])",
  )) {
    if ((th.textContent ?? "").trim() && !th.querySelector("a, button")) th.tabIndex = 0;
  }
}

export default function SortTables() {
  const path = usePathname();

  // Each page brings its own tables.
  useEffect(() => {
    prepare();
    const later = setTimeout(prepare, 600);
    return () => clearTimeout(later);
  }, [path]);

  useEffect(() => {
    const click = (e: MouseEvent) => {
      const th = headingOf(e.target);
      if (th) sortBy(th);
      prepare();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (!(e.target instanceof HTMLTableCellElement) || headingOf(e.target) !== e.target) return;
      e.preventDefault();
      sortBy(e.target);
    };
    document.addEventListener("click", click);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("click", click);
      document.removeEventListener("keydown", key);
    };
  }, []);

  return null;
}

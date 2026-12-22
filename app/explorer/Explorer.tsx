"use client";

import Link from "@/app/Link";
import TeamBadge from "@/app/TeamBadge";
import { useEffect, useMemo, useRef, useState } from "react";

/**
 * The Explorer: pick a team stat, choose which games count, get a ranked
 * chart. Everything is worked out in the browser from one file,
 * public/data/<season>/flow.json (scripts/game-flow.ts): a row per team
 * per game saying who led, for how long and by how much. The controls
 * are mirrored in the URL hash, so a view can be linked.
 */

export type ExTeam = { id: number; school: string; code: string; conf: string; color: string; alt: string; rk: number | null; hm: boolean };

type G = {
  game: number; date: string; team: number; opp: number; site: "H" | "A" | "N"; won: number; pf: number; pa: number;
  led: number; trailed: number; tied: number; maxLead: number; maxDeficit: number; half: number; five: number;
  changes: number; oppRank: number | null; oppConf: string; expected: number | null;
};
type FlowFile = { season: number; generatedAt: string; columns: string[]; rows: (string | number | null)[][] };

const HIGH_MAJOR = new Set(["ACC", "Big Ten", "SEC", "Big 12", "Big East"]);

// ── The stats ──────────────────────────────────────────────────────
type Val = { v: number | null; note: string; tie: number };
type Kind = "share" | "count" | "record" | "avg" | "diff";
type Stat = {
  key: string;
  label: string;
  /** Column heading in the table. */
  head: string;
  kind: Kind;
  /** Fewer is better: the ranking runs smallest first. */
  low?: boolean;
  of: (l: G[]) => Val;
  /** The same figure for all of Division I. */
  league: (l: G[], teams: Val[]) => number | null;
  say: (team: string, v: Val, n: number, where: string) => string;
};

const sum = (l: G[], f: (g: G) => number) => l.reduce((t, g) => t + f(g), 0);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const total = (g: G) => g.led + g.trailed + g.tied;
const games = (n: number) => `${n} game${n === 1 ? "" : "s"}`;
const record = (l: G[]): Val => {
  const w = l.filter((g) => g.won).length;
  return { v: l.length ? w / l.length : null, note: l.length ? `${w}-${l.length - w}` : "", tie: w };
};
const meanOf = (teams: Val[]) => mean(teams.flatMap((t) => (t.v == null ? [] : [t.v])));

const STATS: Stat[] = [
  {
    key: "led", label: "Share of minutes led", head: "Led", kind: "share",
    of: (l) => ({ v: l.length ? sum(l, (g) => g.led) / sum(l, total) : null, note: games(l.length), tie: l.length }),
    league: (l) => (l.length ? sum(l, (g) => g.led) / sum(l, total) : null),
    say: (t, v, _n, w) => `${t} has led for ${fmt("share", v.v!)} of its minutes${w}`,
  },
  {
    key: "trailed", label: "Share of minutes trailed", head: "Trailed", kind: "share", low: true,
    of: (l) => ({ v: l.length ? sum(l, (g) => g.trailed) / sum(l, total) : null, note: games(l.length), tie: l.length }),
    league: (l) => (l.length ? sum(l, (g) => g.trailed) / sum(l, total) : null),
    say: (t, v, _n, w) => `${t} has trailed for just ${fmt("share", v.v!)} of its minutes${w}`,
  },
  {
    key: "never", label: "Games never trailed", head: "Never trailed", kind: "count",
    of: (l) => ({ v: l.length ? l.filter((g) => g.trailed === 0).length : null, note: `of ${l.length}`, tie: -l.length }),
    league: (_l, teams) => meanOf(teams),
    say: (t, v, n, w) => `${t} has never trailed in ${v.v} of its ${games(n)}${w}`,
  },
  {
    key: "halfdown", label: "Record when trailing at half", head: "Down at half", kind: "record",
    of: (l) => record(l.filter((g) => g.half < 0)),
    league: (l) => record(l.filter((g) => g.half < 0)).v,
    say: (t, v, _n, w) => `${t} is ${v.note} when trailing at halftime${w}`,
  },
  {
    key: "five", label: "Record when leading with 5:00 left", head: "Up at 5:00", kind: "record",
    of: (l) => record(l.filter((g) => g.five > 0)),
    league: (l) => record(l.filter((g) => g.five > 0)).v,
    say: (t, v, _n, w) => `${t} is ${v.note} when leading with five minutes left${w}`,
  },
  {
    key: "maxlead", label: "Average largest lead", head: "Avg largest lead", kind: "avg",
    of: (l) => ({ v: mean(l.map((g) => g.maxLead)), note: games(l.length), tie: l.length }),
    league: (l) => mean(l.map((g) => g.maxLead)),
    say: (t, v, _n, w) => `${t}'s biggest lead of the game averages ${fmt("avg", v.v!)} points${w}`,
  },
  {
    key: "comeback", label: "Comeback wins from 10+ down", head: "Comebacks", kind: "count",
    of: (l) => ({ v: l.length ? l.filter((g) => g.won && g.maxDeficit >= 10).length : null, note: `of ${l.length}`, tie: -l.length }),
    league: (_l, teams) => meanOf(teams),
    say: (t, v, _n, w) => `${t} has won ${v.v} game${v.v === 1 ? "" : "s"} after trailing by 10 or more${w}`,
  },
  {
    key: "margin", label: "Average margin", head: "Avg margin", kind: "diff",
    of: (l) => ({ v: mean(l.map((g) => g.pf - g.pa)), note: games(l.length), tie: l.length }),
    league: () => 0,
    say: (t, v, _n, w) => (v.v! >= 0 ? `${t} wins by an average of ${Math.abs(v.v!).toFixed(1)} points${w}` : `${t} is outscored by an average of ${Math.abs(v.v!).toFixed(1)} points${w}`),
  },
];
/** Share of minutes led, less what the rating gap and the floor predicted. */
const ADJUSTED: Stat = {
  key: "led", label: "Minutes led above expected", head: "Led vs expected", kind: "diff",
  of: (l) => {
    const ok = l.filter((g) => g.expected != null);
    const v = mean(ok.map((g) => g.led / total(g) - g.expected!));
    return { v: v == null ? null : 100 * v, note: games(ok.length), tie: ok.length };
  },
  league: () => 0,
  say: (t, v, _n, w) => `${t} has led for ${Math.abs(v.v!).toFixed(1)} percentage points ${v.v! >= 0 ? "more" : "less"} of its minutes than its rating predicts${w}`,
};

function fmt(kind: Kind, v: number): string {
  if (kind === "share") return `${(100 * v).toFixed(1)}%`;
  if (kind === "record") return `${Math.round(100 * v)}%`;
  if (kind === "count") return Number.isInteger(v) ? String(v) : v.toFixed(1);
  if (kind === "diff") return `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v).toFixed(1)}`;
  return v.toFixed(1);
}
/** What a bar is labelled with: a record reads as wins and losses. */
const shown = (s: Stat, v: Val) => (v.v == null ? "–" : s.kind === "record" ? v.note : fmt(s.kind, v.v));

// ── Filters ────────────────────────────────────────────────────────
const OPP: { key: string; label: string; where: string; keep: (g: G) => boolean }[] = [
  { key: "all", label: "All opponents", where: "", keep: () => true },
  { key: "top25", label: "Top 25", where: " against top-25 opponents", keep: (g) => g.oppRank != null && g.oppRank <= 25 },
  { key: "top50", label: "Top 50", where: " against top-50 opponents", keep: (g) => g.oppRank != null && g.oppRank <= 50 },
  { key: "top100", label: "Top 100", where: " against top-100 opponents", keep: (g) => g.oppRank != null && g.oppRank <= 100 },
  { key: "rest", label: "101 and below", where: " against opponents outside the top 100", keep: (g) => g.oppRank == null || g.oppRank > 100 },
  { key: "hm", label: "High-major only", where: " against high-major opponents", keep: (g) => HIGH_MAJOR.has(g.oppConf) },
];
const VENUE: { key: string; label: string; where: string; site: string | null }[] = [
  { key: "all", label: "All venues", where: "", site: null },
  { key: "home", label: "Home", where: " at home", site: "H" },
  { key: "away", label: "Away", where: " on the road", site: "A" },
  { key: "neutral", label: "Neutral", where: " on neutral floors", site: "N" },
];

type View = { s: string; o: string; v: string; f: string; t: string; m: number; g: string; a: boolean; w: "bars" | "scatter"; x: string; y: string };
const DEFAULT: View = { s: "led", o: "all", v: "all", f: "", t: "", m: 3, g: "hm", a: false, w: "bars", x: "led", y: "margin" };

function readHash(): View {
  const q = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const pick = (k: keyof View, ok: (v: string) => boolean) => (q.has(k) && ok(q.get(k)!) ? q.get(k)! : (DEFAULT[k] as string));
  const stat = (v: string) => STATS.some((s) => s.key === v);
  const day = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const m = Number(q.get("m"));
  return {
    s: pick("s", stat), o: pick("o", (v) => OPP.some((x) => x.key === v)), v: pick("v", (v) => VENUE.some((x) => x.key === v)),
    f: pick("f", day), t: pick("t", day), m: q.has("m") && Number.isInteger(m) && m >= 1 && m <= 40 ? m : DEFAULT.m,
    g: pick("g", (v) => ["top25", "hm", "all"].includes(v) || v.startsWith("c:")), a: q.get("a") === "1",
    w: q.get("w") === "scatter" ? "scatter" : "bars", x: pick("x", stat), y: pick("y", stat),
  };
}
function writeHash(v: View) {
  const q = new URLSearchParams();
  for (const k of Object.keys(DEFAULT) as (keyof View)[]) if (v[k] !== DEFAULT[k]) q.set(k, k === "a" ? "1" : String(v[k]));
  const hash = q.toString();
  const url = `${window.location.pathname}${window.location.search}${hash ? `#${hash}` : ""}`;
  if (url !== `${window.location.pathname}${window.location.search}${window.location.hash}`) window.history.replaceState(null, "", url);
}

// ── Colour ─────────────────────────────────────────────────────────
const rgbOf = (h: string) => (/^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null);
const lum = (c: number[]) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** A team colour that shows on the dark page: its second colour if the first is near black, else lifted toward cream. */
function visible(color: string, alt: string): string {
  const c = rgbOf(color) ?? [107, 93, 79];
  if (lum(c) >= 0.07) return `rgb(${c.join(",")})`;
  const a = rgbOf(alt);
  if (a && lum(a) >= 0.07 && lum(a) < 0.8) return `rgb(${a.join(",")})`;
  return `rgb(${c.map((v) => Math.round(v + (232 - v) * 0.4)).join(",")})`;
}
const inkOn = (fill: string) => (lum(fill.match(/\d+/g)!.map(Number)) > 0.36 ? "#191512" : "#FFF4F0");

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
  const ref = useRef<T>(null);
  const [w, setW] = useState(720);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.max(280, Math.round(el.clientWidth))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

type Ranked = { team: ExTeam; n: number; val: Val; all: Val[]; ok: boolean; rank: number | null };

export default function Explorer({ teams, url }: { teams: ExTeam[]; url: string }) {
  const [rows, setRows] = useState<G[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [view, setView] = useState<View>(DEFAULT);
  const first = useRef(true);
  const [said, setSaid] = useState("");
  const [tip, setTip] = useState<{ x: number; y: number; r: Ranked; extra?: string } | null>(null);
  const [wrap, width] = useWidth<HTMLDivElement>();
  const findingRef = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    fetch(url)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((f: FlowFile) => {
        const at = (name: string) => f.columns.indexOf(name);
        const keys = ["game", "date", "team", "opp", "site", "won", "pf", "pa", "led", "trailed", "tied", "maxLead", "maxDeficit", "half", "five", "changes", "oppRank", "oppConf", "expected"] as const;
        const idx = keys.map(at);
        setRows(f.rows.map((r) => Object.fromEntries(keys.map((k, i) => [k, r[idx[i]]])) as unknown as G));
      })
      .catch(() => setFailed(true));
  }, [url]);

  // The hash is the saved view: read it once the page is in the browser, and on back/forward.
  useEffect(() => {
    const read = () => setView(readHash());
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, []);
  useEffect(() => {
    // Not on the first pass: the hash hasn't been read into the view yet.
    if (first.current) first.current = false;
    else writeHash(view);
  }, [view]);
  const set = (patch: Partial<View>) => setView((v) => ({ ...v, ...patch }));

  const confs = useMemo(() => [...new Set(teams.map((t) => t.conf).filter(Boolean))].sort(), [teams]);
  const span = useMemo(() => {
    if (!rows?.length) return { min: "", max: "" };
    let min = rows[0].date;
    let max = rows[0].date;
    for (const r of rows) {
      if (r.date < min) min = r.date;
      if (r.date > max) max = r.date;
    }
    return { min, max };
  }, [rows]);

  const base = STATS.find((s) => s.key === view.s) ?? STATS[0];
  const stat = view.a && base.key === "led" ? ADJUSTED : base;
  const opp = OPP.find((o) => o.key === view.o) ?? OPP[0];
  const venue = VENUE.find((v) => v.key === view.v) ?? VENUE[0];
  const from = view.f || span.min;
  const to = view.t || span.max;
  const dated = (view.f && view.f > span.min) || (view.t && view.t < span.max);
  const where = `${opp.where}${venue.where}${dated ? ` from ${dayLabel(from)} to ${dayLabel(to)}` : ""}`;
  const inGroup = (t: ExTeam) => (view.g === "all" ? true : view.g === "top25" ? t.rk != null && t.rk <= 25 : view.g === "hm" ? t.hm : t.conf === view.g.slice(2));
  const groupName = view.g === "all" ? "Division I teams" : view.g === "top25" ? "our top 25" : view.g === "hm" ? "high-major teams" : `${view.g.slice(2)} teams`;
  const columns = useMemo(() => [...STATS, ADJUSTED], []);

  const data = useMemo(() => {
    if (!rows) return null;
    const kept = rows.filter((g) => opp.keep(g) && (!venue.site || g.site === venue.site) && g.date >= from && g.date <= to);
    const by = new Map<number, G[]>();
    for (const g of kept) {
      const l = by.get(g.team);
      if (l) l.push(g);
      else by.set(g.team, [g]);
    }
    const everyone = teams.map((team) => {
      const l = by.get(team.id) ?? [];
      const all = columns.map((s) => s.of(l));
      return { team, n: l.length, all };
    });
    const at = columns.indexOf(stat);
    // Division I's own figure, from every team's games under the same filters.
    const qualified = everyone.filter((e) => e.n >= view.m);
    const league = columns.map((s, i) => s.league(kept, qualified.map((e) => e.all[i])));
    const list: Ranked[] = everyone.filter((e) => inGroup(e.team)).map((e) => ({ ...e, val: e.all[at], ok: e.n >= view.m && e.all[at].v != null, rank: null }));
    const dir = stat.low ? 1 : -1;
    list.sort((a, b) => Number(b.ok) - Number(a.ok) || (a.ok && b.ok ? dir * (a.val.v! - b.val.v!) || b.val.tie - a.val.tie : b.n - a.n) || a.team.school.localeCompare(b.team.school));
    list.forEach((r, i) => (r.rank = r.ok ? i + 1 : null));
    return { list, league, at, games: new Set(kept.map((g) => g.game)).size };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, teams, view.o, view.v, view.g, view.m, from, to, stat, columns]);

  if (failed) return <p className="rank-note">The data didn&rsquo;t load. Reload the page to try again.</p>;

  const ranked = data?.list.filter((r) => r.ok) ?? [];
  const top = ranked[0];
  const league = data ? data.league[data.at] : null;
  const such = opp.key === "all" && venue.key === "all" && !dated ? "" : " such";
  const finding = !data
    ? "Loading…"
    : !top
      ? `No ${groupName.replace(/^our /, "")} have ${view.m} or more${such} games to count.`
      : `${stat.say(top.team.school, top.val, top.n, where)}, ${stat.low ? "the least" : "first"} among ${ranked.length} ${groupName} with ${view.m}+${such} games.`;
  const title = `${stat.label}${where}`;

  // ── Share image and the reply text ──
  const flash = (text: string) => {
    setSaid(text);
    window.setTimeout(() => setSaid(""), 2500);
  };
  const reply = () => {
    const lines = ranked.slice(0, 5).map((r, i) => `${i + 1}. ${r.team.school} ${shown(stat, r.val)}`);
    let text = `${title} (${groupName}, ${view.m}+ games):\n${lines.join("\n")}`;
    if (text.length > 280) text = `${title}:\n${lines.join("\n")}`;
    if (text.length > 280) text = lines.join("\n").slice(0, 280);
    navigator.clipboard.writeText(text).then(() => flash("Copied."), () => flash("Couldn't copy."));
  };
  const image = async () => {
    const W = 1080;
    const H = 1350;
    const M = 80;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const x = c.getContext("2d");
    if (!x) return;
    await document.fonts.ready;
    const display = findingRef.current ? getComputedStyle(findingRef.current).fontFamily : "sans-serif";
    const body = getComputedStyle(document.body).fontFamily;
    x.fillStyle = "#191512";
    x.fillRect(0, 0, W, H);
    x.fillStyle = "#D04A32";
    x.fillRect(M, M, 72, 10);
    // Headline, wrapped to the width.
    x.fillStyle = "#E8DFD4";
    x.textBaseline = "alphabetic";
    x.font = `700 60px ${display}`;
    const words = title.split(" ");
    const lines: string[] = [];
    for (const w of words) {
      const last = lines[lines.length - 1];
      if (last && x.measureText(`${last} ${w}`).width <= W - 2 * M) lines[lines.length - 1] = `${last} ${w}`;
      else lines.push(w);
    }
    let y = M + 84;
    for (const l of lines.slice(0, 3)) {
      x.fillText(l, M, y);
      y += 68;
    }
    x.fillStyle = "#9C8C7C";
    x.font = `400 30px ${body}`;
    x.fillText(`${groupName[0].toUpperCase()}${groupName.slice(1)} · ${view.m}+ games · through ${dayLabel(to)}`, M, y - 14);
    const list = ranked.slice(0, 10);
    const top0 = y + 40;
    const bottom = H - M - 70;
    const rowH = Math.min(96, (bottom - top0) / Math.max(list.length, 1));
    const bx0 = M + 220;
    const labels = list.map((r) => shown(stat, r.val));
    x.font = `700 40px ${display}`;
    const vw = Math.max(...labels.map((l) => x.measureText(l).width), 60);
    const bx1 = W - M - vw - 20;
    const vals = list.map((r) => r.val.v!);
    const lo = Math.min(0, ...vals);
    const hi = Math.max(0, ...vals, 1e-9);
    const px = (v: number) => bx0 + ((bx1 - bx0) * (v - lo)) / (hi - lo);
    list.forEach((r, i) => {
      const cy = top0 + i * rowH + rowH / 2;
      const fill = visible(r.team.color, r.team.alt);
      x.fillStyle = "#9C8C7C";
      x.font = `600 30px ${display}`;
      x.textAlign = "right";
      x.fillText(String(i + 1), M + 44, cy + 11);
      x.fillStyle = fill;
      x.beginPath();
      x.roundRect(M + 62, cy - 28, 138, 56, 8);
      x.fill();
      x.fillStyle = inkOn(fill);
      x.font = `700 32px ${display}`;
      x.textAlign = "center";
      x.fillText(r.team.code, M + 131, cy + 12);
      const a = px(Math.min(0, r.val.v!));
      const b = px(Math.max(0, r.val.v!));
      x.fillStyle = fill;
      x.beginPath();
      x.roundRect(a, cy - 20, Math.max(b - a, 4), 40, 5);
      x.fill();
      x.fillStyle = "#E8DFD4";
      x.font = `700 40px ${display}`;
      x.textAlign = "right";
      x.fillText(labels[i], W - M, cy + 14);
    });
    x.textAlign = "left";
    x.fillStyle = "#9C8C7C";
    x.font = `400 28px ${body}`;
    if (league != null) x.fillText(`D-I average ${fmt(stat.kind, league)}`, M, H - M);
    x.textAlign = "right";
    x.fillStyle = "#E8DFD4";
    x.font = `600 28px ${body}`;
    x.fillText("collegebasketballtalk.com", W - M, H - M);
    c.toBlob((blob) => {
      if (!blob) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `explorer-${stat.key}${view.a && base.key === "led" ? "-adjusted" : ""}-${view.o}.png`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      flash("Image saved.");
    }, "image/png");
  };

  const statX = STATS.find((s) => s.key === view.x) ?? STATS[0];
  const statY = STATS.find((s) => s.key === view.y) ?? STATS[7];

  return (
    <>
      <div className="rank-tools ex-tools">
        <label>
          Stat
          <select value={view.s} onChange={(e) => set({ s: e.target.value })}>
            {STATS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
        <label>
          Opponents
          <select value={view.o} onChange={(e) => set({ o: e.target.value })}>
            {OPP.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
        <label>
          Venue
          <select value={view.v} onChange={(e) => set({ v: e.target.value })}>
            {VENUE.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
        <label>
          Teams
          <select value={view.g} onChange={(e) => set({ g: e.target.value })}>
            <option value="top25">Our top 25</option>
            <option value="hm">High majors</option>
            <option value="all">All of Division I</option>
            <optgroup label="A conference">
              {confs.map((c) => <option key={c} value={`c:${c}`}>{c}</option>)}
            </optgroup>
          </select>
        </label>
        <label className="ex-narrow">
          From
          <input type="date" value={from} min={span.min} max={to || span.max} onChange={(e) => set({ f: e.target.value && e.target.value > span.min ? e.target.value : "" })} />
        </label>
        <label className="ex-narrow">
          To
          <input type="date" value={to} min={from || span.min} max={span.max} onChange={(e) => set({ t: e.target.value && e.target.value < span.max ? e.target.value : "" })} />
        </label>
        <label className="ex-narrow">
          Minimum games
          <input type="number" min={1} max={40} value={view.m} onChange={(e) => set({ m: Math.max(1, Math.min(40, Math.round(Number(e.target.value) || 1))) })} />
        </label>
        <label className="ex-check" title="Rank by minutes led above what the rating gap and the floor predicted. Share of minutes led only.">
          <input type="checkbox" checked={view.a && base.key === "led"} disabled={base.key !== "led"} onChange={(e) => set({ a: e.target.checked })} />
          <span>Adjusted for opponent</span>
        </label>
      </div>

      <div className="ex-bar">
        <div className="ex-seg" role="group" aria-label="Chart">
          <button type="button" className={view.w === "bars" ? "on" : ""} aria-pressed={view.w === "bars"} onClick={() => set({ w: "bars" })}>Ranked</button>
          <button type="button" className={view.w === "scatter" ? "on" : ""} aria-pressed={view.w === "scatter"} onClick={() => set({ w: "scatter" })}>Scatter</button>
        </div>
        <button type="button" className="ex-btn" onClick={image} disabled={!ranked.length}>Share image</button>
        <button type="button" className="ex-btn" onClick={reply} disabled={!ranked.length}>Copy reply</button>
        <span className="ex-said" role="status">{said}</span>
      </div>

      <p className="ex-finding" ref={findingRef}>{finding}</p>

      <div className="ex-chart" ref={wrap} onMouseLeave={() => setTip(null)}>
        {data && view.w === "bars" && ranked.length > 0 && (
          <Bars rows={ranked.slice(0, 15)} stat={stat} league={league} width={width} onTip={setTip} />
        )}
        {data && view.w === "scatter" && (
          <>
            <div className="rank-tools ex-axes">
              <label>
                Across
                <select value={view.x} onChange={(e) => set({ x: e.target.value })}>
                  {STATS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
              <label>
                Up
                <select value={view.y} onChange={(e) => set({ y: e.target.value })}>
                  {STATS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
              </label>
            </div>
            <Scatter
              rows={data.list.filter((r) => r.n >= view.m)}
              sx={statX} sy={statY} ix={columns.indexOf(statX)} iy={columns.indexOf(statY)}
              league={[data.league[columns.indexOf(statX)], data.league[columns.indexOf(statY)]]}
              width={width} onTip={setTip}
            />
          </>
        )}
        {tip && (
          <div className="zone-tip ex-tip" style={{ left: Math.max(0, Math.min(tip.x, width - 200)), top: tip.y }}>
            <strong>{tip.r.team.school}</strong>
            {tip.extra ? <span>{tip.extra}</span> : <span><b>{shown(stat, tip.r.val)}</b> {stat.label.toLowerCase()}</span>}
            <span className="zone-tip-dim">{games(tip.r.n)} counted{tip.r.team.rk ? ` · No. ${tip.r.team.rk} in our ratings` : ""}</span>
          </div>
        )}
      </div>

      {data && (
        <p className="rank-note ex-note">
          <strong>How to read this.</strong> Each game is replayed from its made shots and free throws, so we know the score at every
          second. A team &ldquo;leads&rdquo; for the seconds it is in front; a tie counts for neither side. The bars rank the teams you
          picked on the games you kept ({data.games.toLocaleString("en-US")} of them here), and the dashed line is Division I under the
          same filters. A team with fewer than the minimum games is grayed out in the table and left out of the ranking. Opponent ranks
          are our own ratings as of today, not on the day of the game. &ldquo;Adjusted for opponent&rdquo; compares each game with the
          share a team of that rating was expected to lead, home, away or neutral; the ratings are partly built from these same
          results, so read it as a tilt, not a verdict. Only games between two Division I teams count, and a handful whose play-by-play
          doesn&rsquo;t add up to the final score are left out.
        </p>
      )}

      {data && (
        <div className="sheet-scroll ex-table">
          <table className="sheet">
            <thead>
              <tr>
                <th scope="col" className="num">#</th>
                <th scope="col">Team</th>
                <th scope="col">Conference</th>
                <th scope="col" className="num">Games</th>
                {columns.map((s) => <th key={s.label} scope="col" className="num" title={s.label}>{s.head}</th>)}
              </tr>
            </thead>
            <tbody>
              {data.list.map((r) => (
                <tr key={r.team.id} className={r.ok ? "" : "ex-low"} title={r.ok ? undefined : `Fewer than ${view.m} games: not ranked`}>
                  <td className="num">{r.rank ?? "–"}</td>
                  <th scope="row">
                    <Link href={`/team/${r.team.id}`} className="ex-team">
                      <TeamBadge school={r.team.school} color={r.team.color} size={22} />
                      {r.team.school}
                    </Link>
                  </th>
                  <td>{r.team.conf}</td>
                  <td className="num">{r.n}</td>
                  {columns.map((s, i) => {
                    const v = r.all[i];
                    return <td key={s.label} className="num" data-sort-value={v.v ?? ""} title={v.v == null ? undefined : v.note}>{shown(s, v)}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

type TipFn = (t: { x: number; y: number; r: Ranked; extra?: string } | null) => void;

/** The ranked bars: one row per team, in its colour, with Division I's figure ruled across. */
function Bars({ rows, stat, league, width, onTip }: { rows: Ranked[]; stat: Stat; league: number | null; width: number; onTip: TipFn }) {
  const wide = width >= 600;
  const rowH = wide ? 34 : 50;
  const top = 30;
  const x0 = wide ? 250 : 8;
  const x1 = width - (wide ? 150 : 66);
  const vals = rows.map((r) => r.val.v!);
  const lo = Math.min(0, ...vals, league ?? 0);
  const hi = Math.max(0, ...vals, league ?? 0, 1e-9);
  const x = (v: number) => x0 + ((x1 - x0) * (v - lo)) / (hi - lo);
  const h = top + rows.length * rowH + 8;
  return (
    <svg viewBox={`0 0 ${width} ${h}`} role="img" aria-label={`${stat.label}: the top ${rows.length}`}>
      {league != null && (
        <g>
          <line className="ex-ref" x1={x(league)} x2={x(league)} y1={top - 6} y2={h - 4} />
          <text className="ex-dim" x={x(league)} y={14} fontSize={12} textAnchor={x(league) > width - 120 ? "end" : x(league) < 90 ? "start" : "middle"}>
            D-I average {fmt(stat.kind, league)}
          </text>
        </g>
      )}
      {lo < 0 && <line className="ex-rule" x1={x(0)} x2={x(0)} y1={top - 6} y2={h - 4} stroke="currentColor" />}
      {rows.map((r, i) => {
        const y = top + i * rowH;
        const fill = visible(r.team.color, r.team.alt);
        const a = x(Math.min(0, r.val.v!));
        const b = x(Math.max(0, r.val.v!));
        const by = wide ? y + 6 : y + 22;
        const bh = wide ? 22 : 20;
        return (
          <g key={r.team.id} className="ex-row" tabIndex={0} onMouseEnter={() => onTip({ x: Math.min(b, width - 210), y: y + rowH + 4, r })} onFocus={() => onTip({ x: Math.min(b, width - 210), y: y + rowH + 4, r })} onBlur={() => onTip(null)}>
            <rect className="ex-hit" x={0} y={y} width={width} height={rowH} fill="transparent" />
            {wide ? (
              <>
                <text className="ex-dim ex-num" x={22} y={y + 22} fontSize={14} textAnchor="end">{i + 1}</text>
                <rect x={32} y={y + 6} width={44} height={22} rx={4} fill={fill} />
                <text x={54} y={y + 22} fontSize={12} fontWeight={700} textAnchor="middle" style={{ fill: inkOn(fill) }}>{r.team.code}</text>
                <text x={86} y={y + 22} fontSize={15}>{r.team.school.length > 19 ? `${r.team.school.slice(0, 18)}…` : r.team.school}</text>
              </>
            ) : (
              <text x={8} y={y + 15} fontSize={13}>
                <tspan className="ex-dim">{i + 1}. </tspan>
                {r.team.school} <tspan className="ex-faint">· {r.val.note}</tspan>
              </text>
            )}
            <rect x={a} y={by} width={Math.max(b - a, 2)} height={bh} rx={4} fill={fill} />
            <text className="ex-num" x={(r.val.v! < 0 ? Math.max(b, a) : b) + 8} y={by + bh - 6} fontSize={15}>{shown(stat, r.val)}</text>
            {wide && <text className="ex-faint" x={width - 4} y={y + 22} fontSize={12} textAnchor="end">{r.val.note}</text>}
          </g>
        );
      })}
    </svg>
  );
}

/** Two stats against each other, a dot per team, the top 25 named (the top 10 on a phone). */
function Scatter({ rows, sx, sy, ix, iy, league, width, onTip }: { rows: Ranked[]; sx: Stat; sy: Stat; ix: number; iy: number; league: (number | null)[]; width: number; onTip: TipFn }) {
  const pts = rows.flatMap((r) => (r.all[ix].v == null || r.all[iy].v == null ? [] : [{ r, x: r.all[ix].v!, y: r.all[iy].v! }]));
  const h = Math.round(Math.min(560, Math.max(320, width * 0.62)));
  const x0 = 48;
  const x1 = width - 16;
  const y0 = 14;
  const y1 = h - 44;
  if (pts.length < 2) return <p className="empty-state ex-empty">Not enough teams with both figures to draw this. Loosen a filter or lower the minimum.</p>;
  const range = (vs: number[]) => {
    const lo = Math.min(...vs);
    const hi = Math.max(...vs);
    const pad = (hi - lo || 1) * 0.08;
    return [lo - pad, hi + pad];
  };
  const [xl, xh] = range(pts.map((p) => p.x));
  const [yl, yh] = range(pts.map((p) => p.y));
  const px = (v: number) => x0 + ((x1 - x0) * (v - xl)) / (xh - xl);
  const py = (v: number) => y1 - ((y1 - y0) * (v - yl)) / (yh - yl);
  const ticks = (lo: number, hi: number, n: number) => Array.from({ length: n }, (_, i) => lo + ((hi - lo) * (i + 0.5)) / n);
  const tick = (s: Stat, v: number) => (s.kind === "share" || s.kind === "record" ? `${Math.round(100 * v)}%` : s.kind === "diff" ? fmt("diff", v) : v.toFixed(1));
  const named = new Set(pts.filter((p) => p.r.team.rk != null && p.r.team.rk <= (width < 520 ? 10 : 25)).map((p) => p.r.team.id));
  return (
    <svg viewBox={`0 0 ${width} ${h}`} role="img" aria-label={`${sx.label} against ${sy.label}`}>
      {ticks(xl, xh, width < 520 ? 4 : 6).map((v) => (
        <g key={`x${v}`}>
          <line className="ex-rule" x1={px(v)} x2={px(v)} y1={y0} y2={y1} />
          <text className="ex-dim" x={px(v)} y={y1 + 16} fontSize={11} textAnchor="middle">{tick(sx, v)}</text>
        </g>
      ))}
      {ticks(yl, yh, 5).map((v) => (
        <g key={`y${v}`}>
          <line className="ex-rule" x1={x0} x2={x1} y1={py(v)} y2={py(v)} />
          <text className="ex-dim" x={x0 - 6} y={py(v) + 4} fontSize={11} textAnchor="end">{tick(sy, v)}</text>
        </g>
      ))}
      {league[0] != null && league[0] > xl && league[0] < xh && <line className="ex-ref" x1={px(league[0])} x2={px(league[0])} y1={y0} y2={y1} />}
      {league[1] != null && league[1] > yl && league[1] < yh && <line className="ex-ref" x1={x0} x2={x1} y1={py(league[1])} y2={py(league[1])} />}
      <text x={(x0 + x1) / 2} y={h - 6} fontSize={12} fontWeight={600} textAnchor="middle">{sx.label} →</text>
      <text transform={`translate(12, ${(y0 + y1) / 2}) rotate(-90)`} fontSize={12} fontWeight={600} textAnchor="middle">{sy.label} →</text>
      {pts.map((p) => {
        const fill = visible(p.r.team.color, p.r.team.alt);
        const on = named.has(p.r.team.id);
        const cx = px(p.x);
        const cy = py(p.y);
        const extra = `${sx.head} ${shown(sx, p.r.all[ix])} · ${sy.head} ${shown(sy, p.r.all[iy])}`;
        return (
          <g key={p.r.team.id} className="ex-row" tabIndex={0} onMouseEnter={() => onTip({ x: cx + 12, y: cy + 60, r: p.r, extra })} onFocus={() => onTip({ x: cx + 12, y: cy + 60, r: p.r, extra })} onBlur={() => onTip(null)}>
            <circle cx={cx} cy={cy} r={12} fill="transparent" />
            <circle cx={cx} cy={cy} r={on ? 6 : 4.5} fill={fill} stroke="#191512" strokeWidth={1.5} opacity={on ? 1 : 0.7} />
            {on && <text x={cx + (cx > x1 - 40 ? -9 : 9)} y={cy + 4} fontSize={11} fontWeight={600} textAnchor={cx > x1 - 40 ? "end" : "start"} style={{ paintOrder: "stroke", stroke: "#191512", strokeWidth: 3 }}>{p.r.team.code}</text>}
          </g>
        );
      })}
    </svg>
  );
}

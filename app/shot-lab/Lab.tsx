"use client";

import Link from "@/app/Link";
import { useEffect, useMemo, useRef, useState } from "react";
import { HOOP, VIEW_H, VIEW_W, zoneColor } from "@/lib/court";
import { CourtLines } from "@/app/charts/ShotChart";
import { LAB_CELLS_AT, LAB_LABEL, LAB_ZONES, type LabFile, type LabTeam, type LabZone } from "./types";

export type LabSeason = { season: number; label: string; live: boolean; url: string };

type Side = { share: number[]; fg: number[]; attempts: number[]; makes: number[]; total: number };
type Team = { id: number; school: string; conf: string; color: string; alt: string; games: number; off: Side; def: Side };

const loaded = new Map<string, Promise<LabFile>>();

function side(r: LabTeam, at: number): Side {
  const attempts = LAB_ZONES.map((_, i) => Number(r[at + 2 * i]));
  const makes = LAB_ZONES.map((_, i) => Number(r[at + 2 * i + 1]));
  const total = attempts.reduce((n, v) => n + v, 0);
  return { attempts, makes, total, share: attempts.map((a) => (total ? a / total : 0)), fg: attempts.map((a, i) => (a ? makes[i] / a : 0)) };
}

const decode = (r: LabTeam): Team => ({
  id: Number(r[0]),
  school: String(r[1]),
  conf: String(r[2]),
  color: String(r[3]),
  games: Number(r[4]),
  alt: String(r[LAB_CELLS_AT + 4 * LAB_ZONES.length] ?? ""),
  off: side(r, LAB_CELLS_AT),
  def: side(r, LAB_CELLS_AT + 2 * LAB_ZONES.length),
});

// ── Color ──────────────────────────────────────────────────────────
const BLUE = [111, 168, 220];
const GREY = [110, 98, 86];
const ORANGE = [242, 154, 48];
const GREEN = [77, 207, 110];
const RED = [233, 64, 57];
const mix = (a: number[], b: number[], t: number) => `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join(",")})`;
/** How far a share sits from the Division I share, as a fraction of it, capped at half again or half as much. */
const lean = (share: number, league: number, full = 0.5) => (league ? Math.max(-1, Math.min(1, (share - league) / league / full)) : 0);
/** A zone needs this many shots on both sides before its FG% is called anything. */
const MIN_SHOTS = 15;
/** Closer than this to the Division I FG% (two points) and nobody wins the spot. */
const EVEN = 0.02;
/** An edge this big (eight points of FG%) is the full color. */
const EDGE_FULL = 0.08;

type Win = "off" | "def" | "even";
type RGB = number[];
const rgb = (c: RGB) => `rgb(${c.map(Math.round).join(",")})`;
const hex = (h: string): RGB | null => (/^#[0-9a-f]{6}$/i.test(h) ? [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) : null);
/** Relative luminance, 0 (black) to 1 (white). */
const lum = (c: RGB) => {
  const [r, g, b] = c.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** How far apart two colors look ("redmean"), 0 to about 765. */
const apart = (a: RGB, b: RGB) => {
  const m = (a[0] + b[0]) / 2;
  const [dr, dg, db] = [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  return Math.sqrt((2 + m / 256) * dr * dr + 4 * dg * dg + (2 + (255 - m) / 256) * db * db);
};
/** Two teams closer than this share a color. */
const SAME = 180;
/** A team color that shows on the dark page and isn't the grey of an even spot. */
const shows = (c: RGB) => lum(c) >= 0.03 && apart(c, GREY) >= 110;
/** Stand-ins when a team has no color left to use. */
const SPARE: RGB[] = [[242, 237, 228], [242, 193, 78], [111, 168, 220]];
/**
 * A color for each side of the matchup. Each team wears its first color
 * (its second when the first is near black); when the two would look
 * alike, the defense goes to its second color, then the offense to its.
 */
function matchColors(off: Team, def: Team): { off: RGB; def: RGB } {
  const of = (t: Team) => [t.color, t.alt].map(hex).filter((c): c is RGB => !!c && shows(c));
  const [o, d] = [of(off), of(def)];
  const far = (a: RGB, b: RGB) => apart(a, b) >= SAME;
  const first = o[0] ?? SPARE[0];
  const other = d.find((c) => far(c, first));
  if (other) return { off: first, def: other };
  if (o[1] && d[0] && far(o[1], d[0])) return { off: o[1], def: d[0] };
  return { off: first, def: SPARE.find((c) => far(c, first)) ?? SPARE[0] };
}
/** The winner's color, fuller the bigger the edge; grey when nobody wins. */
const winColor = (w: Win, edge: number, colors: { off: RGB; def: RGB }): RGB => {
  if (w === "even") return GREY;
  const t = 0.6 + 0.4 * Math.min(1, Math.abs(edge) / EDGE_FULL);
  const to = w === "off" ? colors.off : colors.def;
  return GREY.map((v, i) => v + (to[i] - v) * t);
};
/** Dark numbers on a light fill, light numbers on a dark one. */
const inkOn = (c: RGB) => (lum(c) >= 0.2 ? "#14100D" : "#F2EDE4");
/** A color let down onto the table's dark cells. */
const soft = (c: string, share = 45) => `color-mix(in srgb, ${c} ${share}%, transparent)`;
const clamp = (v: number) => Math.max(0, Math.min(1, v));
/** A school's name where it fits under a number, or its side of the ball. */
const brief = (school: string, side: string) => (school.length <= 13 ? school : side);

type Mode = "share" | "fg" | "pts";
const MODES: { key: Mode; label: string; title: string }[] = [
  { key: "share", label: "Shot share", title: "Where the shots come from" },
  { key: "fg", label: "FG%", title: "How often they go in" },
  { key: "pts", label: "Points per shot", title: "What each shot is worth" },
];
const WORTH: Record<LabZone, number> = { rim: 2, paint: 2, mid: 2, cornerL: 3, cornerR: 3, arc: 3 };
const amount = (t: number) => (t >= 0 ? mix(GREY, ORANGE, t) : mix(GREY, BLUE, -t));
/** A lean worth naming: a tenth more or less than Division I. */
const LEANS = 0.2;

type Verdict = "open" | "clash" | "bait" | "quiet";
const VERDICT: Record<Verdict, { label: string; say: string }> = {
  open: { label: "Open door", say: "the offense wants it and the defense gives it up" },
  clash: { label: "Collision", say: "the offense wants it and the defense takes it away" },
  bait: { label: "Invitation", say: "the defense gives it up and the offense rarely takes it" },
  quiet: { label: "Quiet", say: "neither side leans here" },
};
function verdict(o: number, d: number): Verdict {
  if (o >= LEANS && d >= LEANS) return "open";
  if (o >= LEANS && d <= -LEANS) return "clash";
  if (o <= -LEANS && d >= LEANS) return "bait";
  return "quiet";
}
const verdictColor = (v: Verdict, o: number, d: number) => {
  const t = Math.min(1, (Math.abs(o) + Math.abs(d)) / 2 + 0.25);
  return v === "open" ? mix(GREY, GREEN, t) : v === "clash" ? mix(GREY, RED, t) : v === "bait" ? mix(GREY, [226, 196, 86], t) : `rgb(${GREY.join(",")})`;
};

// ── The court ──────────────────────────────────────────────────────
const ARC_R = 221.458;
const CORNER_W = 33.4;
const CORNER_TOP = 221;
/** Where each zone's number sits. */
const AT: Record<LabZone, [number, number]> = {
  rim: [250, 248],
  paint: [250, 166],
  mid: [118, 196],
  cornerL: [VIEW_W - CORNER_W / 2, 250],
  cornerR: [CORNER_W / 2, 250],
  arc: [250, 24],
};

function Court({
  fill,
  label,
  sub,
  uid,
  low,
  ink,
}: {
  fill: (z: LabZone) => string;
  label: (z: LabZone) => string;
  sub?: (z: LabZone) => string;
  uid: string;
  /** Zones resting on few shots: striped, as on the shot charts. */
  low?: (z: LabZone) => boolean;
  /** The color of a zone's numbers, where the fill isn't always light. */
  ink?: (z: LabZone) => string;
}) {
  const shapes = (fill: (z: LabZone) => string) => (
    <>
      <rect width={VIEW_W} height={VIEW_H} fill={fill("arc")} />
      <g clipPath={`url(#${uid}-mid)`}>
        <g clipPath={`url(#${uid}-arc)`}>
          <rect width={VIEW_W} height={VIEW_H} fill={fill("mid")} />
        </g>
      </g>
      <rect y={CORNER_TOP} width={CORNER_W} height={VIEW_H - CORNER_TOP} fill={fill("cornerR")} />
      <rect x={VIEW_W - CORNER_W} y={CORNER_TOP} width={CORNER_W} height={VIEW_H - CORNER_TOP} fill={fill("cornerL")} />
      <rect x={190} y={130} width={120} height={190} fill={fill("paint")} />
      <circle cx={HOOP.sx} cy={HOOP.sy} r={40} fill={fill("rim")} />
    </>
  );
  // "a / b" doesn't fit a corner or the rim: those stack, offense over defense.
  const lines = (z: LabZone, text: string) => {
    const parts = text.split(" / ");
    const corner = z === "cornerL" || z === "cornerR";
    return parts.length === 2 && (corner || z === "rim") ? parts : [text];
  };
  return (
    <svg viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} className="lab-court" role="img">
      <defs>
        <clipPath id={`${uid}-arc`}>
          <circle cx={HOOP.sx} cy={HOOP.sy} r={ARC_R} />
        </clipPath>
        <clipPath id={`${uid}-mid`}>
          <rect x={CORNER_W} y={0} width={VIEW_W - 2 * CORNER_W} height={VIEW_H} />
        </clipPath>
        {low && (
          <>
            <pattern id={`${uid}-low`} width={7} height={7} patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1={0} y1={0} x2={0} y2={7} stroke="#14100D" strokeOpacity={0.6} strokeWidth={2} />
            </pattern>
            <mask id={`${uid}-lowmask`}>{shapes((z) => (low(z) ? "#fff" : "#000"))}</mask>
          </>
        )}
      </defs>
      {shapes(fill)}
      {low && <rect width={VIEW_W} height={VIEW_H} fill={`url(#${uid}-low)`} mask={`url(#${uid}-lowmask)`} pointerEvents="none" />}
      <CourtLines />
      {LAB_ZONES.map((z) => {
        const corner = z === "cornerL" || z === "cornerR";
        const [x, y] = AT[z];
        return (
          <g key={z} textAnchor="middle" fill={ink?.(z) ?? "#14100D"} pointerEvents="none" className={low?.(z) ? (ink && ink(z) !== "#14100D" ? "lab-low lab-ink-light" : "lab-low") : undefined}>
            {((parts) =>
              parts.map((t, n) => (
                <text
                  key={n}
                  x={x}
                  y={y + (parts.length === 2 ? (n ? 7 : -7) : 0)}
                  fontSize={corner ? (t.length > 3 ? 9.5 : 11) : z === "rim" ? (parts.length === 2 ? 12.5 : 15) : 19}
                  fontWeight={700}
                >
                  {t}
                </text>
              )))(lines(z, label(z)))}
            {sub && !corner && z !== "rim" && (
              <text x={x} y={y + 15} fontSize={10.5} fontWeight={500} opacity={0.8}>
                {sub(z)}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Each zone as it reads in a sentence. */
const WHERE: Record<LabZone, string> = {
  rim: "at the rim",
  paint: "in the paint",
  mid: "from mid-range",
  cornerL: "from the left corner",
  cornerR: "from the right corner",
  arc: "from above the break",
};

const pct = (v: number, places = 0) => `${(100 * v).toFixed(places)}%`;

/**
 * One team's offense laid over another's defense, zone by zone: where
 * the offense likes to shoot, where the defense lets teams shoot, and
 * what happens where the two meet. The pair lives in the address after
 * the #, so a matchup can be linked to.
 */
export default function Lab({ seasons, start }: { seasons: LabSeason[]; start: [number, number] }) {
  const [season, setSeason] = useState(seasons[0]?.season);
  const [mode, setMode] = useState<Mode>("share");
  const [offId, setOffId] = useState(start[0]);
  const [defId, setDefId] = useState(start[1]);
  const [data, setData] = useState<{ url: string; file: LabFile } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const read = () => {
      const parts = window.location.hash.slice(1).split("/");
      const [o, d, s] = parts.map(Number);
      if (MODES.some((m) => m.key === parts[3])) setMode(parts[3] as Mode);
      if (o) setOffId(o);
      if (d) setDefId(d);
      if (seasons.some((x) => x.season === s)) setSeason(s);
    };
    read();
    window.addEventListener("hashchange", read);
    return () => window.removeEventListener("hashchange", read);
  }, [seasons]);

  const cur = seasons.find((s) => s.season === season) ?? seasons[0];
  const url = cur?.url;
  useEffect(() => {
    if (!url) return;
    let live = true;
    if (!loaded.has(url)) {
      loaded.set(
        url,
        fetch(url).then((r) => {
          if (!r.ok) throw new Error(String(r.status));
          return r.json() as Promise<LabFile>;
        }),
      );
    }
    loaded
      .get(url)!
      .then((file) => {
        if (!live) return;
        setFailed(false);
        setData({ url, file });
      })
      .catch(() => {
        loaded.delete(url);
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [url]);

  const file = data?.url === url ? data.file : null;
  const teams = useMemo(() => (file ? file.teams.map(decode) : []), [file]);
  if (!cur) return <p className="rank-note">Nothing to compare yet.</p>;
  if (!file) return <p className="rank-note">{failed ? "The data didn't load. Reload the page to try again." : "Loading…"}</p>;

  const off = teams.find((t) => t.id === offId) ?? teams[0];
  const def = teams.find((t) => t.id === defId) ?? teams[1] ?? teams[0];
  const go = (o: number, d: number, s: number, m: Mode = mode) => {
    setOffId(o);
    setDefId(d);
    setSeason(s);
    setMode(m);
    window.history.replaceState(null, "", `#${o}/${d}/${s}${m === "share" ? "" : `/${m}`}`);
  };

  const league = file.league;
  const making = mode !== "share";
  const rows = LAB_ZONES.map((z, i) => {
    const so = lean(off.off.share[i], league[i][0]);
    const sd = lean(def.def.share[i], league[i][0]);
    const [oa, da] = [off.off.attempts[i], def.def.attempts[i]];
    // What the two point to when they meet: the offense's number, moved by how far the defense sits from Division I.
    const share = clamp(off.off.share[i] + def.def.share[i] - league[i][0]);
    const fg = clamp(off.off.fg[i] + def.def.fg[i] - league[i][1]);
    // Above the Division I FG% and the offense has the better of the spot; below it, the defense.
    const edge = fg - league[i][1];
    const win: Win = !oa || !da ? "even" : edge >= EVEN ? "off" : edge <= -EVEN ? "def" : "even";
    // Few shots on a side: still shown, striped, and kept out of the headlines.
    const [oLow, dLow] = [oa < MIN_SHOTS, da < MIN_SHOTS];
    return { z, i, oLow, dLow, low: oLow || dLow, so, sd, sv: verdict(so, sd), share, fg, edge, win, oGap: oa ? off.off.fg[i] - league[i][1] : 0, dGap: da ? def.def.fg[i] - league[i][1] : 0 };
  });
  /** A zone's number in the view chosen: a share, a FG%, or points per shot. */
  const fmt = (v: number, i: number, places = 0) => (mode === "pts" ? (v * WORTH[LAB_ZONES[i]]).toFixed(2) : pct(v, places));
  const offAt = (i: number, places = 0) => (!making ? pct(off.off.share[i], places) : off.off.attempts[i] ? fmt(off.off.fg[i], i, places) : "–");
  const defAt = (i: number, places = 0) => (!making ? pct(def.def.share[i], places) : def.def.attempts[i] ? fmt(def.def.fg[i], i, places) : "–");
  const d1At = (i: number, places = 0) => fmt(league[i][making ? 1 : 0], i, places);
  const ix = (z: LabZone) => LAB_ZONES.indexOf(z);
  /** How far the meeting sits from Division I: points of FG%, or points per shot. */
  const edgeAt = (r: (typeof rows)[number], m: Mode = mode) =>
    m === "pts" ? Math.abs(r.edge * WORTH[r.z]).toFixed(2) : `${Math.abs(100 * r.edge).toFixed(0)}%`;
  const colors = matchColors(off, def);
  const winner = (r: (typeof rows)[number]) => (r.win === "off" ? off.school : r.win === "def" ? def.school : "");

  const cap = (t: string) => t[0].toUpperCase() + t.slice(1);
  let lines: { v: string; label: string; text: string }[];
  if (making) {
    const [verb, unit] = mode === "pts" ? ["scores", " points a shot"] : ["makes", ""];
    const best = (w: Win) => rows.filter((r) => r.win === w && !r.low).sort((a, b) => Math.abs(b.edge) - Math.abs(a.edge))[0];
    lines = (["off", "def"] as Win[]).flatMap((w) => {
      const r = best(w);
      if (!r) return [];
      const numbers =
        w === "off"
          ? `${off.school} ${verb} ${offAt(r.i)}${unit} and ${def.school} allows ${defAt(r.i)}`
          : `${def.school} allows ${defAt(r.i)}${unit} and ${off.school} ${verb} ${offAt(r.i)}`;
      return [{
        v: w === "off" ? "offwin" : "defwin",
        label: w === "off" ? `${off.school}’s offense wins ${WHERE[r.z].replace(/^from /, "")}.` : `${def.school}’s defense wins ${WHERE[r.z].replace(/^from /, "")}.`,
        text: `${cap(numbers)} there; Division I ${verb} ${d1At(r.i)}. Put together, expect about ${fmt(r.fg, r.i)}.`,
      }];
    });
  } else {
    // The loudest zone of each kind.
    const loudest = (v: Verdict) => rows.filter((r) => r.sv === v).sort((a, b) => Math.abs(b.so) + Math.abs(b.sd) - Math.abs(a.so) - Math.abs(a.sd))[0];
    lines = (["clash", "open", "bait"] as Verdict[]).flatMap((v) => {
      const r = loudest(v);
      if (!r) return [];
      const at = WHERE[r.z];
      const [takes, allows, d1] = [offAt(r.i), defAt(r.i), d1At(r.i)];
      return [{
        v,
        label: `${VERDICT[v].label}.`,
        text:
          (v === "clash"
            ? `${off.school} takes ${takes} of its shots ${at}; ${def.school} allows only ${allows} there.`
            : v === "open"
              ? `${off.school} takes ${takes} of its shots ${at}, and ${def.school} gives up ${allows} there.`
              : `${def.school} gives up ${allows} of its shots ${at}, but ${off.school} takes only ${takes} there.`) +
          ` Division I: ${d1}. Put together, expect about ${pct(r.share)}.`,
      }];
    });
  }

  const pick = (label: string, value: number, set: (id: number) => void) => (
    <TeamSearch label={label} teams={teams} value={value} onPick={set} />
  );

  return (
    <>
      <div className="rank-tools lab-tools">
        {pick("Offense", off.id, (id) => go(id, def.id, cur.season))}
        <button type="button" className="lab-swap" onClick={() => go(def.id, off.id, cur.season)} title="Swap the two teams">
          ⇄ Swap
        </button>
        {pick("Defense", def.id, (id) => go(off.id, id, cur.season))}
        {seasons.length > 1 && (
          <label>
            <span>Season</span>
            <select value={cur.season} onChange={(e) => go(off.id, def.id, Number(e.target.value))}>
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

      <h2 className="lab-title">
        <span style={{ borderColor: rgb(colors.off) }}>{off.school}&rsquo;s offense</span> against{" "}
        <span style={{ borderColor: rgb(colors.def) }}>{def.school}&rsquo;s defense</span>
      </h2>
      {lines.length > 0 ? (
        <ul className="lab-lines">
          {lines.map((l) => (
            <li key={l.v} className={`lab-${l.v}`} style={l.v === "offwin" ? { borderLeftColor: rgb(colors.off) } : l.v === "defwin" ? { borderLeftColor: rgb(colors.def) } : undefined}>
              <strong>{l.label}</strong> {l.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="lab-quiet-note">
          {making
            ? `Nobody wins a spot: what ${off.school} makes and what ${def.school} allows cancel out, or the spots rest on too few shots to call.`
            : `Nothing stands out: where ${off.school} shoots and where ${def.school} lets teams shoot are both close to the Division I norm.`}
        </p>
      )}

      <div className="lab-modes" role="group" aria-label="What the courts show">
        {MODES.map((m) => (
          <button key={m.key} type="button" className={m.key === mode ? "on" : ""} aria-pressed={m.key === mode} title={m.title} onClick={() => go(off.id, def.id, cur.season, m.key)}>
            {m.label}
          </button>
        ))}
      </div>

      <div className="lab-courts">
        <figure>
          <figcaption>
            <strong>{mode === "share" ? `Where ${off.school} shoots` : mode === "fg" ? `What ${off.school} makes` : `What ${off.school} scores`}</strong>
            <span>
              {mode === "share" ? "Share of its shots" : mode === "fg" ? "FG% by zone" : "Points per shot by zone"} · {off.off.total.toLocaleString("en-US")} shots
            </span>
          </figcaption>
          <Court
            uid="lab-o"
            fill={(z) => (making ? zoneColor(rows[ix(z)].oGap, "team", "offense") : amount(rows[ix(z)].so))}
            low={making ? (z) => rows[ix(z)].oLow : undefined}
            label={(z) => offAt(ix(z))}
            sub={(z) => `D1 ${d1At(ix(z))}`}
          />
        </figure>
        <figure className="lab-main">
          <figcaption>
            <strong>{making ? "Who wins each spot" : "Where they meet"}</strong>
            <span>
              {mode === "share"
                ? "The share of shots to expect when the two meet"
                : mode === "fg"
                  ? "The FG% to expect when the two meet, and who it favors"
                  : "The points per shot to expect when the two meet, and who it favors"}
            </span>
          </figcaption>
          <Court
            uid="lab-x"
            fill={(z) => {
              const r = rows[ix(z)];
              return making ? rgb(winColor(r.win, r.edge, colors)) : verdictColor(r.sv, r.so, r.sd);
            }}
            ink={making ? (z) => inkOn(winColor(rows[ix(z)].win, rows[ix(z)].edge, colors)) : undefined}
            low={making ? (z) => rows[ix(z)].low : undefined}
            label={(z) => {
              const r = rows[ix(z)];
              return making ? fmt(r.fg, r.i) : pct(r.share);
            }}
            sub={(z) => {
              const r = rows[ix(z)];
              if (!making) return VERDICT[r.sv].label;
              if (r.win === "even") return "Even";
              return `${r.win === "off" ? brief(off.school, "Offense") : brief(def.school, "Defense")} +${edgeAt(r)}`;
            }}
          />
        </figure>
        <figure>
          <figcaption>
            <strong>{mode === "share" ? `Where ${def.school} lets teams shoot` : `What ${def.school} allows`}</strong>
            <span>
              {mode === "share" ? "Share of opponents’ shots" : mode === "fg" ? "Opponents’ FG% by zone" : "Opponents’ points per shot by zone"} · {def.def.total.toLocaleString("en-US")} shots
            </span>
          </figcaption>
          <Court
            uid="lab-d"
            fill={(z) => (making ? zoneColor(rows[ix(z)].dGap, "team", "defense") : amount(rows[ix(z)].sd))}
            low={making ? (z) => rows[ix(z)].dLow : undefined}
            label={(z) => defAt(ix(z))}
            sub={(z) => `D1 ${d1At(ix(z))}`}
          />
        </figure>
      </div>

      {making ? (
        <div className="lab-keys">
          <span className="lab-key"><i style={{ background: rgb(colors.off) }} />{off.school}&rsquo;s offense wins the spot</span>
          <span className="lab-key"><i style={{ background: rgb(colors.def) }} />{def.school}&rsquo;s defense wins the spot</span>
          <span className="lab-key"><i style={{ background: rgb(GREY) }} />Even</span>
          <span className="lab-key"><i className="lab-key-low" />Striped: under {MIN_SHOTS} shots</span>
          <span className="lab-key"><i style={{ background: zoneColor(0.07, "team") }} />Side courts: better than Division I for that team</span>
          <span className="lab-key"><i style={{ background: zoneColor(-0.07, "team") }} />Worse than Division I for that team</span>
        </div>
      ) : (
        <div className="lab-keys">
          <span className="lab-key"><i style={{ background: amount(-1) }} />Less than Division I</span>
          <span className="lab-key"><i style={{ background: amount(1) }} />More than Division I</span>
          <span className="lab-key"><i style={{ background: verdictColor("clash", 1, 1) }} />Collision: {VERDICT.clash.say}</span>
          <span className="lab-key"><i style={{ background: verdictColor("open", 1, 1) }} />Open door: {VERDICT.open.say}</span>
          <span className="lab-key"><i style={{ background: verdictColor("bait", 1, 1) }} />Invitation: {VERDICT.bait.say}</span>
        </div>
      )}

      <div className="sheet-scroll lab-table">
        <table className="sheet">
          <thead>
            <tr className="sheet-groups">
              <th />
              <th colSpan={5} scope="colgroup">Share of shots</th>
              <th colSpan={3} scope="colgroup">Field goal %</th>
              <th colSpan={3} scope="colgroup">Points per shot</th>
              <th colSpan={3} scope="colgroup">When they meet</th>
            </tr>
            <tr>
              <th scope="col">Zone</th>
              <th scope="col" className="num sheet-edge">{off.school} takes</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col" className="num">Expect</th>
              <th scope="col">Style</th>
              <th scope="col" className="num sheet-edge">{off.school} makes</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col" className="num sheet-edge">{off.school} scores</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col" className="num sheet-edge">Expect FG%</th>
              <th scope="col" className="num">Expect pts</th>
              <th scope="col">Who wins</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const [oa, da] = [off.off.attempts[r.i], def.def.attempts[r.i]];
              const w = WORTH[r.z];
              const oc = oa ? { backgroundColor: soft(zoneColor(r.oGap, "team", "offense")) } : undefined;
              const dc = da ? { backgroundColor: soft(zoneColor(r.dGap, "team", "defense")) } : undefined;
              return (
                <tr key={r.z}>
                  <th scope="row" className="lab-zone">{LAB_LABEL[r.z]}</th>
                  <td className="num sheet-edge" style={{ backgroundColor: soft(amount(r.so)) }}>{pct(off.off.share[r.i], 1)}</td>
                  <td className="num" style={{ backgroundColor: soft(amount(r.sd)) }}>{pct(def.def.share[r.i], 1)}</td>
                  <td className="num sheet-info">{pct(league[r.i][0], 1)}</td>
                  <td className="num">{pct(r.share, 1)}</td>
                  <td className={`lab-verdict lab-${r.sv}`}>{VERDICT[r.sv].label}</td>
                  <td className="num sheet-edge" style={oc} title={`${off.off.makes[r.i]}/${oa}`}>{oa ? pct(off.off.fg[r.i], 1) : "–"}</td>
                  <td className="num" style={dc} title={`${def.def.makes[r.i]}/${da}`}>{da ? pct(def.def.fg[r.i], 1) : "–"}</td>
                  <td className="num sheet-info">{pct(league[r.i][1], 1)}</td>
                  <td className="num sheet-edge" style={oc}>{oa ? (off.off.fg[r.i] * w).toFixed(2) : "–"}</td>
                  <td className="num" style={dc}>{da ? (def.def.fg[r.i] * w).toFixed(2) : "–"}</td>
                  <td className="num sheet-info">{(league[r.i][1] * w).toFixed(2)}</td>
                  <td className="num sheet-edge">{pct(r.fg, 1)}</td>
                  <td className="num">{(r.fg * w).toFixed(2)}</td>
                  <td className={`lab-verdict lab-win-${r.win}${r.low ? " lab-cell-low" : ""}`} title={r.low ? `Under ${MIN_SHOTS} shots on one side` : undefined} style={r.win === "off" || r.win === "def" ? { backgroundColor: soft(rgb(r.win === "off" ? colors.off : colors.def), 22), boxShadow: `inset 4px 0 0 ${rgb(r.win === "off" ? colors.off : colors.def)}` } : undefined}>
                    {r.win === "even" ? "Even" : `${winner(r)} +${edgeAt(r, "fg")}`}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="lab-links">
        Full charts: <Link href={`/team/${off.id}#${cur.season}`}>{off.school}&rsquo;s shots</Link> ·{" "}
        <Link href={`/team/${def.id}/defense#${cur.season}`}>{def.school}&rsquo;s shots allowed</Link>
      </p>
    </>
  );
}

/**
 * A search box for one side of the matchup. At rest it shows the team
 * that is picked; focusing it clears the box so typing a school or a
 * conference narrows the list.
 */
function TeamSearch({ label, teams, value, onPick }: { label: string; teams: Team[]; value: number; onPick: (id: number) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = `lab-list-${label.toLowerCase()}`;
  const current = teams.find((t) => t.id === value);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return teams;
    // Schools that start with the text, then schools that contain it,
    // then conference matches, so "duke" finds Duke before the ACC.
    const starts: Team[] = [];
    const has: Team[] = [];
    const conf: Team[] = [];
    for (const t of teams) {
      const n = t.school.toLowerCase();
      if (n.startsWith(q)) starts.push(t);
      else if (n.includes(q)) has.push(t);
      else if (t.conf.toLowerCase().includes(q)) conf.push(t);
    }
    return [...starts, ...has, ...conf];
  }, [query, teams]);

  const close = () => {
    setOpen(false);
    setQuery("");
  };
  const choose = (t: Team) => {
    close();
    inputRef.current?.blur();
    onPick(t.id);
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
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
      close();
      inputRef.current?.blur();
    }
  };

  return (
    <label className="lab-search">
      <span>{label}</span>
      <input
        ref={inputRef}
        type="search"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        autoComplete="off"
        value={open ? query : (current?.school ?? "")}
        placeholder={open ? `Search teams (${current?.school ?? ""})` : "Search teams"}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
          setOpen(true);
        }}
        onFocus={() => {
          setQuery("");
          setActive(0);
          setOpen(true);
        }}
        onBlur={() => window.setTimeout(close, 120)}
        onKeyDown={onKeyDown}
      />
      {open && (
        <ul id={listId} className="lab-results" role="listbox">
          {matches.length === 0 && <li className="lab-nomatch">No team matches “{query.trim()}”.</li>}
          {matches.slice(0, 60).map((t, i) => (
            <li key={t.id} role="option" aria-selected={i === active}>
              <button
                type="button"
                className={i === active ? "active" : ""}
                onMouseEnter={() => setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(t)}
              >
                <span>{t.school}</span>
                <span className="lab-results-conf">{t.conf}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </label>
  );
}

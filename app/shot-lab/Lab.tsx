"use client";

import Link from "@/app/Link";
import { useEffect, useMemo, useState } from "react";
import { HOOP, VIEW_H, VIEW_W } from "@/lib/court";
import { CourtLines } from "@/app/charts/ShotChart";
import { LAB_CELLS_AT, LAB_LABEL, LAB_ZONES, type LabFile, type LabTeam, type LabZone } from "./types";

export type LabSeason = { season: number; label: string; live: boolean; url: string };

type Side = { share: number[]; fg: number[]; attempts: number[]; makes: number[]; total: number };
type Team = { id: number; school: string; conf: string; color: string; games: number; off: Side; def: Side };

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
/** Making shots moves less than taking them: a fifth better or worse than Division I is the full color. */
const MAKING_FULL = 0.4;
/** A zone needs this many shots on both sides before its FG% is called anything. */
const MIN_SHOTS = 15;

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
const VERDICT: Record<Verdict, { label: string; say: string; made: string }> = {
  open: { label: "Open door", say: "the offense wants it and the defense gives it up", made: "the offense makes it and the defense lets it in" },
  clash: { label: "Collision", say: "the offense wants it and the defense takes it away", made: "the offense makes it and the defense usually stops it" },
  bait: { label: "Invitation", say: "the defense gives it up and the offense rarely takes it", made: "the defense lets it in and the offense usually misses it" },
  quiet: { label: "Quiet", say: "neither side leans here", made: "neither side stands out here" },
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
  paint: [250, 172],
  mid: [118, 196],
  cornerL: [VIEW_W - CORNER_W / 2, 250],
  cornerR: [CORNER_W / 2, 250],
  arc: [250, 34],
};

function Court({ fill, label, sub, uid }: { fill: (z: LabZone) => string; label: (z: LabZone) => string; sub?: (z: LabZone) => string; uid: string }) {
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
      </defs>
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
      <CourtLines />
      {LAB_ZONES.map((z) => {
        const corner = z === "cornerL" || z === "cornerR";
        const [x, y] = AT[z];
        return (
          <g key={z} textAnchor="middle" fill="#14100D" pointerEvents="none">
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
    // Shot share, then making: FG% and points per shot lean the same way, a shot's worth being fixed by its zone.
    const so = lean(off.off.share[i], league[i][0]);
    const sd = lean(def.def.share[i], league[i][0]);
    const enough = off.off.attempts[i] >= MIN_SHOTS && def.def.attempts[i] >= MIN_SHOTS;
    const mo = off.off.attempts[i] >= MIN_SHOTS ? lean(off.off.fg[i], league[i][1], MAKING_FULL) : 0;
    const md = def.def.attempts[i] >= MIN_SHOTS ? lean(def.def.fg[i], league[i][1], MAKING_FULL) : 0;
    const sv = verdict(so, sd);
    const mv = enough ? verdict(mo, md) : "quiet";
    return { z, i, so, sd, sv, mo, md, mv, o: making ? mo : so, d: making ? md : sd, v: making ? mv : sv };
  });
  /** A zone's number in the view chosen: a share, a FG%, or points per shot. */
  const fmt = (v: number, i: number, places = 0) => (mode === "pts" ? (v * WORTH[LAB_ZONES[i]]).toFixed(2) : pct(v, places));
  const offAt = (i: number, places = 0) => (!making ? pct(off.off.share[i], places) : off.off.attempts[i] ? fmt(off.off.fg[i], i, places) : "–");
  const defAt = (i: number, places = 0) => (!making ? pct(def.def.share[i], places) : def.def.attempts[i] ? fmt(def.def.fg[i], i, places) : "–");
  const d1At = (i: number, places = 0) => fmt(league[i][making ? 1 : 0], i, places);
  const ix = (z: LabZone) => LAB_ZONES.indexOf(z);
  const unit = mode === "pts" ? " points a shot" : "";
  // The loudest zone of each kind, for the lines above the courts.
  const loudest = (v: Verdict) => rows.filter((r) => r.v === v).sort((a, b) => Math.abs(b.o) + Math.abs(b.d) - Math.abs(a.o) - Math.abs(a.d))[0];
  const lines = (["clash", "open", "bait"] as Verdict[]).flatMap((v) => {
    const r = loudest(v);
    if (!r) return [];
    const at = WHERE[r.z];
    const [takes, allows, d1] = [offAt(r.i), defAt(r.i), d1At(r.i)];
    if (making) {
      const scores = mode === "pts" ? "scores" : "makes";
      return [{
        v,
        text:
          v === "clash"
            ? `${off.school} ${scores} ${takes}${unit} ${at}; ${def.school} allows only ${allows} there. Division I: ${d1}.`
            : v === "open"
              ? `${off.school} ${scores} ${takes}${unit} ${at}, and ${def.school} allows ${allows} there. Division I: ${d1}.`
              : `${def.school} allows ${allows}${unit} ${at}, but ${off.school} ${scores} only ${takes} there. Division I: ${d1}.`,
      }];
    }
    return [{
      v,
      text:
        v === "clash"
          ? `${off.school} takes ${takes} of its shots ${at}; ${def.school} allows only ${allows} there. Division I: ${d1}.`
          : v === "open"
            ? `${off.school} takes ${takes} of its shots ${at}, and ${def.school} gives up ${allows} there. Division I: ${d1}.`
            : `${def.school} gives up ${allows} of its shots ${at}, but ${off.school} takes only ${takes} there. Division I: ${d1}.`,
    }];
  });

  const pick = (label: string, value: number, set: (id: number) => void) => (
    <label>
      <span>{label}</span>
      <select value={value} onChange={(e) => set(Number(e.target.value))}>
        {teams.map((t) => (
          <option key={t.id} value={t.id}>
            {t.school}
          </option>
        ))}
      </select>
    </label>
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
        <span style={{ borderColor: off.color }}>{off.school}&rsquo;s offense</span> against{" "}
        <span style={{ borderColor: def.color }}>{def.school}&rsquo;s defense</span>
      </h2>
      {lines.length > 0 ? (
        <ul className="lab-lines">
          {lines.map((l) => (
            <li key={l.v} className={`lab-${l.v}`}>
              <strong>{VERDICT[l.v].label}.</strong> {l.text}
            </li>
          ))}
        </ul>
      ) : (
        <p className="lab-quiet-note">
          {making
            ? `Nothing stands out: what ${off.school} makes and what ${def.school} allows are both close to the Division I norm.`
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
          <Court uid="lab-o" fill={(z) => amount(rows[ix(z)].o)} label={(z) => offAt(ix(z))} sub={(z) => `D1 ${d1At(ix(z))}`} />
        </figure>
        <figure className="lab-main">
          <figcaption>
            <strong>Where they meet</strong>
            <span>
              {mode === "share" ? "Share the offense takes / share the defense allows" : mode === "fg" ? "FG% the offense makes / FG% the defense allows" : "Points per shot the offense scores / the defense allows"}
            </span>
          </figcaption>
          <Court
            uid="lab-x"
            fill={(z) => {
              const r = rows[ix(z)];
              return verdictColor(r.v, r.o, r.d);
            }}
            label={(z) => `${offAt(ix(z))} / ${defAt(ix(z))}`}
            sub={(z) => VERDICT[rows[ix(z)].v].label}
          />
        </figure>
        <figure>
          <figcaption>
            <strong>{mode === "share" ? `Where ${def.school} lets teams shoot` : `What ${def.school} allows`}</strong>
            <span>
              {mode === "share" ? "Share of opponents’ shots" : mode === "fg" ? "Opponents’ FG% by zone" : "Opponents’ points per shot by zone"} · {def.def.total.toLocaleString("en-US")} shots
            </span>
          </figcaption>
          <Court uid="lab-d" fill={(z) => amount(rows[ix(z)].d)} label={(z) => defAt(ix(z))} sub={(z) => `D1 ${d1At(ix(z))}`} />
        </figure>
      </div>

      <div className="lab-keys">
        <span className="lab-key"><i style={{ background: amount(-1) }} />Less than Division I</span>
        <span className="lab-key"><i style={{ background: amount(1) }} />More than Division I</span>
        <span className="lab-key"><i style={{ background: verdictColor("clash", 1, 1) }} />Collision: {making ? VERDICT.clash.made : VERDICT.clash.say}</span>
        <span className="lab-key"><i style={{ background: verdictColor("open", 1, 1) }} />Open door: {making ? VERDICT.open.made : VERDICT.open.say}</span>
        <span className="lab-key"><i style={{ background: verdictColor("bait", 1, 1) }} />Invitation: {making ? VERDICT.bait.made : VERDICT.bait.say}</span>
        {making && <span className="lab-key">A zone needs {MIN_SHOTS} shots on each side to be called.</span>}
      </div>

      <div className="sheet-scroll lab-table">
        <table className="sheet">
          <thead>
            <tr className="sheet-groups">
              <th />
              <th colSpan={4} scope="colgroup">Share of shots</th>
              <th colSpan={3} scope="colgroup">Field goal %</th>
              <th colSpan={4} scope="colgroup">Points per shot</th>
            </tr>
            <tr>
              <th scope="col">Zone</th>
              <th scope="col" className="num sheet-edge">{off.school} takes</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col">Where they meet</th>
              <th scope="col" className="num sheet-edge">{off.school} makes</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col" className="num sheet-edge">{off.school} scores</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col">Where they meet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const tint = (t: number) => ({ backgroundColor: amount(t).replace("rgb", "rgba").replace(")", ",0.45)") });
              const [oa, da] = [off.off.attempts[r.i], def.def.attempts[r.i]];
              const w = WORTH[r.z];
              return (
                <tr key={r.z}>
                  <th scope="row" className="lab-zone">{LAB_LABEL[r.z]}</th>
                  <td className="num sheet-edge" style={tint(r.so)}>{pct(off.off.share[r.i], 1)}</td>
                  <td className="num" style={tint(r.sd)}>{pct(def.def.share[r.i], 1)}</td>
                  <td className="num sheet-info">{pct(league[r.i][0], 1)}</td>
                  <td className={`lab-verdict lab-${r.sv}`}>{VERDICT[r.sv].label}</td>
                  <td className="num sheet-edge" style={tint(r.mo)} title={`${off.off.makes[r.i]}/${oa}`}>{oa ? pct(off.off.fg[r.i], 1) : "–"}</td>
                  <td className="num" style={tint(r.md)} title={`${def.def.makes[r.i]}/${da}`}>{da ? pct(def.def.fg[r.i], 1) : "–"}</td>
                  <td className="num sheet-info">{pct(league[r.i][1], 1)}</td>
                  <td className="num sheet-edge" style={tint(r.mo)}>{oa ? (off.off.fg[r.i] * w).toFixed(2) : "–"}</td>
                  <td className="num" style={tint(r.md)}>{da ? (def.def.fg[r.i] * w).toFixed(2) : "–"}</td>
                  <td className="num sheet-info">{(league[r.i][1] * w).toFixed(2)}</td>
                  <td className={`lab-verdict lab-${r.mv}`}>{VERDICT[r.mv].label}</td>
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

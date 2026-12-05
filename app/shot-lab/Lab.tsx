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
const lean = (share: number, league: number) => Math.max(-1, Math.min(1, (share - league) / league / 0.5));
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
  paint: [250, 172],
  mid: [118, 196],
  cornerL: [VIEW_W - CORNER_W / 2, 250],
  cornerR: [CORNER_W / 2, 250],
  arc: [250, 34],
};

function Court({ fill, label, sub, uid }: { fill: (z: LabZone) => string; label: (z: LabZone) => string; sub?: (z: LabZone) => string; uid: string }) {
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
            <text x={x} y={y} fontSize={corner ? 11 : z === "rim" ? 15 : 19} fontWeight={700}>
              {label(z)}
            </text>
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
  const [offId, setOffId] = useState(start[0]);
  const [defId, setDefId] = useState(start[1]);
  const [data, setData] = useState<{ url: string; file: LabFile } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const read = () => {
      const [o, d, s] = window.location.hash.slice(1).split("/").map(Number);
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
  const go = (o: number, d: number, s: number) => {
    setOffId(o);
    setDefId(d);
    setSeason(s);
    window.history.replaceState(null, "", `#${o}/${d}/${s}`);
  };

  const league = file.league;
  const rows = LAB_ZONES.map((z, i) => {
    const o = lean(off.off.share[i], league[i][0]);
    const d = lean(def.def.share[i], league[i][0]);
    return { z, i, o, d, v: verdict(o, d) };
  });
  // The loudest zone of each kind, for the lines above the courts.
  const loudest = (v: Verdict) => rows.filter((r) => r.v === v).sort((a, b) => Math.abs(b.o) + Math.abs(b.d) - Math.abs(a.o) - Math.abs(a.d))[0];
  const lines = (["clash", "open", "bait"] as Verdict[]).flatMap((v) => {
    const r = loudest(v);
    if (!r) return [];
    const at = WHERE[r.z];
    const [takes, allows, d1] = [pct(off.off.share[r.i]), pct(def.def.share[r.i]), pct(league[r.i][0])];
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
        <p className="lab-quiet-note">Nothing stands out: where {off.school} shoots and where {def.school} lets teams shoot are both close to the Division I norm.</p>
      )}

      <div className="lab-courts">
        <figure>
          <figcaption>
            <strong>Where {off.school} shoots</strong>
            <span>Share of its shots · {off.off.total.toLocaleString("en-US")} shots</span>
          </figcaption>
          <Court uid="lab-o" fill={(z) => amount(rows[LAB_ZONES.indexOf(z)].o)} label={(z) => pct(off.off.share[LAB_ZONES.indexOf(z)])} sub={(z) => `D1 ${pct(league[LAB_ZONES.indexOf(z)][0])}`} />
        </figure>
        <figure className="lab-main">
          <figcaption>
            <strong>Where they meet</strong>
            <span>Offense share over defense share allowed</span>
          </figcaption>
          <Court
            uid="lab-x"
            fill={(z) => {
              const r = rows[LAB_ZONES.indexOf(z)];
              return verdictColor(r.v, r.o, r.d);
            }}
            label={(z) => {
              const i = LAB_ZONES.indexOf(z);
              return `${Math.round(100 * off.off.share[i])} / ${Math.round(100 * def.def.share[i])}`;
            }}
            sub={(z) => VERDICT[rows[LAB_ZONES.indexOf(z)].v].label}
          />
        </figure>
        <figure>
          <figcaption>
            <strong>Where {def.school} lets teams shoot</strong>
            <span>Share of opponents&rsquo; shots · {def.def.total.toLocaleString("en-US")} shots</span>
          </figcaption>
          <Court uid="lab-d" fill={(z) => amount(rows[LAB_ZONES.indexOf(z)].d)} label={(z) => pct(def.def.share[LAB_ZONES.indexOf(z)])} sub={(z) => `D1 ${pct(league[LAB_ZONES.indexOf(z)][0])}`} />
        </figure>
      </div>

      <div className="lab-keys">
        <span className="lab-key"><i style={{ background: amount(-1) }} />Less than Division I</span>
        <span className="lab-key"><i style={{ background: amount(1) }} />More than Division I</span>
        <span className="lab-key"><i style={{ background: verdictColor("clash", 1, 1) }} />Collision: {VERDICT.clash.say}</span>
        <span className="lab-key"><i style={{ background: verdictColor("open", 1, 1) }} />Open door: {VERDICT.open.say}</span>
        <span className="lab-key"><i style={{ background: verdictColor("bait", 1, 1) }} />Invitation: {VERDICT.bait.say}</span>
      </div>

      <div className="sheet-scroll lab-table">
        <table className="sheet">
          <thead>
            <tr className="sheet-groups">
              <th />
              <th colSpan={3} scope="colgroup">Share of shots</th>
              <th colSpan={3} scope="colgroup">Field goal %</th>
              <th />
            </tr>
            <tr>
              <th scope="col">Zone</th>
              <th scope="col" className="num sheet-edge">{off.school} takes</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col" className="num sheet-edge">{off.school} makes</th>
              <th scope="col" className="num">{def.school} allows</th>
              <th scope="col" className="num">Division I</th>
              <th scope="col" className="sheet-edge">Where they meet</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.z}>
                <th scope="row" className="lab-zone">{LAB_LABEL[r.z]}</th>
                <td className="num sheet-edge" style={{ backgroundColor: amount(r.o).replace("rgb", "rgba").replace(")", ",0.45)") }}>{pct(off.off.share[r.i], 1)}</td>
                <td className="num" style={{ backgroundColor: amount(r.d).replace("rgb", "rgba").replace(")", ",0.45)") }}>{pct(def.def.share[r.i], 1)}</td>
                <td className="num sheet-info">{pct(league[r.i][0], 1)}</td>
                <td className="num sheet-edge" title={`${off.off.makes[r.i]}/${off.off.attempts[r.i]}`}>{off.off.attempts[r.i] ? pct(off.off.fg[r.i], 1) : "–"}</td>
                <td className="num" title={`${def.def.makes[r.i]}/${def.def.attempts[r.i]}`}>{def.def.attempts[r.i] ? pct(def.def.fg[r.i], 1) : "–"}</td>
                <td className="num sheet-info">{pct(league[r.i][1], 1)}</td>
                <td className={`sheet-edge lab-verdict lab-${r.v}`}>{VERDICT[r.v].label}</td>
              </tr>
            ))}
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

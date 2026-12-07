import Link from "@/app/Link";
import { conferenceOf } from "@/lib/conferences";
import {
  LIVE_SEASON,
  SEASONS,
  accentFor,
  getQuality,
  getTeam,
  seasonLabel,
  type Season,
} from "@/lib/static-data";
import type { PlayerSeason } from "./PlayersTable";
import type { TeamSeason } from "./TeamsTable";

/** Pieces the shot-quality pages share. Build time only. */

const TABS = [
  { key: "teams", href: "/shot-quality", label: "Teams" },
  { key: "players", href: "/shot-quality/players", label: "Players" },
  { key: "method", href: "/shot-quality/method", label: "How it works" },
] as const;

export function QualityHeader({
  active,
  title,
  children,
}: {
  active: (typeof TABS)[number]["key"];
  title: string;
  children: React.ReactNode;
}) {
  return (
    <header>
      <span className="rank-season">2025–26 and 2026–27</span>
      <h1>{title}</h1>
      <p className="rank-lede">{children}</p>
      <nav className="rank-tabs" aria-label="Shot quality">
        {TABS.map((t) => (
          <Link
            key={t.key}
            href={t.href}
            className={t.key === active ? "is-active" : ""}
            aria-current={t.key === active ? "page" : undefined}
          >
            {t.label}
          </Link>
        ))}
      </nav>
    </header>
  );
}

/** Seasons that have ratings, newest first. */
export const ratedSeasons = (): Season[] => SEASONS.filter((s) => getQuality(s));

export function teamSeasons(): TeamSeason[] {
  return ratedSeasons().map((s) => {
    const file = getQuality(s)!;
    return {
      season: s,
      label: seasonLabel(s),
      live: s === LIVE_SEASON,
      rows: file.teams.map((t) => {
        const team = getTeam(s, t.team_id);
        return {
          id: t.team_id,
          school: team?.school ?? "Unknown",
          conference: (team && conferenceOf(team.id, s, team.conference)) ?? "Independent",
          color: accentFor(team),
          rank: t.rank,
          rating: t.rating,
          off: t.offense.rating,
          offRank: t.offense.rank,
          offQuality: t.offense.qualityRating,
          offMaking: t.offense.makingRating,
          offPerShot: t.offense.quality,
          def: t.defense.rating,
          defRank: t.defense.rank,
          defQuality: t.defense.qualityRating,
          defMaking: t.defense.makingRating,
          defPerShot: t.defense.quality,
        };
      }),
    };
  });
}

/**
 * Ranked players only, as bare rows: there are a couple of thousand a
 * season and the table carries all of them for its search box.
 */
export function playerSeasons(): PlayerSeason[] {
  return ratedSeasons().map((s) => {
    const file = getQuality(s)!;
    return {
      season: s,
      label: seasonLabel(s),
      live: s === LIVE_SEASON,
      minAttempts: file.minAttempts,
      rows: file.players
        .filter((p) => p.rank)
        .map((p) => [
          p.player_id,
          p.name,
          getTeam(s, p.team_id)?.school ?? "",
          p.rank!,
          Math.round(p.rating),
          Math.round(p.qualityRating),
          Math.round(p.makingRating),
          Math.round(p.volumeRating ?? 50),
          Math.round(p.creationRating ?? 50),
          p.shots,
          Math.round(p.quality * 100) / 100,
          p.added,
        ]),
    };
  });
}

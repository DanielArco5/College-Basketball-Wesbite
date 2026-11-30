import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { teamIds } from "@/lib/static-data";
import ChartView from "@/app/charts/ChartView";
import { rostersFor, teamPage } from "@/app/charts/build";
import "@/app/charts/charts.css";

// Its own route rather than a toggle: shots allowed answers a different
// question from shots taken, and deserves a URL that can be shared.
export function generateStaticParams() {
  return [...teamIds()].map((id) => ({ id: String(id) }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: PageProps<"/team/[id]/defense">): Promise<Metadata> {
  const page = teamPage(Number((await params).id), "defense");
  if (!page) return {};
  return {
    title: `${page.name} shots allowed`,
    description: `Where opponents shoot from against ${page.name} and how well, zone by zone, measured against the Division I average.`,
  };
}

export default async function TeamDefensePage({ params }: PageProps<"/team/[id]/defense">) {
  const id = Number((await params).id);
  const page = teamPage(id, "defense");
  if (!page) notFound();

  return (
    <ChartView
      key={id}
      mode="team"
      side="defense"
      id={id}
      name={page.name}
      seasons={page.seasons}
      rosters={rostersFor(id)}
    />
  );
}

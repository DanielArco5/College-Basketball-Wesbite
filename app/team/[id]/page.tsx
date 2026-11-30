import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { teamIds } from "@/lib/static-data";
import ChartView from "@/app/charts/ChartView";
import { rostersFor, teamPage } from "@/app/charts/build";
import "@/app/charts/charts.css";

export function generateStaticParams() {
  return [...teamIds()].map((id) => ({ id: String(id) }));
}

export const dynamicParams = false;

export async function generateMetadata({ params }: PageProps<"/team/[id]">): Promise<Metadata> {
  const page = teamPage(Number((await params).id), "offense");
  if (!page) return {};
  return {
    title: `${page.name} shot chart`,
    description: `Where ${page.name} shoots from and how well, zone by zone, measured against the Division I average.`,
  };
}

export default async function TeamPage({ params }: PageProps<"/team/[id]">) {
  const id = Number((await params).id);
  const page = teamPage(id, "offense");
  if (!page) notFound();

  return (
    <ChartView
      key={id}
      mode="team"
      side="offense"
      id={id}
      name={page.name}
      seasons={page.seasons}
      rosters={rostersFor(id)}
    />
  );
}

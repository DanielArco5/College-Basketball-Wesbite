import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { playerIds } from "@/lib/static-data";
import ChartView from "@/app/charts/ChartView";
import { playerPage } from "@/app/charts/build";
import "@/app/charts/charts.css";

// Every page that can exist, enumerated at build time. This is what
// replaces the query string: Next writes one HTML file per id here.
export function generateStaticParams() {
  return [...playerIds()].map((id) => ({ id: String(id) }));
}

// Anything not listed above is a 404, not a page rendered on request.
export const dynamicParams = false;

export async function generateMetadata({ params }: PageProps<"/player/[id]">): Promise<Metadata> {
  const page = playerPage(Number((await params).id));
  if (!page) return {};
  return {
    title: `${page.name} shot chart`,
    description: `Where ${page.name} shoots from and how well, zone by zone, measured against the Division I average.`,
  };
}

export default async function PlayerPage({ params }: PageProps<"/player/[id]">) {
  const id = Number((await params).id);
  const page = playerPage(id);
  if (!page) notFound();

  return <ChartView key={id} mode="player" side="offense" id={id} name={page.name} seasons={page.seasons} />;
}

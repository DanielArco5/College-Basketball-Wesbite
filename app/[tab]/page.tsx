import type { Metadata } from "next";
import { notFound } from "next/navigation";
import HomeView, { TABS } from "../HomeView";

/**
 * The home page's other tabs, each at its own path: /top25, /all,
 * /conferences, /ap, /shots, /wire and /method. They used to be
 * /?tab=top25 and so on; a static site has no query string to read.
 */
export function generateStaticParams() {
  return TABS.filter((t) => t.key !== "overview").map((t) => ({ tab: t.key }));
}

// Only the tabs above exist here; any other top-level path is a 404.
export const dynamicParams = false;

export async function generateMetadata({ params }: PageProps<"/[tab]">): Promise<Metadata> {
  const { tab } = await params;
  const label = TABS.find((t) => t.key === tab)?.label;
  return label ? { title: label } : {};
}

export default async function HomeTab({ params }: PageProps<"/[tab]">) {
  const { tab } = await params;
  const found = TABS.find((t) => t.key === tab && t.key !== "overview");
  if (!found) notFound();
  return <HomeView tab={found.key} />;
}

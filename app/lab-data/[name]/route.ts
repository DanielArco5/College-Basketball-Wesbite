import { labFile, labNames } from "@/app/shot-lab/data";

/** The Shot Lab's data as static JSON: one file per season, written by `next build` into out/lab-data/. */

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return labNames().map((name) => ({ name }));
}

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const data = labFile((await params).name);
  return data ? Response.json(data) : new Response("Not found", { status: 404 });
}

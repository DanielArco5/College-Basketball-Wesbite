import { sheet, sheetNames } from "@/app/leaders/sheets";

/**
 * The leaderboard tables as static JSON: `next build` writes one file per
 * name below into out/sheets/, and the leaderboard pages fetch the one
 * they are showing.
 */

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
  return sheetNames().map((name) => ({ name }));
}

export async function GET(_: Request, { params }: { params: Promise<{ name: string }> }) {
  const data = sheet((await params).name);
  return data ? Response.json(data) : new Response("Not found", { status: 404 });
}

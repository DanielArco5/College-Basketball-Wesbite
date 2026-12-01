/**
 * Fill free_throw_events for days imported before the table existed,
 * from the raw plays the import archived in ingest_raw. No
 * CollegeBasketballData calls.
 *
 *   npm run backfill-free-throws                 # 2026-27, report only
 *   npm run backfill-free-throws -- --write      # and save
 *   npm run backfill-free-throws -- --season 2027 --write
 *
 * One archived day at a time, with a pause between, to go easy on the
 * free database. Safe to run again: rows are keyed by play.
 *
 * Needs supabase/free-throws.sql run once in the SQL editor.
 */

import { createClient } from "@supabase/supabase-js";
import { freeThrowRows, type FtPlay, type FtRow, type TripKind } from "./free-throws";

const args = process.argv.slice(2);
const WRITE = args.includes("--write");
const SEASON = Number(args.includes("--season") ? args[args.indexOf("--season") + 1] : 2027);

const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
  auth: { persistSession: false },
});

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function retry<T>(what: string, run: () => PromiseLike<{ data: T | null; error: { message: string } | null }>) {
  let last = "";
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data, error } = await run();
    if (!error) return data;
    // The database answers with an HTML error page when it's overloaded.
    last = error.message.slice(0, 120);
    await sleep(4000 * (attempt + 1));
  }
  throw new Error(`${what}: ${last}`);
}

async function main() {
  const meta = await retry("list archive", () =>
    db.from("ingest_raw").select("id,params").eq("endpoint", "/plays/date").order("id").limit(2000),
  );
  // The newest copy of each day.
  const latest = new Map<string, number>();
  for (const r of (meta ?? []) as { id: number; params: { date?: string; season?: string } | null }[]) {
    if (r.params?.season !== String(SEASON) || !r.params.date) continue;
    latest.set(r.params.date.slice(0, 10), r.id);
  }
  const days = [...latest].sort();
  console.log(`${days.length} archived days for ${SEASON}${WRITE ? "" : " (report only; add --write to save)"}\n`);

  const seen = new Set<string>();
  const trips = new Map<string, { kind: TripKind; shots: number; makes: number }>();
  let total = 0;
  for (const [day, id] of days) {
    const row = await retry(`read ${day}`, () => db.from("ingest_raw").select("payload").eq("id", id).maybeSingle());
    const plays = ((row as { payload?: FtPlay[] } | null)?.payload ?? []).filter((p) => p.season === SEASON);
    const rows = freeThrowRows(plays).filter((r) => !seen.has(r.source_play_id));
    for (const r of rows) {
      seen.add(r.source_play_id);
      const t = trips.get(r.trip_id) ?? { kind: r.trip_kind, shots: 0, makes: 0 };
      t.shots += 1;
      if (r.made) t.makes += 1;
      trips.set(r.trip_id, t);
    }
    if (WRITE) await save(rows);
    total += rows.length;
    console.log(`${day}: ${rows.length} free throws`);
    await sleep(WRITE ? 2500 : 800);
  }

  console.log(`\n${total} free throws, ${trips.size} trips${WRITE ? ", saved" : ""}.`);
  const kinds: TripKind[] = ["two", "three", "and_one", "one_miss", "one_made"];
  for (const kind of kinds) {
    const of = [...trips.values()].filter((t) => t.kind === kind);
    const shots = of.reduce((n, t) => n + t.shots, 0);
    const makes = of.reduce((n, t) => n + t.makes, 0);
    console.log(
      `  ${kind.padEnd(9)} ${String(of.length).padStart(6)} trips  ${String(shots).padStart(6)} FTA  ` +
        `${shots ? ((100 * makes) / shots).toFixed(1) : "-"}%  ${of.length ? (makes / of.length).toFixed(2) : "-"} pts/trip`,
    );
  }
}

async function save(rows: FtRow[]) {
  // A player whose only plays are free throws isn't in players yet.
  const shooters = new Map<number, { id: number; name: string }>();
  for (const r of rows) if (r.player_id != null) shooters.set(r.player_id, { id: r.player_id, name: r.player_name ?? "Unknown" });
  await retry("save players", () =>
    db.from("players").upsert([...shooters.values()], { onConflict: "id", ignoreDuplicates: true }).then((r) => ({ data: true, error: r.error })),
  );
  for (let i = 0; i < rows.length; i += 500) {
    const chunk = rows.slice(i, i + 500);
    await retry("save free throws", () =>
      db.from("free_throw_events").upsert(chunk, { onConflict: "source_play_id" }).then((r) => ({ data: true, error: r.error })),
    );
    await sleep(400);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});

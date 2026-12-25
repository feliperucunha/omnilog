import type { Prisma, PrismaClient } from "@prisma/client";

/** Player counts from a `players` query value ("2,4,6"); 6 means "6 or more". */
export function parseBoardGamePlayerCounts(raw: unknown): number[] {
  if (typeof raw !== "string") return [];
  return raw
    .trim()
    .split(",")
    .map((s) => parseInt(s, 10))
    .filter((n) => !Number.isNaN(n) && n >= 1);
}

/**
 * External ids of board games that support any of the selected player counts, or `null` when no
 * players filter applies. An empty array means nothing can match.
 */
export async function boardGameExternalIdsForPlayers(
  prisma: PrismaClient,
  mediaType: string | undefined,
  rawPlayers: unknown
): Promise<string[] | null> {
  if (mediaType !== "boardgames") return null;
  const counts = parseBoardGamePlayerCounts(rawPlayers);
  if (counts.length === 0) return null;
  const conditions: Prisma.ItemDetailCacheWhereInput[] = counts.map((count) =>
    count >= 6 ? { playersMax: { gte: 6 } } : { playersMin: { lte: count }, playersMax: { gte: count } }
  );
  const matching = await prisma.itemDetailCache.findMany({
    where: { mediaType: "boardgames", OR: conditions },
    select: { externalId: true },
  });
  return [...new Set(matching.map((i) => i.externalId))];
}

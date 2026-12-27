import { MEDIA_TYPES, type MediaType } from "@geeklogs/shared";
import { parseGenresJson } from "./serializeLog.js";

export const DIGEST_HIGHLIGHT_LIMIT = 3;
export const DIGEST_IN_PROGRESS_LIMIT = 3;

export type DigestTitleRef = {
  title: string;
  mediaType: MediaType;
  externalId: string;
  /** Absolute https URL only (email clients cannot load relative or proxied paths). */
  image: string | null;
};

export type DigestHighlight = DigestTitleRef & {
  /** 0.5–5 in half steps; null when unrated. */
  stars: number | null;
};

export type DigestCompletedLog = {
  title: string;
  mediaType: string;
  externalId: string;
  image: string | null;
  grade: number | null;
  genres: string | null;
  completedAt: Date | null;
};

export type CompletedSummary = {
  byMedia: { mediaType: MediaType; count: number }[];
  highlights: DigestHighlight[];
  topGenre: { name: string; count: number } | null;
  averageStars: number | null;
};

function asMediaType(value: string): MediaType | null {
  return (MEDIA_TYPES as readonly string[]).includes(value) ? (value as MediaType) : null;
}

export type UserDigestStats = {
  logsAdded: number;
  completedCount: number;
  reviewsCount: number;
  totalHours: number;
  logsWithPositiveHours: number;
  /** Totals per ISO 4217 currency code (minor units summed). */
  spendByCurrency: Record<string, number>;
  /** BoardGameMatch rows with playedAt in the digest window (own logs + tagged on others' logs). */
  boardGameSessionsLogged: number;
  /** Logs with mediaType boardgames and completedAt in the window. */
  boardGamesCompleted: number;
  /** Logs with mediaType boardgames and createdAt in the window. */
  boardGamesAdded: number;
  /** Distinct UTC days with a log added, finished, or a board game match played. */
  activeDays: number;
  previous: { completedCount: number; totalHours: number };
  /** Finished from Jan 1 (UTC) of the period's year through the end of the period. */
  yearToDateCompleted: number;
  completed: CompletedSummary;
  /** Current snapshot at send time, most recently touched first. */
  inProgress: { count: number; items: DigestTitleRef[] };
};

export function hasDigestActivity(stats: UserDigestStats): boolean {
  return stats.logsAdded > 0 || stats.completedCount > 0 || stats.boardGameSessionsLogged > 0;
}

export function gradeToStars(grade: number | null | undefined): number | null {
  if (grade == null || !Number.isFinite(grade) || grade <= 0) return null;
  return Math.round(Math.max(0, Math.min(5, grade / 2)) * 2) / 2;
}

export function emailSafeImageUrl(image: string | null | undefined): string | null {
  const url = image?.trim();
  return url && /^https:\/\//i.test(url) ? url : null;
}

export function toDigestTitleRef(log: {
  title: string;
  mediaType: string;
  externalId: string;
  image: string | null;
}): DigestTitleRef | null {
  const mediaType = asMediaType(log.mediaType);
  if (!mediaType) return null;
  return { title: log.title, mediaType, externalId: log.externalId, image: emailSafeImageUrl(log.image) };
}

export function summarizeCompletedLogs(logs: DigestCompletedLog[]): CompletedSummary {
  const mediaCounts = new Map<MediaType, number>();
  const genreCounts = new Map<string, { name: string; count: number }>();
  let starSum = 0;
  let starCount = 0;

  for (const log of logs) {
    const mediaType = asMediaType(log.mediaType);
    if (mediaType) mediaCounts.set(mediaType, (mediaCounts.get(mediaType) ?? 0) + 1);
    const stars = gradeToStars(log.grade);
    if (stars != null) {
      starSum += stars;
      starCount += 1;
    }
    const seen = new Set<string>();
    for (const genre of parseGenresJson(log.genres) ?? []) {
      const key = genre.trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const entry = genreCounts.get(key);
      if (entry) entry.count += 1;
      else genreCounts.set(key, { name: genre.trim(), count: 1 });
    }
  }

  const byMedia = [...mediaCounts.entries()]
    .map(([mediaType, count]) => ({ mediaType, count }))
    .sort((a, b) => b.count - a.count || MEDIA_TYPES.indexOf(a.mediaType) - MEDIA_TYPES.indexOf(b.mediaType));

  const topGenreEntry = [...genreCounts.values()].sort(
    (a, b) => b.count - a.count || a.name.localeCompare(b.name)
  )[0];

  const highlights = [...logs]
    .sort((a, b) => {
      const sa = gradeToStars(a.grade) ?? -1;
      const sb = gradeToStars(b.grade) ?? -1;
      if (sa !== sb) return sb - sa;
      return (b.completedAt?.getTime() ?? 0) - (a.completedAt?.getTime() ?? 0);
    })
    .flatMap((log) => {
      const ref = toDigestTitleRef(log);
      return ref ? [{ ...ref, stars: gradeToStars(log.grade) }] : [];
    })
    .slice(0, DIGEST_HIGHLIGHT_LIMIT);

  return {
    byMedia,
    highlights,
    topGenre: topGenreEntry && topGenreEntry.count > 1 ? topGenreEntry : null,
    averageStars: starCount > 0 ? Math.round((starSum / starCount) * 10) / 10 : null,
  };
}

/** Distinct UTC calendar days that had any activity. */
export function countActiveDays(dates: (Date | null | undefined)[]): number {
  const days = new Set<string>();
  for (const d of dates) {
    if (d && !Number.isNaN(d.getTime())) days.add(d.toISOString().slice(0, 10));
  }
  return days.size;
}

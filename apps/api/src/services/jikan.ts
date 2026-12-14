import {
  decodeHtmlEntities,
  DEFAULT_ANIME_MANGA_TITLE_LANGUAGE,
  pickJikanAnimeMangaTitle,
  type AnimeMangaTitleLanguage,
  type AnimeMangaTitleParts,
  type SearchResult,
  type ItemDetail,
  SEARCH_RESULTS_PAGE_SIZE,
} from "@geeklogs/shared";
import { sortSearchResults } from "../lib/sortSearchResults.js";
import { getAnimeByIdAnilist, getMangaByIdAnilist, searchAnimeAnilist, searchMangaAnilist } from "./anilist.js";
import { searchAnimeKitsu, searchMangaKitsu } from "./kitsu.js";
import { upstreamFetch } from "../lib/upstreamFetch.js";

async function jikanFetch(url: string, init?: RequestInit): Promise<Response> {
  return upstreamFetch(url, { ...init, provider: "jikan", retry: true });
}

/** 16:9 trailer still from Jikan. MAL has no banner; hqdefault is more reliable than maxres. */
export function jikanTrailerCoverUrl(
  images: { large_image_url?: string | null; maximum_image_url?: string | null } | null | undefined
): string | null {
  const large = images?.large_image_url?.trim();
  if (large) return large;
  const maximum = images?.maximum_image_url?.trim();
  return maximum || null;
}

/** Map our sort value to Jikan order_by and sort (asc/desc). */
function jikanOrderParams(sort: string | undefined): { order_by?: string; sort?: string } {
  if (!sort || sort === "relevance") return {};
  switch (sort) {
    case "title_asc": return { order_by: "title", sort: "asc" };
    case "title_desc": return { order_by: "title", sort: "desc" };
    case "score_desc": return { order_by: "score", sort: "desc" };
    case "start_date_desc": return { order_by: "start_date", sort: "desc" };
    case "start_date_asc": return { order_by: "start_date", sort: "asc" };
    default: return {};
  }
}

const BASE = "https://api.jikan.moe/v4";

type JikanTitleFields = {
  title?: string | null;
  title_english?: string | null;
  title_japanese?: string | null;
};

function jikanTitleVariants(parts: JikanTitleFields): AnimeMangaTitleParts {
  return {
    romaji: parts.title?.trim() ? decodeHtmlEntities(parts.title.trim()) : null,
    english: parts.title_english?.trim() ? decodeHtmlEntities(parts.title_english.trim()) : null,
    native: parts.title_japanese?.trim() ? decodeHtmlEntities(parts.title_japanese.trim()) : null,
  };
}

function jikanDisplayTitle(
  parts: JikanTitleFields,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): string {
  return decodeHtmlEntities(pickJikanAnimeMangaTitle(parts, preference));
}

/** Jikan caps `limit` at 25 per page; merge two pages for up to `SEARCH_RESULTS_PAGE_SIZE` unique MAL ids. */
const JIKAN_SEARCH_PAGE_LIMIT = 25;

function mergeJikanRowsByMalId<T extends { mal_id: number }>(rows: T[]): T[] {
  const seen = new Set<number>();
  const out: T[] = [];
  for (const row of rows) {
    if (seen.has(row.mal_id)) continue;
    seen.add(row.mal_id);
    out.push(row);
    if (out.length >= SEARCH_RESULTS_PAGE_SIZE) break;
  }
  return out;
}

async function fetchJikanSearchPages<T extends { mal_id: number }>(
  path: "anime" | "manga",
  q: string,
  sort: string | undefined
): Promise<T[]> {
  const buildParams = (page: string) => {
    const params = new URLSearchParams({
      q,
      limit: String(JIKAN_SEARCH_PAGE_LIMIT),
      page,
    });
    const order = jikanOrderParams(sort);
    if (order.order_by) params.set("order_by", order.order_by);
    if (order.sort) params.set("sort", order.sort);
    return params;
  };
  const res1 = await jikanFetch(`${BASE}/${path}?${buildParams("1").toString()}`);
  if (!res1.ok) return [];
  const data1 = (await res1.json()) as { data?: T[] };
  const page1 = data1.data ?? [];
  let page2: T[] = [];
  try {
    const res2 = await jikanFetch(`${BASE}/${path}?${buildParams("2").toString()}`);
    if (res2.ok) {
      const data2 = (await res2.json()) as { data?: T[] };
      page2 = data2.data ?? [];
    }
  } catch {
    /* keep page 1 when the second page times out */
  }
  return mergeJikanRowsByMalId([...page1, ...page2]);
}

function toItemDetail(
  d: { mal_id?: number; title?: string; published?: { from?: string }; images?: { jpg?: { image_url?: string; large_image_url?: string } } },
  id: string
): ItemDetail {
  const year = d.published?.from ? d.published.from.slice(0, 4) : null;
  return {
    id: String(d.mal_id ?? id),
    title: decodeHtmlEntities(d.title ?? "Unknown"),
    image: (d.images?.jpg?.large_image_url ?? d.images?.jpg?.image_url) ?? null,
    year: year ?? null,
    subtitle: null,
  };
}

async function getAnimeByIdJikan(
  id: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  const res = await jikanFetch(`${BASE}/anime/${id}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    data?: {
      mal_id?: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      year?: number;
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
      trailer?: {
        images?: { large_image_url?: string | null; maximum_image_url?: string | null };
      };
      synopsis?: string;
      score?: number;
      rating?: string;
      episodes?: number | null;
      genres?: Array<{ name?: string }>;
      studios?: Array<{ name?: string }>;
      licensors?: Array<{ name?: string }>;
      themes?: Array<{ name?: string }>;
      duration?: string | null;
    };
  };
  const d = data.data;
  if (!d) return null;
  const titleFields: JikanTitleFields = {
    title: d.title,
    title_english: d.title_english,
    title_japanese: d.title_japanese,
  };
  const titleVariants = jikanTitleVariants(titleFields);
  const synopsisRaw = d.synopsis?.trim().slice(0, 2000) || null;
  const description = synopsisRaw ? decodeHtmlEntities(synopsisRaw) : null;
  const genres = d.genres
    ?.map((g) => g.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const studios = d.studios
    ?.map((s) => s.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const licensors = d.licensors
    ?.map((l) => l.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const themes = d.themes
    ?.map((t) => t.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const duration = (typeof d.duration === "string" && d.duration.trim()) ? decodeHtmlEntities(d.duration.trim()) : null;
  return {
    id: String(d.mal_id ?? id),
    title: jikanDisplayTitle(titleFields, preference),
    titleVariants,
    image: (d.images?.jpg?.large_image_url ?? d.images?.jpg?.image_url) ?? null,
    cover: jikanTrailerCoverUrl(d.trailer?.images),
    year: d.year != null ? String(d.year) : null,
    subtitle: null,
    description: description ?? null,
    score: typeof d.score === "number" && d.score > 0 ? d.score : null,
    contentRating: d.rating?.trim() ? decodeHtmlEntities(d.rating.trim()) : null,
    episodesCount: (d.episodes ?? 0) > 0 ? d.episodes! : null,
    genres: genres?.length ? genres : null,
    studios: studios?.length ? studios : null,
    networks: licensors?.length ? licensors : null,
    themes: themes?.length ? themes : null,
    duration: duration ?? null,
  };
}

export async function getAnimeById(
  id: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  try {
    const fromJikan = await getAnimeByIdJikan(id, preference);
    if (fromJikan) return fromJikan;
  } catch {
    // Fall back to AniList on Jikan timeout/network errors.
  }
  return getAnimeByIdAnilist(id, preference);
}

function mergeSearchResultLists(...lists: SearchResult[][]): SearchResult[] {
  const byId = new Map<string, SearchResult>();
  for (const list of lists) {
    for (const r of list) {
      const existing = byId.get(r.id);
      if (existing) {
        byId.set(r.id, {
          ...existing,
          title: r.title || existing.title,
          image: r.image ?? existing.image,
          year: r.year ?? existing.year,
          score: r.score ?? existing.score,
        });
      } else {
        byId.set(r.id, r);
      }
    }
  }
  const ordered: SearchResult[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    for (const r of list) {
      if (seen.has(r.id)) continue;
      const merged = byId.get(r.id);
      if (!merged) continue;
      ordered.push(merged);
      seen.add(r.id);
    }
  }
  return ordered;
}

async function searchAnimeJikan(
  q: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  type Row = {
    mal_id: number;
    title?: string;
    title_english?: string | null;
    title_japanese?: string | null;
    year?: number;
    score?: number;
    images?: { jpg?: { image_url?: string; large_image_url?: string } };
  };
  const list = await fetchJikanSearchPages<Row>("anime", q, undefined);
  return list.map((item) => ({
    id: String(item.mal_id),
    title: jikanDisplayTitle(item, preference),
    image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
    year: item.year != null ? String(item.year) : null,
    subtitle: null,
    score: typeof item.score === "number" && item.score > 0 ? item.score : null,
  }));
}

export async function searchAnime(
  q: string,
  sort?: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const [anilistResults, jikanResults, kitsuResults] = await Promise.all([
    searchAnimeAnilist(q, SEARCH_RESULTS_PAGE_SIZE, preference).catch(() => [] as SearchResult[]),
    searchAnimeJikan(q, preference).catch(() => [] as SearchResult[]),
    searchAnimeKitsu(q, preference).catch(() => [] as SearchResult[]),
  ]);
  const merged = mergeSearchResultLists(anilistResults, jikanResults, kitsuResults);
  return sortSearchResults(merged, sort).slice(0, SEARCH_RESULTS_PAGE_SIZE);
}

async function getMangaByIdJikan(
  id: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  const res = await jikanFetch(`${BASE}/manga/${id}`);
  if (!res.ok) return null;
  const data = (await res.json()) as {
    data?: {
      mal_id?: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      published?: { from?: string };
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
      synopsis?: string;
      score?: number;
      chapters?: number | null;
      volumes?: number | null;
      genres?: Array<{ name?: string }>;
      themes?: Array<{ name?: string }>;
      demographics?: Array<{ name?: string }>;
      serialization?: { name?: string };
      serializations?: Array<{ name?: string }>;
    };
  };
  const d = data.data;
  if (!d) return null;
  const titleFields: JikanTitleFields = {
    title: d.title,
    title_english: d.title_english,
    title_japanese: d.title_japanese,
  };
  const titleVariants = jikanTitleVariants(titleFields);
  const year = d.published?.from ? d.published.from.slice(0, 4) : null;
  const synopsisManga = d.synopsis?.trim().slice(0, 2000) || null;
  const description = synopsisManga ? decodeHtmlEntities(synopsisManga) : null;
  const genres = d.genres
    ?.map((g) => g.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const themes = d.themes
    ?.map((t) => t.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const demographics = d.demographics
    ?.map((x) => x.name)
    .filter(Boolean)
    .map((n) => decodeHtmlEntities(n as string)) as string[] | undefined;
  const serializationRaw =
    (Array.isArray(d.serializations) && d.serializations.length > 0
      ? d.serializations[0]?.name?.trim()
      : d.serialization?.name?.trim()) || null;
  const serialization = serializationRaw ? decodeHtmlEntities(serializationRaw) : null;
  return {
    id: String(d.mal_id ?? id),
    title: jikanDisplayTitle(titleFields, preference),
    titleVariants,
    image: (d.images?.jpg?.large_image_url ?? d.images?.jpg?.image_url) ?? null,
    cover: null,
    year: year ?? null,
    subtitle: null,
    description: description ?? null,
    score: typeof d.score === "number" && d.score > 0 ? d.score : null,
    chaptersCount: (d.chapters ?? 0) > 0 ? d.chapters! : null,
    volumesCount: (d.volumes ?? 0) > 0 ? d.volumes! : null,
    genres: genres?.length ? genres : null,
    themes: themes?.length ? themes : null,
    demographics: demographics?.length ? demographics : null,
    serialization: serialization ?? null,
  };
}

export async function getMangaById(
  id: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  try {
    const fromJikan = await getMangaByIdJikan(id, preference);
    if (fromJikan) return fromJikan;
  } catch {
    // Fall back to AniList on Jikan timeout/network errors.
  }
  return getMangaByIdAnilist(id, preference);
}

export async function searchManga(
  q: string,
  sort?: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  type Row = {
    mal_id: number;
    title?: string;
    title_english?: string | null;
    title_japanese?: string | null;
    published?: { from?: string };
    score?: number;
    images?: { jpg?: { image_url?: string; large_image_url?: string } };
  };
  const [anilistResults, jikanResults, kitsuResults] = await Promise.all([
    searchMangaAnilist(q, SEARCH_RESULTS_PAGE_SIZE, preference).catch(() => [] as SearchResult[]),
    fetchJikanSearchPages<Row>("manga", q, sort).catch(() => [] as Row[]),
    searchMangaKitsu(q, preference).catch(() => [] as SearchResult[]),
  ]);
  const jikanMapped: SearchResult[] = jikanResults.map((item) => {
    const year = item.published?.from ? item.published.from.slice(0, 4) : null;
    return {
      id: String(item.mal_id),
      title: jikanDisplayTitle(item, preference),
      image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
      year: year ?? null,
      subtitle: null,
      score: typeof item.score === "number" && item.score > 0 ? item.score : null,
    };
  });
  const merged = mergeSearchResultLists(anilistResults, jikanMapped, kitsuResults);
  return sortSearchResults(merged, sort).slice(0, SEARCH_RESULTS_PAGE_SIZE);
}

/** Jikan /anime/{id}/recommendations (rate-limit friendly: caller should not burst). */
export async function getAnimeRecommendationsForId(
  animeId: string,
  maxTotal = 16,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const res = await jikanFetch(`${BASE}/anime/${animeId}/recommendations`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{
      entry?: {
        mal_id?: number;
        title?: string;
        title_english?: string | null;
        title_japanese?: string | null;
        year?: number;
        images?: { jpg?: { image_url?: string; large_image_url?: string } };
      };
    }>;
  };
  const out: SearchResult[] = [];
  for (const row of data.data ?? []) {
    const e = row.entry;
    if (e?.mal_id == null) continue;
    out.push({
      id: String(e.mal_id),
      title: jikanDisplayTitle(e, preference),
      image: (e.images?.jpg?.large_image_url ?? e.images?.jpg?.image_url) ?? null,
      year: e.year != null ? String(e.year) : null,
      subtitle: null,
    });
    if (out.length >= maxTotal) break;
  }
  return out;
}

/** Highest MAL score first (better default than popularity when user has no logs). */
export async function getTopMangaByScore(
  max = 12,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const res = await jikanFetch(`${BASE}/manga?order_by=score&sort=desc&limit=${max}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{
      mal_id: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      published?: { from?: string };
      score?: number;
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
    }>;
  };
  return (data.data ?? []).map((item) => {
    const year = item.published?.from ? item.published.from.slice(0, 4) : null;
    return {
      id: String(item.mal_id),
      title: jikanDisplayTitle(item, preference),
      image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
      year: year ?? null,
      subtitle: null,
      score: typeof item.score === "number" && item.score > 0 ? item.score : null,
    };
  });
}

/** @deprecated Use getTopMangaByScore for rating-ordered lists. */
export const getTopMangaPopular = getTopMangaByScore;

/** Highest MAL score first (better default than popularity when user has no logs). */
export async function getTopAnimeByScore(
  max = 12,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const res = await jikanFetch(`${BASE}/anime?order_by=score&sort=desc&limit=${max}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{
      mal_id: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      year?: number;
      score?: number;
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
    }>;
  };
  return (data.data ?? []).map((item) => ({
    id: String(item.mal_id),
    title: jikanDisplayTitle(item, preference),
    image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
    year: item.year != null ? String(item.year) : null,
    subtitle: null,
    score: typeof item.score === "number" && item.score > 0 ? item.score : null,
  }));
}

/** @deprecated Use getTopAnimeByScore for rating-ordered lists. */
export const getTopAnimePopular = getTopAnimeByScore;

/** Most members / most popular anime (popular rail, by MAL membership). */
export async function getPopularAnime(
  max = 12,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const res = await jikanFetch(`${BASE}/anime?order_by=members&sort=desc&limit=${max}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{
      mal_id: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      year?: number;
      score?: number;
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
    }>;
  };
  return (data.data ?? []).map((item) => ({
    id: String(item.mal_id),
    title: jikanDisplayTitle(item, preference),
    image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
    year: item.year != null ? String(item.year) : null,
    subtitle: null,
    score: typeof item.score === "number" && item.score > 0 ? item.score : null,
  }));
}

/** Anime currently airing this season (new releases rail). */
export async function getAiringAnime(
  max = 12,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const res = await jikanFetch(`${BASE}/seasons/now?limit=${max}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{
      mal_id: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      year?: number;
      score?: number;
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
    }>;
  };
  return (data.data ?? []).map((item) => ({
    id: String(item.mal_id),
    title: jikanDisplayTitle(item, preference),
    image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
    year: item.year != null ? String(item.year) : null,
    subtitle: null,
    score: typeof item.score === "number" && item.score > 0 ? item.score : null,
  }));
}

/** Most members / most popular manga (popular rail, by MAL membership). */
export async function getPopularManga(
  max = 12,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  const res = await jikanFetch(`${BASE}/manga?order_by=members&sort=desc&limit=${max}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    data?: Array<{
      mal_id: number;
      title?: string;
      title_english?: string | null;
      title_japanese?: string | null;
      published?: { from?: string };
      score?: number;
      images?: { jpg?: { image_url?: string; large_image_url?: string } };
    }>;
  };
  return (data.data ?? []).map((item) => {
    const year = item.published?.from ? item.published.from.slice(0, 4) : null;
    return {
      id: String(item.mal_id),
      title: jikanDisplayTitle(item, preference),
      image: (item.images?.jpg?.large_image_url ?? item.images?.jpg?.image_url) ?? null,
      year: year ?? null,
      subtitle: null,
      score: typeof item.score === "number" && item.score > 0 ? item.score : null,
    };
  });
}

import {
  decodeHtmlEntities,
  pickAnimeMangaTitle,
  type AnimeMangaTitleLanguage,
  type AnimeMangaTitleParts,
  DEFAULT_ANIME_MANGA_TITLE_LANGUAGE,
  SEARCH_RESULTS_PAGE_SIZE,
  type ItemDetail,
  type SearchResult,
} from "@geeklogs/shared";

const ANILIST_URL = "https://graphql.anilist.co";

type AnilistTitle = AnimeMangaTitleParts;

type AnilistMediaRow = {
  idMal?: number | null;
  title?: AnilistTitle | null;
  coverImage?: { large?: string | null; medium?: string | null } | null;
  startDate?: { year?: number | null } | null;
  averageScore?: number | null;
};

function decodeAnilistTitleParts(title: AnilistTitle): AnimeMangaTitleParts {
  return {
    romaji: title.romaji?.trim() ? decodeHtmlEntities(title.romaji.trim()) : null,
    english: title.english?.trim() ? decodeHtmlEntities(title.english.trim()) : null,
    native: title.native?.trim() ? decodeHtmlEntities(title.native.trim()) : null,
  };
}

function pickAnilistTitle(
  title: AnilistTitle,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): string {
  return decodeHtmlEntities(pickAnimeMangaTitle(decodeAnilistTitleParts(title), preference));
}

/** @deprecated Query-based title pick; use user preference via pickAnilistTitle instead. */
export function pickAnilistDisplayTitle(title: AnilistTitle, query: string): string {
  const parts = decodeAnilistTitleParts(title);
  const preferOriginal = /[\u3040-\u30ff\u4e00-\u9fff]/.test(query);
  return decodeHtmlEntities(
    pickAnimeMangaTitle(parts, preferOriginal ? "original" : "english")
  );
}

function anilistDescription(raw: string | null | undefined): string | null {
  if (!raw?.trim()) return null;
  const stripped = raw.replace(/<[^>]+>/g, "").trim().slice(0, 2000);
  return stripped ? decodeHtmlEntities(stripped) : null;
}

async function anilistGraphql<T>(query: string, variables: Record<string, unknown>): Promise<T | null> {
  const res = await fetch(ANILIST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { data?: T; errors?: unknown[] };
  if (json.errors?.length) return null;
  return json.data ?? null;
}

function anilistRowToSearchResult(
  row: AnilistMediaRow,
  preference: AnimeMangaTitleLanguage
): SearchResult | null {
  if (row.idMal == null || row.idMal <= 0) return null;
  const title = row.title ?? {};
  const label = pickAnilistTitle(title, preference);
  const score =
    typeof row.averageScore === "number" && row.averageScore > 0
      ? row.averageScore / 10
      : null;
  const year = row.startDate?.year != null ? String(row.startDate.year) : null;
  return {
    id: String(row.idMal),
    title: label,
    image: row.coverImage?.large?.trim() || row.coverImage?.medium?.trim() || null,
    year,
    subtitle: null,
    score,
  };
}

async function searchMediaAnilist(
  q: string,
  type: "ANIME" | "MANGA",
  perPage: number,
  preference: AnimeMangaTitleLanguage
): Promise<SearchResult[]> {
  const query = `query ($search: String, $perPage: Int, $type: MediaType) {
    Page(page: 1, perPage: $perPage) {
      media(search: $search, type: $type, sort: SEARCH_MATCH, isAdult: false) {
        idMal
        title { romaji english native }
        coverImage { large medium }
        startDate { year }
        averageScore
      }
    }
  }`;

  const res = await fetch(ANILIST_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      query,
      variables: { search: q.trim(), perPage, type },
    }),
  });
  if (!res.ok) return [];

  const json = (await res.json()) as {
    data?: { Page?: { media?: AnilistMediaRow[] } };
    errors?: unknown[];
  };
  if (json.errors?.length) return [];

  const out: SearchResult[] = [];
  const seen = new Set<string>();
  for (const row of json.data?.Page?.media ?? []) {
    const hit = anilistRowToSearchResult(row, preference);
    if (!hit || seen.has(hit.id)) continue;
    seen.add(hit.id);
    out.push(hit);
    if (out.length >= perPage) break;
  }
  return out;
}

export async function searchAnimeAnilist(
  q: string,
  perPage = SEARCH_RESULTS_PAGE_SIZE,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  return searchMediaAnilist(q, "ANIME", perPage, preference);
}

export async function searchMangaAnilist(
  q: string,
  perPage = SEARCH_RESULTS_PAGE_SIZE,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<SearchResult[]> {
  return searchMediaAnilist(q, "MANGA", perPage, preference);
}

type AnilistDetailMedia = {
  idMal?: number | null;
  title?: AnilistTitle | null;
  coverImage?: { large?: string | null; medium?: string | null } | null;
  bannerImage?: string | null;
  description?: string | null;
  averageScore?: number | null;
  episodes?: number | null;
  chapters?: number | null;
  volumes?: number | null;
  duration?: number | null;
  startDate?: { year?: number | null } | null;
  genres?: string[] | null;
  studios?: { nodes?: Array<{ name?: string | null }> } | null;
  tags?: Array<{ name?: string | null; category?: string | null }> | null;
};

async function getMediaDetailAnilist(
  id: string,
  type: "ANIME" | "MANGA",
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  const idMal = parseInt(id, 10);
  if (!Number.isFinite(idMal) || idMal <= 0) return null;

  const query = `query ($idMal: Int, $type: MediaType) {
    Media(idMal: $idMal, type: $type) {
      idMal
      title { romaji english native }
      coverImage { large medium }
      bannerImage
      description(asHtml: false)
      averageScore
      episodes
      chapters
      volumes
      duration
      startDate { year }
      genres
      studios(isMain: true) { nodes { name } }
      tags { name category }
    }
  }`;

  const data = await anilistGraphql<{ Media?: AnilistDetailMedia | null }>(query, {
    idMal,
    type,
  });
  const d = data?.Media;
  if (!d?.idMal) return null;

  const titleParts = decodeAnilistTitleParts(d.title ?? {});
  const score =
    typeof d.averageScore === "number" && d.averageScore > 0 ? d.averageScore / 10 : null;
  const year = d.startDate?.year != null ? String(d.startDate.year) : null;
  const genres = d.genres
    ?.map((g) => g?.trim())
    .filter(Boolean)
    .map((g) => decodeHtmlEntities(g as string));
  const themes =
    type === "ANIME"
      ? (d.tags ?? [])
          .filter((t) => t.category === "Theme")
          .map((t) => t.name?.trim())
          .filter(Boolean)
          .map((n) => decodeHtmlEntities(n as string))
      : (d.tags ?? [])
          .filter((t) => t.category === "Theme")
          .map((t) => t.name?.trim())
          .filter(Boolean)
          .map((n) => decodeHtmlEntities(n as string));
  const demographics =
    type === "MANGA"
      ? (d.tags ?? [])
          .filter((t) => t.category === "Demographic")
          .map((t) => t.name?.trim())
          .filter(Boolean)
          .map((n) => decodeHtmlEntities(n as string))
      : [];
  const studios =
    type === "ANIME"
      ? (d.studios?.nodes ?? [])
          .map((s) => s.name?.trim())
          .filter(Boolean)
          .map((n) => decodeHtmlEntities(n as string))
      : [];

  const base: ItemDetail = {
    id: String(d.idMal),
    title: pickAnilistTitle(d.title ?? {}, preference),
    titleVariants: titleParts,
    image: d.coverImage?.large?.trim() || d.coverImage?.medium?.trim() || null,
    cover: d.bannerImage?.trim() || null,
    year,
    subtitle: null,
    description: anilistDescription(d.description),
    score,
    genres: genres?.length ? genres : null,
    themes: themes.length ? themes : null,
  };

  if (type === "ANIME") {
    return {
      ...base,
      episodesCount: (d.episodes ?? 0) > 0 ? d.episodes! : null,
      studios: studios.length ? studios : null,
      duration:
        typeof d.duration === "number" && d.duration > 0
          ? `${d.duration} min per ep`
          : null,
    };
  }

  return {
    ...base,
    chaptersCount: (d.chapters ?? 0) > 0 ? d.chapters! : null,
    volumesCount: (d.volumes ?? 0) > 0 ? d.volumes! : null,
    demographics: demographics.length ? demographics : null,
  };
}

export async function getAnimeByIdAnilist(
  id: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  return getMediaDetailAnilist(id, "ANIME", preference);
}

export async function getMangaByIdAnilist(
  id: string,
  preference: AnimeMangaTitleLanguage = DEFAULT_ANIME_MANGA_TITLE_LANGUAGE
): Promise<ItemDetail | null> {
  return getMediaDetailAnilist(id, "MANGA", preference);
}

const ANIME_RELATIONS_BATCH = 50;
const ANIME_RELATIONS_TTL_MS = 24 * 60 * 60 * 1000;
const ANIME_RELATIONS_CACHE_MAX = 5000;
const animeRelationsCache = new Map<string, { sequels: string[]; prequels: string[]; at: number }>();

type AnilistRelationRow = {
  idMal?: number | null;
  relations?: {
    edges?: Array<{ relationType?: string | null; node?: { idMal?: number | null; type?: string | null } | null }> | null;
  } | null;
};

/**
 * Direct sequel/prequel links between anime, keyed by MAL id (the id stored on anime logs).
 * Returns `[prequelId, sequelId]` pairs; ids without links (or unknown to AniList) contribute nothing.
 */
export async function getAnimeSequelEdges(malIds: string[]): Promise<Array<[string, string]>> {
  const now = Date.now();
  const ids = [...new Set(malIds.filter((id) => /^\d+$/.test(id)))];
  const missing = ids.filter((id) => {
    const hit = animeRelationsCache.get(id);
    return !hit || now - hit.at > ANIME_RELATIONS_TTL_MS;
  });

  const query = `query ($ids: [Int], $perPage: Int) {
    Page(page: 1, perPage: $perPage) {
      media(idMal_in: $ids, type: ANIME) {
        idMal
        relations { edges { relationType(version: 2) node { idMal type } } }
      }
    }
  }`;
  for (let i = 0; i < missing.length; i += ANIME_RELATIONS_BATCH) {
    const batch = missing.slice(i, i + ANIME_RELATIONS_BATCH);
    const data = await anilistGraphql<{ Page?: { media?: AnilistRelationRow[] } }>(query, {
      ids: batch.map(Number),
      perPage: ANIME_RELATIONS_BATCH,
    }).catch(() => null);
    if (!data) continue;
    const found = new Set<string>();
    for (const row of data.Page?.media ?? []) {
      if (row.idMal == null) continue;
      const id = String(row.idMal);
      found.add(id);
      const sequels: string[] = [];
      const prequels: string[] = [];
      for (const edge of row.relations?.edges ?? []) {
        const other = edge.node?.idMal;
        if (other == null || edge.node?.type !== "ANIME") continue;
        if (edge.relationType === "SEQUEL") sequels.push(String(other));
        else if (edge.relationType === "PREQUEL") prequels.push(String(other));
      }
      animeRelationsCache.set(id, { sequels, prequels, at: now });
    }
    for (const id of batch) {
      if (!found.has(id)) animeRelationsCache.set(id, { sequels: [], prequels: [], at: now });
    }
  }
  while (animeRelationsCache.size > ANIME_RELATIONS_CACHE_MAX) {
    const oldest = animeRelationsCache.keys().next().value;
    if (oldest === undefined) break;
    animeRelationsCache.delete(oldest);
  }

  const edges = new Map<string, [string, string]>();
  for (const id of ids) {
    const hit = animeRelationsCache.get(id);
    if (!hit) continue;
    for (const sequel of hit.sequels) edges.set(`${id}>${sequel}`, [id, sequel]);
    for (const prequel of hit.prequels) edges.set(`${prequel}>${id}`, [prequel, id]);
  }
  return [...edges.values()];
}

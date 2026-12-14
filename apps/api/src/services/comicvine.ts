import { decodeHtmlEntities, type SearchResult, type ItemDetail, SEARCH_RESULTS_PAGE_SIZE } from "@geeklogs/shared";
import { sortSearchResults } from "../lib/sortSearchResults.js";
import { InvalidApiKeyError } from "../lib/InvalidApiKeyError.js";

const BASE = "https://comicvine.gamespot.com/api";

function getKey(apiKey?: string | null): string | null {
  return apiKey ?? process.env.COMIC_VINE_API_KEY ?? null;
}

function buildUrl(path: string, apiKey: string, params?: Record<string, string>): string {
  const url = new URL(`${BASE}${path}`);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("format", "json");
  if (params) {
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  }
  return url.toString();
}

export async function getVolumeById(
  id: string,
  apiKey: string | null | undefined
): Promise<ItemDetail | null> {
  const key = getKey(apiKey);
  if (!key?.trim()) return null;
  const res = await fetch(buildUrl(`/volume/4050-${id.replace(/^4050-/, "")}/`, key));
  if (res.status === 401 || res.status === 403) throw new InvalidApiKeyError("comicvine");
  if (!res.ok) return null;
  const data = (await res.json()) as {
    status_code?: number;
    results?: {
      id?: number;
      name?: string;
      image?: { medium_url?: string; super_url?: string; original_url?: string };
      start_year?: string;
      description?: string;
      count_of_issues?: number;
      publisher?: { name?: string };
    };
  };
  if (data.status_code !== 1 || !data.results) return null;
  const d = data.results;
  const descriptionStripped =
    typeof d.description === "string" ? d.description.replace(/<[^>]+>/g, "").trim().slice(0, 2000) || null : null;
  const description = descriptionStripped ? decodeHtmlEntities(descriptionStripped) : null;
  const publisherRaw = d.publisher?.name?.trim();
  return {
    id: String(d.id ?? id),
    title: decodeHtmlEntities(d.name ?? "Unknown"),
    image: d.image?.super_url ?? d.image?.original_url ?? d.image?.medium_url ?? null,
    year: d.start_year ?? null,
    subtitle: null,
    description: description ?? null,
    publisher: publisherRaw ? decodeHtmlEntities(publisherRaw) : null,
    issuesCount: (d.count_of_issues ?? 0) > 0 ? d.count_of_issues! : null,
  };
}

export type SearchComicsOut =
  | { results: SearchResult[] }
  | { results: []; requiresApiKey: "comicvine"; link: string; tutorial: string };

export async function searchComics(
  q: string,
  apiKey: string | null | undefined,
  meta: { link: string; tutorial: string },
  sort?: string
): Promise<SearchComicsOut> {
  const key = getKey(apiKey);
  if (!key?.trim()) {
    return { results: [], requiresApiKey: "comicvine", link: meta.link, tutorial: meta.tutorial };
  }
  const url = buildUrl("/search/", key, {
    query: q,
    resources: "volume",
    limit: String(SEARCH_RESULTS_PAGE_SIZE),
  });
  const res = await fetch(url);
  if (res.status === 401 || res.status === 403) throw new InvalidApiKeyError("comicvine");
  if (!res.ok) return { results: [] };
  const data = (await res.json()) as {
    status_code?: number;
    results?: Array<{
      id: number;
      name?: string;
      image?: { small_url?: string; medium_url?: string; super_url?: string; original_url?: string };
      start_year?: string;
    }>;
  };
  if (data.status_code !== 1 || !Array.isArray(data.results)) return { results: [] };
  const list: SearchResult[] = data.results.slice(0, SEARCH_RESULTS_PAGE_SIZE).map((item) => ({
    id: String(item.id),
    title: decodeHtmlEntities(item.name ?? "Unknown"),
    image: item.image?.super_url ?? item.image?.original_url ?? item.image?.medium_url ?? item.image?.small_url ?? null,
    year: item.start_year ?? null,
    subtitle: null,
  }));
  const results = sortSearchResults(list, sort);
  return { results };
}

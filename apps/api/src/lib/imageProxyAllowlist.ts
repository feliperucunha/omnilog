/**
 * Hosts whose artwork the image proxy may fetch. Kept to the CDNs our metadata providers
 * return so the proxy can never be used to reach arbitrary/internal URLs.
 * `pathPrefix` narrows shared hosts (e.g. Google Cloud Storage) to the provider's bucket.
 */
const ALLOWED_IMAGE_SOURCES: ReadonlyArray<{ host: string | RegExp; pathPrefix?: string }> = [
  { host: "image.tmdb.org" },
  { host: "images.igdb.com" },
  { host: "media.rawg.io" },
  { host: "covers.openlibrary.org" },
  /** Open Library covers 302-redirect to Internet Archive storage nodes (e.g. ia800100.us.archive.org). */
  { host: /^(?:[a-z0-9-]+\.)*archive\.org$/ },
  { host: "cdn.myanimelist.net" },
  { host: "s4.anilist.co" },
  { host: "media.kitsu.app" },
  { host: "media.kitsu.io" },
  { host: "cf.geekdo-images.com" },
  { host: "storage.googleapis.com", pathPrefix: "/ludopedia-capas/" },
  { host: "comicvine.gamespot.com", pathPrefix: "/a/uploads/" },
];

/** Parses and validates a proxy target. Returns null when the URL is not an allowed https image source. */
export function parseAllowedImageUrl(raw: unknown): URL | null {
  if (typeof raw !== "string" || raw.length === 0 || raw.length > 2048) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "443") return null;
  const host = url.hostname.toLowerCase();
  const allowed = ALLOWED_IMAGE_SOURCES.some((source) => {
    const hostMatches = typeof source.host === "string" ? host === source.host : source.host.test(host);
    if (!hostMatches) return false;
    return source.pathPrefix == null || url.pathname.startsWith(source.pathPrefix);
  });
  return allowed ? url : null;
}

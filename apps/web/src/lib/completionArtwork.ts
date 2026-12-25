import type { MediaType } from "@geeklogs/shared";
import { getApiBase } from "@/lib/api";
import { coerceImageUrlString } from "@/lib/getHeroImageUrl";

export type ArtworkProvider =
  | "tmdb"
  | "igdb"
  | "rawg"
  | "openlibrary"
  | "myanimelist"
  | "anilist"
  | "kitsu"
  | "bgg"
  | "ludopedia"
  | "comicvine"
  | "other";

export interface CompletionArtwork {
  provider: ArtworkProvider;
  /** Highest-quality variant the provider serves at a sensible size. */
  src: string;
  /** The CDN sends `Access-Control-Allow-Origin`, so the image can be drawn on a canvas without the proxy. */
  corsEnabled: boolean;
  /** Width / height expected before the image loads (sizes the stage without layout jumps). */
  expectedAspect: number;
}

interface ProviderHandler {
  provider: ArtworkProvider;
  matches: (url: URL) => boolean;
  upgrade: (url: string) => string;
  corsEnabled: boolean;
  expectedAspect: (url: string) => number;
}

const POSTER = 2 / 3;

/**
 * One handler per metadata API. Size variants were verified against each CDN:
 * - TMDB: `w780` posters (780×1170); larger poster sizes aren't served.
 * - IGDB: `t_1080p` (cover ≈ 811×1080; screenshots/artworks 1920×1080).
 * - RAWG: originals are up to 2560px / 400KB+; `resize/1280/-` keeps them sharp at a third of the weight.
 * - Open Library: `-L` (≈ 500px tall). Redirects through archive.org/download, which has no CORS.
 * - MyAnimeList: `…l.jpg` large (425×600); `…t.jpg` is a thumbnail.
 * - AniList: `/cover/large/` is the GraphQL `extraLarge` (460×640); `/cover/extraLarge/` 404s.
 * - Kitsu: `large` (550×780) beats `original` (484×706). No CORS.
 * - BGG: URLs are signed — rewriting the size segment returns 400, so they're used as-is. No CORS.
 * - Ludopedia: `<id>_t.jpg` is 150×150; `<id>.jpg` is 500×500. No CORS.
 * - Comic Vine: `scale_large` is the largest scaled variant. No CORS.
 */
const HANDLERS: ProviderHandler[] = [
  {
    provider: "tmdb",
    matches: (u) => u.hostname === "image.tmdb.org",
    upgrade: (s) => s.replace(/\/t\/p\/(?:w\d+|original)\//, "/t/p/w780/"),
    corsEnabled: true,
    expectedAspect: () => POSTER,
  },
  {
    provider: "igdb",
    matches: (u) => u.hostname === "images.igdb.com",
    upgrade: (s) => s.replace(/\/t_[a-z0-9_]+\//i, "/t_1080p/"),
    corsEnabled: true,
    expectedAspect: (s) => (/\/(?:sc|ar)[a-z0-9]+\.(?:jpg|png|webp)/i.test(s) ? 16 / 9 : 3 / 4),
  },
  {
    provider: "rawg",
    matches: (u) => u.hostname === "media.rawg.io",
    upgrade: (s) =>
      s
        .replace(/\/media\/(?:crop\/\d+\/\d+|resize\/\d+\/-)\//, "/media/")
        .replace(/\/media\/(games|screenshots)\//, "/media/resize/1280/-/$1/"),
    corsEnabled: true,
    expectedAspect: () => 16 / 9,
  },
  {
    provider: "openlibrary",
    matches: (u) => u.hostname === "covers.openlibrary.org",
    upgrade: (s) => s.replace(/-[SM]\.jpg$/i, "-L.jpg"),
    corsEnabled: false,
    expectedAspect: () => POSTER,
  },
  {
    provider: "myanimelist",
    matches: (u) => u.hostname === "cdn.myanimelist.net",
    upgrade: (s) =>
      s
        .replace(/\/r\/\d+x\d+\//, "/")
        .replace(/\?.*$/, "")
        .replace(/\/(\d+)[tl]?\.(jpg|jpeg|webp)$/i, "/$1l.$2"),
    corsEnabled: true,
    expectedAspect: () => 0.7,
  },
  {
    provider: "anilist",
    matches: (u) => u.hostname === "s4.anilist.co" || u.hostname.endsWith(".anilist.co"),
    upgrade: (s) => s.replace(/\/cover\/(?:small|medium)\//, "/cover/large/"),
    corsEnabled: true,
    expectedAspect: () => 0.7,
  },
  {
    provider: "kitsu",
    matches: (u) => u.hostname === "media.kitsu.app" || u.hostname === "media.kitsu.io",
    upgrade: (s) => s.replace(/\/(?:tiny|small|medium|original)\.(jpg|jpeg|png|webp)/i, "/large.$1"),
    corsEnabled: false,
    expectedAspect: () => 0.7,
  },
  {
    provider: "bgg",
    matches: (u) => /(?:^|\.)geekdo-images?\.com$/i.test(u.hostname),
    upgrade: (s) => s,
    corsEnabled: false,
    expectedAspect: () => 1,
  },
  {
    provider: "ludopedia",
    matches: (u) => u.hostname === "storage.googleapis.com" && u.pathname.startsWith("/ludopedia-capas/"),
    upgrade: (s) => s.replace(/\/(\d+)_[tm]\.(jpg|jpeg|png|webp)$/i, "/$1.$2"),
    corsEnabled: false,
    expectedAspect: () => 1,
  },
  {
    provider: "comicvine",
    matches: (u) => u.hostname === "comicvine.gamespot.com",
    upgrade: (s) =>
      s.replace(/\/a\/uploads\/(?:scale_(?:small|medium|avatar)|square_\w+|screen_medium|thumb|tiny|ico)\//, "/a/uploads/scale_large/"),
    corsEnabled: false,
    expectedAspect: () => 0.66,
  },
];

function fallbackAspect(mediaType: MediaType | undefined): number {
  if (mediaType === "boardgames") return 1;
  if (mediaType === "games") return 3 / 4;
  return POSTER;
}

/** Picks the provider handler for an artwork URL and returns its best display variant. */
export function resolveCompletionArtwork(
  image: string | null | undefined,
  mediaType?: MediaType
): CompletionArtwork | null {
  const raw = coerceImageUrlString(image);
  if (!raw) return null;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { provider: "other", src: raw, corsEnabled: false, expectedAspect: fallbackAspect(mediaType) };
  }
  if (parsed.protocol === "http:") {
    parsed.protocol = "https:";
  }
  const normalized = parsed.toString();
  const handler = HANDLERS.find((h) => h.matches(parsed));
  if (!handler) {
    const sameOrigin = typeof window !== "undefined" && parsed.origin === window.location.origin;
    return {
      provider: "other",
      src: normalized,
      corsEnabled: sameOrigin || parsed.protocol === "data:" || parsed.protocol === "blob:",
      expectedAspect: fallbackAspect(mediaType),
    };
  }
  return {
    provider: handler.provider,
    src: handler.upgrade(normalized),
    corsEnabled: handler.corsEnabled,
    expectedAspect: handler.expectedAspect(normalized),
  };
}

/** Same-image URL served through our API with CORS headers (allowlisted provider hosts only). */
export function artworkProxyUrl(src: string): string {
  return `${getApiBase()}/images/proxy?url=${encodeURIComponent(src)}`;
}

/** URLs to try, in order, when the artwork must be readable by a canvas. */
export function artworkCanvasCandidates(artwork: CompletionArtwork): string[] {
  if (/^(?:data|blob):/i.test(artwork.src)) return [artwork.src];
  const proxied = artworkProxyUrl(artwork.src);
  return artwork.corsEnabled ? [artwork.src, proxied] : [proxied];
}

/**
 * Upper bound (CSS px) for the artwork's longest rendered side so small sources aren't blown up
 * into a blurry mess. Allows ~2 device pixels of upscale per source pixel, never below `floor`.
 */
export function artworkMaxRenderSize(
  natural: { width: number; height: number } | null,
  devicePixelRatio: number,
  floor = 180
): { maxWidth: number; maxHeight: number } | null {
  if (!natural || natural.width <= 0 || natural.height <= 0) return null;
  const dpr = Math.max(1, Math.min(devicePixelRatio || 1, 2));
  const scale = 2 / dpr;
  const longest = Math.max(natural.width, natural.height);
  const cap = Math.max(floor, longest * scale);
  const ratio = cap / longest;
  return { maxWidth: Math.round(natural.width * ratio), maxHeight: Math.round(natural.height * ratio) };
}

export type ArtworkShape = "portrait" | "square" | "landscape";

export function artworkShape(aspect: number): ArtworkShape {
  if (aspect <= 0.88) return "portrait";
  if (aspect >= 1.12) return "landscape";
  return "square";
}

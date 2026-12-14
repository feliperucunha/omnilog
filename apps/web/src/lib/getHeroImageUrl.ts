/** Normalizes API image fields (e.g. BGG XML `{ "#text": "url" }`) to a string for <img> / CSS url(). */
export function coerceImageUrlString(imageUrl: unknown): string | null {
  if (imageUrl == null) return null;
  if (typeof imageUrl === "string") {
    const s = imageUrl.trim();
    return s || null;
  }
  if (typeof imageUrl === "object" && imageUrl !== null && "#text" in imageUrl) {
    const t = (imageUrl as { "#text"?: unknown })["#text"];
    if (typeof t === "string") {
      const s = t.trim();
      return s || null;
    }
  }
  return null;
}

/** Prefer primary poster; use thumbnail when missing (e.g. BGG full image vs thumb). */
export function getItemDisplayImageUrl(
  image: string | null | undefined,
  thumbnail: string | null | undefined
): string | null {
  return getHeroImageUrl(image) ?? getHeroImageUrl(thumbnail);
}

/**
 * Header background: the catalog's wide cover when it has one, otherwise the search-card image.
 * `dropCover` is set after that cover URL fails to load.
 */
export function getItemHeaderImageUrl(
  cover: string | null | undefined,
  image: string | null | undefined,
  thumbnail: string | null | undefined,
  dropCover = false
): string | null {
  if (!dropCover) {
    const coverUrl = getHeroImageUrl(cover);
    if (coverUrl) return coverUrl;
  }
  return getItemDisplayImageUrl(image, thumbnail);
}

/**
 * Safe `background-image` value for React `style`. Unquoted `url(https://…)` is invalid CSS when
 * the URL contains `)` — e.g. BGG CDN paths like `filters:format(jpeg)/…` — so the rule is dropped.
 */
export function cssBackgroundImageUrl(url: string): string {
  const escaped = url.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  return `url("${escaped}")`;
}

/**
 * Returns a higher-resolution image URL for hero/header use when the source
 * is a known CDN that supports size parameters. Improves quality for item detail hero.
 */
export function getHeroImageUrl(imageUrl: string | null | undefined): string | null {
  const url = coerceImageUrlString(imageUrl);
  if (!url) return null;

  // TMDB poster sizes. Leave w780, w1280, and original alone so wide covers are not shrunk.
  if (url.includes("image.tmdb.org/t/p/")) {
    return url.replace(/\/t\/p\/w(?:92|154|185|200|342|500)\//, "/t/p/w780/");
  }

  // IGDB covers: prefer 2x retina cover for sharp mobile/modal display.
  if (url.includes("images.igdb.com/igdb/image/upload/")) {
    return url.replace(
      /\/t_(?:thumb|cover_small|cover_big|screenshot_med|screenshot_big|720p|1080p)\//,
      "/t_cover_big_2x/"
    );
  }

  // Open Library: -S (small), -M (medium), -L (large). Use L for hero.
  if (url.includes("covers.openlibrary.org")) {
    if (url.endsWith("-S.jpg")) return url.replace(/-S\.jpg$/i, "-L.jpg");
    if (url.endsWith("-M.jpg")) return url.replace(/-M\.jpg$/i, "-L.jpg");
  }

  return url;
}

/** Highest-quality variant for focused surfaces like the completion modal/share card. */
export function getModalHeroImageUrl(imageUrl: string | null | undefined): string | null {
  const url = coerceImageUrlString(imageUrl);
  if (!url) return null;

  if (url.includes("image.tmdb.org/t/p/")) {
    return url.replace(/\/t\/p\/w(?:92|154|185|200|342|500|780)\//, "/t/p/w1280/");
  }

  if (url.includes("images.igdb.com/igdb/image/upload/")) {
    return url.replace(
      /\/t_(?:thumb|cover_small|cover_big|cover_big_2x|screenshot_med|screenshot_big|720p)\//,
      "/t_1080p/"
    );
  }

  if (url.includes("covers.openlibrary.org")) {
    if (url.endsWith("-S.jpg")) return url.replace(/-S\.jpg$/i, "-L.jpg");
    if (url.endsWith("-M.jpg")) return url.replace(/-M\.jpg$/i, "-L.jpg");
  }

  // Comic Vine: prefer original/screen over icon/small/medium when URL shape matches.
  if (url.includes("comicvine.gamespot.com/a/uploads/")) {
    return url
      .replace(/\/scale_small\//, "/scale_large/")
      .replace(/\/scale_medium\//, "/scale_large/")
      .replace(/\/scale_avatar\//, "/scale_large/");
  }

  // AniList: medium -> large cover art.
  if (url.includes("anilist.co/")) {
    return url.replace("/cover/medium/", "/cover/large/").replace("/cover/small/", "/cover/large/");
  }

  // Kitsu: use largest poster variant.
  if (url.includes("media.kitsu.app/") || url.includes("kitsu.io/")) {
    return url
      .replace("/tiny.", "/large.")
      .replace("/small.", "/large.")
      .replace("/medium.", "/large.");
  }

  return url;
}

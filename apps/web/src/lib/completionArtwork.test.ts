import { describe, expect, it } from "vitest";
import {
  artworkCanvasCandidates,
  artworkMaxRenderSize,
  artworkShape,
  resolveCompletionArtwork,
} from "./completionArtwork";

describe("resolveCompletionArtwork", () => {
  it.each([
    ["tmdb", "https://image.tmdb.org/t/p/w200/abc.jpg", "https://image.tmdb.org/t/p/w780/abc.jpg", true],
    ["tmdb", "https://image.tmdb.org/t/p/original/abc.jpg", "https://image.tmdb.org/t/p/w780/abc.jpg", true],
    [
      "igdb",
      "https://images.igdb.com/igdb/image/upload/t_cover_big/co1wyy.jpg",
      "https://images.igdb.com/igdb/image/upload/t_1080p/co1wyy.jpg",
      true,
    ],
    [
      "rawg",
      "https://media.rawg.io/media/games/456/456dea.jpg",
      "https://media.rawg.io/media/resize/1280/-/games/456/456dea.jpg",
      true,
    ],
    [
      "rawg",
      "https://media.rawg.io/media/crop/600/400/games/456/456dea.jpg",
      "https://media.rawg.io/media/resize/1280/-/games/456/456dea.jpg",
      true,
    ],
    ["openlibrary", "https://covers.openlibrary.org/b/id/240727-M.jpg", "https://covers.openlibrary.org/b/id/240727-L.jpg", false],
    [
      "myanimelist",
      "https://cdn.myanimelist.net/images/anime/1015/138006.jpg",
      "https://cdn.myanimelist.net/images/anime/1015/138006l.jpg",
      true,
    ],
    [
      "myanimelist",
      "https://cdn.myanimelist.net/r/50x70/images/manga/3/249658t.webp?s=abc",
      "https://cdn.myanimelist.net/images/manga/3/249658l.webp",
      true,
    ],
    [
      "anilist",
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/bx1-x.png",
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1-x.png",
      true,
    ],
    ["kitsu", "https://media.kitsu.app/anime/poster_images/1/small.jpg", "https://media.kitsu.app/anime/poster_images/1/large.jpg", false],
    ["kitsu", "https://media.kitsu.app/anime/poster_images/1/original.jpg", "https://media.kitsu.app/anime/poster_images/1/large.jpg", false],
    [
      "bgg",
      "https://cf.geekdo-images.com/sig__thumb/img/abc=/fit-in/200x150/filters:strip_icc()/pic1.jpg",
      "https://cf.geekdo-images.com/sig__thumb/img/abc=/fit-in/200x150/filters:strip_icc()/pic1.jpg",
      false,
    ],
    ["ludopedia", "https://storage.googleapis.com/ludopedia-capas/27_t.jpg", "https://storage.googleapis.com/ludopedia-capas/27.jpg", false],
    [
      "comicvine",
      "https://comicvine.gamespot.com/a/uploads/scale_small/1/2-x.jpg",
      "https://comicvine.gamespot.com/a/uploads/scale_large/1/2-x.jpg",
      false,
    ],
  ] as const)("%s: %s", (provider, input, src, corsEnabled) => {
    const art = resolveCompletionArtwork(input);
    expect(art?.provider).toBe(provider);
    expect(art?.src).toBe(src);
    expect(art?.corsEnabled).toBe(corsEnabled);
  });

  it("upgrades http to https", () => {
    expect(resolveCompletionArtwork("http://image.tmdb.org/t/p/w200/a.jpg")?.src).toBe(
      "https://image.tmdb.org/t/p/w780/a.jpg"
    );
  });

  it("returns null for empty input", () => {
    expect(resolveCompletionArtwork(null)).toBeNull();
    expect(resolveCompletionArtwork("   ")).toBeNull();
  });

  it("uses media-type aspect for unknown hosts", () => {
    expect(resolveCompletionArtwork("https://example.com/a.jpg", "boardgames")?.expectedAspect).toBe(1);
    expect(resolveCompletionArtwork("https://example.com/a.jpg", "games")?.expectedAspect).toBe(0.75);
    expect(resolveCompletionArtwork("https://example.com/a.jpg", "movies")?.expectedAspect).toBeCloseTo(2 / 3);
  });

  it("expects landscape for IGDB screenshots and RAWG backgrounds", () => {
    expect(resolveCompletionArtwork("https://images.igdb.com/igdb/image/upload/t_720p/scabc.jpg")?.expectedAspect).toBeCloseTo(16 / 9);
    expect(resolveCompletionArtwork("https://media.rawg.io/media/games/1/x.jpg")?.expectedAspect).toBeCloseTo(16 / 9);
  });
});

describe("artworkCanvasCandidates", () => {
  it("tries direct first for CORS-enabled hosts, then the proxy", () => {
    const art = resolveCompletionArtwork("https://image.tmdb.org/t/p/w200/a.jpg")!;
    const [direct, proxied] = artworkCanvasCandidates(art);
    expect(direct).toBe(art.src);
    expect(proxied).toContain("/images/proxy?url=" + encodeURIComponent(art.src));
  });

  it("goes straight to the proxy for hosts without CORS", () => {
    const art = resolveCompletionArtwork("https://media.kitsu.app/anime/poster_images/1/large.jpg")!;
    const candidates = artworkCanvasCandidates(art);
    expect(candidates).toHaveLength(1);
    expect(candidates[0]).toContain("/images/proxy?url=");
  });
});

describe("artworkMaxRenderSize", () => {
  it("allows ~2 device px per source px", () => {
    expect(artworkMaxRenderSize({ width: 400, height: 600 }, 2)).toEqual({ maxWidth: 400, maxHeight: 600 });
    expect(artworkMaxRenderSize({ width: 400, height: 600 }, 1)).toEqual({ maxWidth: 800, maxHeight: 1200 });
  });

  it("never caps below the floor so tiny thumbnails stay visible", () => {
    expect(artworkMaxRenderSize({ width: 50, height: 50 }, 3)).toEqual({ maxWidth: 180, maxHeight: 180 });
  });

  it("returns null without dimensions", () => {
    expect(artworkMaxRenderSize(null, 2)).toBeNull();
  });
});

describe("artworkShape", () => {
  it("classifies by aspect", () => {
    expect(artworkShape(2 / 3)).toBe("portrait");
    expect(artworkShape(1)).toBe("square");
    expect(artworkShape(16 / 9)).toBe("landscape");
  });
});

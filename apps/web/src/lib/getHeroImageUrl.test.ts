import { describe, expect, it } from "vitest";
import { getHeroImageUrl, getItemHeaderImageUrl, getModalHeroImageUrl } from "./getHeroImageUrl";

describe("getItemHeaderImageUrl", () => {
  it("keeps a wide TMDB cover and falls back to the card", () => {
    const cover = "https://image.tmdb.org/t/p/w1280/backdrop.jpg";
    const card = "https://image.tmdb.org/t/p/w200/poster.jpg";
    expect(getHeroImageUrl(cover)).toBe(cover);
    expect(getHeroImageUrl(card)).toBe("https://image.tmdb.org/t/p/w780/poster.jpg");
    expect(getItemHeaderImageUrl(cover, card, null)).toBe(cover);
    expect(getItemHeaderImageUrl(null, card, null)).toBe("https://image.tmdb.org/t/p/w780/poster.jpg");
    expect(getItemHeaderImageUrl(cover, card, null, true)).toBe("https://image.tmdb.org/t/p/w780/poster.jpg");
    expect(getItemHeaderImageUrl(null, null, "https://example.com/thumb.jpg")).toBe("https://example.com/thumb.jpg");
  });

  it("upgrades IGDB and Open Library thumbnails to high-res variants", () => {
    expect(getHeroImageUrl("https://images.igdb.com/igdb/image/upload/t_cover_big/abc.jpg")).toBe(
      "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/abc.jpg"
    );
    expect(getHeroImageUrl("https://images.igdb.com/igdb/image/upload/t_thumb/abc.jpg")).toBe(
      "https://images.igdb.com/igdb/image/upload/t_cover_big_2x/abc.jpg"
    );
    expect(getHeroImageUrl("https://covers.openlibrary.org/b/id/123-S.jpg")).toBe(
      "https://covers.openlibrary.org/b/id/123-L.jpg"
    );
  });

  it("selects best modal-quality variants per provider", () => {
    expect(getModalHeroImageUrl("https://image.tmdb.org/t/p/w780/poster.jpg")).toBe(
      "https://image.tmdb.org/t/p/w1280/poster.jpg"
    );
    expect(getModalHeroImageUrl("https://images.igdb.com/igdb/image/upload/t_cover_big_2x/abc.jpg")).toBe(
      "https://images.igdb.com/igdb/image/upload/t_1080p/abc.jpg"
    );
    expect(getModalHeroImageUrl("https://comicvine.gamespot.com/a/uploads/scale_medium/1/2.jpg")).toBe(
      "https://comicvine.gamespot.com/a/uploads/scale_large/1/2.jpg"
    );
    expect(getModalHeroImageUrl("https://s4.anilist.co/file/anilistcdn/media/anime/cover/medium/1.jpg")).toBe(
      "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/1.jpg"
    );
    expect(getModalHeroImageUrl("https://media.kitsu.app/anime/poster_images/1/small.jpg")).toBe(
      "https://media.kitsu.app/anime/poster_images/1/large.jpg"
    );
  });
});

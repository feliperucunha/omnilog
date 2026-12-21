import { describe, expect, it } from "vitest";
import { parseAllowedImageUrl } from "./imageProxyAllowlist.js";

describe("parseAllowedImageUrl", () => {
  it.each([
    "https://image.tmdb.org/t/p/w780/abc.jpg",
    "https://images.igdb.com/igdb/image/upload/t_1080p/co1wyy.jpg",
    "https://media.rawg.io/media/resize/1280/-/games/456/x.jpg",
    "https://covers.openlibrary.org/b/id/240727-L.jpg",
    "https://ia800100.us.archive.org/view_archive.php?archive=/x.zip&file=1-L.jpg",
    "https://cdn.myanimelist.net/images/anime/1015/138006l.jpg",
    "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx1.png",
    "https://media.kitsu.app/anime/poster_images/1/large.jpg",
    "https://cf.geekdo-images.com/abc__original/img/x=/0x0/filters:format(jpeg)/pic1.jpg",
    "https://storage.googleapis.com/ludopedia-capas/27.jpg",
    "https://comicvine.gamespot.com/a/uploads/scale_large/1/2.jpg",
  ])("allows %s", (url) => {
    expect(parseAllowedImageUrl(url)?.toString()).toBe(new URL(url).toString());
  });

  it.each([
    ["http (not https)", "http://image.tmdb.org/t/p/w780/abc.jpg"],
    ["unknown host", "https://evil.example.com/a.jpg"],
    ["lookalike suffix", "https://image.tmdb.org.evil.com/a.jpg"],
    ["archive lookalike", "https://notarchive.org/a.jpg"],
    ["other GCS bucket", "https://storage.googleapis.com/private-bucket/a.jpg"],
    ["comic vine non-upload path", "https://comicvine.gamespot.com/api/issues/"],
    ["credentials", "https://user:pw@image.tmdb.org/a.jpg"],
    ["custom port", "https://image.tmdb.org:8443/a.jpg"],
    ["internal address", "https://169.254.169.254/latest/meta-data"],
    ["not a url", "not a url"],
  ])("rejects %s", (_label, url) => {
    expect(parseAllowedImageUrl(url)).toBeNull();
  });

  it("rejects non-string input", () => {
    expect(parseAllowedImageUrl(undefined)).toBeNull();
    expect(parseAllowedImageUrl(["https://image.tmdb.org/a.jpg"])).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { digestCopy } from "./digestI18n.js";
import {
  countActiveDays,
  emailSafeImageUrl,
  summarizeCompletedLogs,
  type DigestCompletedLog,
  type UserDigestStats,
} from "./monthlyDigestSummary.js";
import { buildDigestHtml, buildDigestText, deltaLabel, digestSubject, itemUrl } from "./monthlyDigestTemplate.js";

const log = (over: Partial<DigestCompletedLog>): DigestCompletedLog => ({
  title: "Title",
  mediaType: "movies",
  externalId: "1",
  image: null,
  grade: null,
  genres: null,
  completedAt: new Date(Date.UTC(2026, 10, 10)),
  ...over,
});

const baseStats = (over: Partial<UserDigestStats> = {}): UserDigestStats => ({
  logsAdded: 0,
  completedCount: 0,
  reviewsCount: 0,
  totalHours: 0,
  logsWithPositiveHours: 0,
  spendByCurrency: {},
  boardGameSessionsLogged: 0,
  boardGamesCompleted: 0,
  boardGamesAdded: 0,
  activeDays: 0,
  previous: { completedCount: 0, totalHours: 0 },
  yearToDateCompleted: 0,
  completed: { byMedia: [], highlights: [], topGenre: null, averageStars: null },
  inProgress: { count: 0, items: [] },
  ...over,
});

describe("summarizeCompletedLogs", () => {
  it("counts per category, most first", () => {
    const s = summarizeCompletedLogs([
      log({ mediaType: "tv" }),
      log({ mediaType: "movies" }),
      log({ mediaType: "movies" }),
      log({ mediaType: "unknown" }),
    ]);
    expect(s.byMedia).toEqual([
      { mediaType: "movies", count: 2 },
      { mediaType: "tv", count: 1 },
    ]);
  });

  it("ranks highlights by rating, then most recent, unrated last", () => {
    const s = summarizeCompletedLogs([
      log({ title: "Unrated", externalId: "u" }),
      log({ title: "Good old", grade: 8, completedAt: new Date(Date.UTC(2026, 10, 1)) }),
      log({ title: "Good new", grade: 8, completedAt: new Date(Date.UTC(2026, 10, 20)) }),
      log({ title: "Best", grade: 10 }),
    ]);
    expect(s.highlights.map((h) => h.title)).toEqual(["Best", "Good new", "Good old"]);
    expect(s.highlights[0].stars).toBe(5);
    expect(s.averageStars).toBe(4.3);
  });

  it("picks a top genre only when it repeats", () => {
    const g = (arr: string[]) => JSON.stringify(arr);
    expect(summarizeCompletedLogs([log({ genres: g(["Drama"]) })]).topGenre).toBeNull();
    const s = summarizeCompletedLogs([
      log({ genres: g(["Drama", "Sci-Fi"]) }),
      log({ genres: g(["sci-fi"]) }),
      log({ genres: g(["Drama", "Drama"]) }),
      log({ genres: g(["Sci-Fi"]) }),
    ]);
    expect(s.topGenre).toEqual({ name: "Sci-Fi", count: 3 });
  });
});

describe("helpers", () => {
  it("countActiveDays dedupes UTC days", () => {
    expect(
      countActiveDays([
        new Date("2026-11-03T01:00:00Z"),
        new Date("2026-11-03T23:00:00Z"),
        new Date("2026-11-04T00:00:00Z"),
        null,
      ])
    ).toBe(2);
  });

  it("emailSafeImageUrl only keeps absolute https URLs", () => {
    expect(emailSafeImageUrl("https://image.tmdb.org/a.jpg")).toBe("https://image.tmdb.org/a.jpg");
    expect(emailSafeImageUrl("/api/image-proxy?u=x")).toBeNull();
    expect(emailSafeImageUrl("http://x/a.jpg")).toBeNull();
  });

  it("deltaLabel compares with last month", () => {
    const copy = digestCopy("en");
    expect(deltaLabel(0, 0, copy, "en")).toBeNull();
    expect(deltaLabel(5, 2, copy, "en")).toBe("▲ 3 vs last month");
    expect(deltaLabel(1.5, 4, copy, "en")).toBe("▼ 2.5 vs last month");
    expect(deltaLabel(3, 3, copy, "en")).toBe("Same as last month");
  });

  it("itemUrl encodes segments", () => {
    expect(itemUrl("https://app", { mediaType: "books", externalId: "OL1/W" })).toBe("https://app/item/books/OL1%2FW");
  });
});

describe("digest template", () => {
  const params = { displayName: "Ana", monthLabel: "November 2026", periodYear: 2026, appOrigin: "https://app", locale: "en" as const };

  it("uses a finished-count subject when something was finished", () => {
    expect(digestSubject({ ...params, stats: baseStats({ completedCount: 3 }) })).toBe("You finished 3 things in November 2026");
    expect(digestSubject({ ...params, stats: baseStats() })).toBe("Your Geeklogs recap — November 2026");
  });

  it("shows a quiet-month message instead of zero stats", () => {
    const html = buildDigestHtml({ ...params, stats: baseStats(), logoImgTag: "", emailTheme: "dark" });
    expect(html).toContain("A quiet month");
    expect(html).not.toContain("Active days");
    expect(html).not.toContain("Board games");
  });

  it("escapes titles and hides empty sections", () => {
    const stats = baseStats({
      logsAdded: 2,
      completedCount: 1,
      completed: {
        byMedia: [{ mediaType: "movies", count: 1 }],
        highlights: [{ title: "<Tom & Jerry>", mediaType: "movies", externalId: "9", image: null, stars: 4.5 }],
        topGenre: null,
        averageStars: 4.5,
      },
    });
    const html = buildDigestHtml({ ...params, stats, logoImgTag: "", emailTheme: "light" });
    expect(html).toContain("&lt;Tom &amp; Jerry&gt;");
    expect(html).toContain("1 movie");
    expect(html).not.toContain("Board games");
    expect(html).not.toContain("Spent this month");
    const text = buildDigestText({ ...params, stats });
    expect(text).toContain("- <Tom & Jerry> — ★ 4.5");
  });
});

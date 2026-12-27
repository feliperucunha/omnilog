import { describe, expect, it } from "vitest";
import type { Log } from "@geeklogs/shared";
import { groupAnimeSeasons, parseAnimeTitle } from "./animeSeasonGroups";

let seq = 0;
const log = (title: string, externalId = String(++seq)): Log =>
  ({
    id: `log-${externalId}`,
    userId: "u1",
    mediaType: "anime",
    externalId,
    title,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 0, 1)).toISOString(),
  }) as Log;

const shape = (groups: ReturnType<typeof groupAnimeSeasons>) =>
  groups.map((g) => (g.kind === "single" ? g.log.title : { title: g.title, seasons: g.seasons.map((s) => `${s.label}:${s.log.title}`) }));

describe("parseAnimeTitle", () => {
  it.each([
    ["Overlord II", "overlord", { season: 2, part: null }],
    ["Overlord IV", "overlord", { season: 4, part: null }],
    ["Spy x Family Part 2", "spy x family", { season: null, part: 2 }],
    ["Shingeki no Kyojin Season 3 Part 2", "shingeki no kyojin", { season: 3, part: 2 }],
    ["Re:Zero kara Hajimeru Isekai Seikatsu 2nd Season", "re zero kara hajimeru isekai seikatsu", { season: 2, part: null }],
    ["Shingeki no Kyojin: The Final Season", "shingeki no kyojin", { season: 1000, part: null }],
    ["Mushoku Tensei II: Isekai Ittara Honki Dasu", "mushoku tensei isekai ittara honki dasu", { season: 2, part: null }],
    ["Haikyuu!! 2", "haikyuu", { season: 2, part: null }],
    ["Sword Art Online S2", "sword art online", { season: 2, part: null }],
  ])("%s", (title, key, marker) => {
    const parsed = parseAnimeTitle(title);
    expect(parsed.key).toBe(key);
    expect(parsed.marker).toEqual(marker);
  });

  it("leaves titles without markers alone", () => {
    expect(parseAnimeTitle("Mob Psycho 100")).toMatchObject({ key: "mob psycho 100", marker: null });
    expect(parseAnimeTitle("86")).toMatchObject({ key: "86", marker: null });
    expect(parseAnimeTitle("Steins;Gate")).toMatchObject({ key: "steins gate", marker: null });
    expect(parseAnimeTitle("Fruits Basket (2019)")).toMatchObject({ key: "fruits basket", marker: null });
    expect(parseAnimeTitle("Mobile Suit Gundam X").marker).toBeNull();
  });
});

describe("groupAnimeSeasons", () => {
  it("groups by name and orders seasons, keeping the first member's position", () => {
    const groups = groupAnimeSeasons([
      log("Frieren"),
      log("Overlord III"),
      log("Spy x Family Part 2"),
      log("Overlord"),
      log("Spy x Family"),
      log("Overlord II"),
    ]);
    expect(shape(groups)).toEqual([
      "Frieren",
      { title: "Overlord", seasons: ["1:Overlord", "2:Overlord II", "3:Overlord III"] },
      { title: "Spy x Family", seasons: ["1:Spy x Family", "1·2:Spy x Family Part 2"] },
    ]);
  });

  it("links differently named seasons through API edges and orders by them", () => {
    const groups = groupAnimeSeasons(
      [
        log("Kaguya-sama wa Kokurasetai: Ultra Romantic", "43608"),
        log("Kaguya-sama wa Kokurasetai: Tensai-tachi no Renai Zunousen", "37999"),
        log("Kaguya-sama wa Kokurasetai? Tensai-tachi no Renai Zunousen", "40591"),
        log("Bocchi the Rock!", "47917"),
      ],
      [
        ["37999", "40591"],
        ["40591", "43608"],
        ["47917", "99999"],
      ]
    );
    expect(groups).toHaveLength(2);
    const series = groups[0];
    expect(series.kind).toBe("series");
    if (series.kind !== "series") return;
    expect(series.title).toBe("Kaguya-sama wa Kokurasetai: Tensai-tachi no Renai Zunousen");
    expect(series.seasons.map((s) => s.log.externalId)).toEqual(["37999", "40591", "43608"]);
    expect(series.seasons.map((s) => s.label)).toEqual(["1", "2", "3"]);
    expect(groups[1]).toMatchObject({ kind: "single" });
  });

  it("does not group unrelated titles", () => {
    expect(groupAnimeSeasons([log("Monster"), log("Mob Psycho 100"), log("Mob Psycho 100 II")]).map((g) => g.kind)).toEqual([
      "single",
      "series",
    ]);
  });
});

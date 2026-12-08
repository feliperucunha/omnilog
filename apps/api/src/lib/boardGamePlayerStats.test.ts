import { describe, expect, it, vi } from "vitest";

vi.mock("./prisma.js", () => ({ prisma: {} }));

import { aggregateBoardGamePlayerStats, boardGameHIndex } from "./boardGamePlayerStats.js";

const me = "user-1";

describe("boardGameHIndex", () => {
  it("is 0 with no plays", () => {
    expect(boardGameHIndex([])).toBe(0);
  });
  it("counts games played at least h times", () => {
    expect(boardGameHIndex([10, 4, 3, 3, 1])).toBe(3);
    expect(boardGameHIndex([1, 1, 1])).toBe(1);
  });
});

describe("aggregateBoardGamePlayerStats", () => {
  it("totals plays, wins, hours and head-to-head", () => {
    const stats = aggregateBoardGamePlayerStats(
      [
        {
          externalId: "catan",
          durationHours: 1.5,
          players: [
            { name: "felipe", appUserId: me, score: 10, winner: true },
            { name: "Ana", score: 8, winner: false },
          ],
        },
        {
          externalId: "catan",
          durationHours: 1,
          players: [
            { name: "felipe", appUserId: me, score: 7, winner: false },
            { name: "ana", score: 9, winner: true },
            { name: "Bia", appUserId: "user-2", score: 3, winner: false },
          ],
        },
        {
          externalId: "azul",
          durationHours: 0.5,
          players: [
            { name: "Felipe", score: 50, winner: true },
            { name: "Bia", score: 40, winner: false },
          ],
        },
      ],
      me,
      "felipe",
    );
    expect(stats.plays).toBe(3);
    expect(stats.wins).toBe(2);
    expect(stats.hours).toBe(3);
    expect(stats.uniqueGames).toBe(2);
    expect(stats.hIndex).toBe(1);
    const ana = stats.opponents.find((o) => o.name.toLowerCase() === "ana");
    expect(ana).toMatchObject({ plays: 2, youWon: 1, theyWon: 1 });
    expect(stats.opponents.find((o) => o.appUserId === "user-2")).toMatchObject({ plays: 1, youWon: 0, theyWon: 0 });
    expect(stats.opponents.find((o) => o.name === "Felipe")).toBeUndefined();
  });

  it("returns a null win rate with no plays", () => {
    expect(aggregateBoardGamePlayerStats([], me, null).winRate).toBeNull();
  });
});

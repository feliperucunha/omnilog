import { describe, expect, it } from "vitest";
import type { BoardGameMatch } from "@geeklogs/shared";
import {
  autoWinnerIndexes,
  computeGamePlayStats,
  formatElapsed,
  isSelfPlayer,
  parseScore,
  roundsTotal,
  snapElapsedToSessionDuration,
} from "./boardGamePlay";

const HOUR = 3_600_000;

function match(partial: Partial<BoardGameMatch> & Pick<BoardGameMatch, "players">): BoardGameMatch {
  return {
    id: Math.random().toString(36).slice(2),
    logId: "log",
    playedAt: "2026-12-01T12:00:00.000Z",
    durationHours: 1,
    notes: null,
    createdAt: "2026-12-01T12:00:00.000Z",
    ...partial,
  };
}

describe("snapElapsedToSessionDuration", () => {
  it("clamps short plays to 30 minutes", () => {
    expect(snapElapsedToSessionDuration(5 * 60_000)).toBe(0.5);
  });
  it("rounds to the nearest half hour", () => {
    expect(snapElapsedToSessionDuration(1.7 * HOUR)).toBe(1.5);
    expect(snapElapsedToSessionDuration(1.8 * HOUR)).toBe(2);
  });
  it("caps long plays at 6 hours", () => {
    expect(snapElapsedToSessionDuration(9 * HOUR)).toBe(6);
  });
});

describe("formatElapsed", () => {
  it("shows minutes and seconds under an hour", () => {
    expect(formatElapsed(65_000)).toBe("01:05");
  });
  it("adds hours when needed", () => {
    expect(formatElapsed(HOUR + 2_000)).toBe("1:00:02");
  });
});

describe("parseScore", () => {
  it("reads plain and decimal-comma numbers", () => {
    expect(parseScore("42")).toBe(42);
    expect(parseScore("4,5")).toBe(4.5);
    expect(parseScore("-3")).toBe(-3);
  });
  it("adds up quick sums", () => {
    expect(parseScore("12+7+3")).toBe(22);
    expect(parseScore("10 - 2 + 0,5")).toBe(8.5);
  });
  it("rejects anything else", () => {
    expect(parseScore("abc")).toBeNull();
    expect(parseScore("12++3")).toBeNull();
    expect(parseScore("")).toBeNull();
  });
});

describe("roundsTotal", () => {
  it("is null with no values", () => {
    expect(roundsTotal(["", " "])).toBeNull();
  });
  it("sums numeric cells, accepting decimal commas", () => {
    expect(roundsTotal(["3", "", "4,5", "-1"])).toBe(6.5);
  });
});

describe("autoWinnerIndexes", () => {
  it("picks the highest score", () => {
    expect(autoWinnerIndexes([10, 30, null, 20], false)).toEqual([1]);
  });
  it("picks the lowest score when lowest wins", () => {
    expect(autoWinnerIndexes([10, 30, null, 20], true)).toEqual([0]);
  });
  it("shares ties", () => {
    expect(autoWinnerIndexes([30, 30, 5], false)).toEqual([0, 1]);
  });
  it("returns nothing without scores", () => {
    expect(autoWinnerIndexes([null, null], false)).toEqual([]);
  });
});

describe("isSelfPlayer", () => {
  it("matches by linked id", () => {
    expect(isSelfPlayer({ name: "x", appUserId: "me" }, "me", "felipe")).toBe(true);
  });
  it("falls back to username on name-only rows", () => {
    expect(isSelfPlayer({ name: "Felipe" }, "me", "felipe")).toBe(true);
  });
  it("does not match another linked user with the same name", () => {
    expect(isSelfPlayer({ name: "felipe", appUserId: "other" }, "me", "felipe")).toBe(false);
  });
});

describe("computeGamePlayStats", () => {
  it("aggregates wins, scores, time and standings", () => {
    const stats = computeGamePlayStats(
      [
        match({
          playedAt: "2026-12-02T12:00:00.000Z",
          durationHours: 1.5,
          players: [
            { name: "felipe", appUserId: "me", score: 40, winner: true },
            { name: "Ana", score: 30, winner: false },
          ],
        }),
        match({
          durationHours: 1,
          players: [
            { name: "felipe", appUserId: "me", score: 20, winner: false },
            { name: "ana", score: 35, winner: true },
          ],
        }),
      ],
      "me",
      "felipe",
    );
    expect(stats.plays).toBe(2);
    expect(stats.selfWins).toBe(1);
    expect(stats.selfBestScore).toBe(40);
    expect(stats.selfAverageScore).toBe(30);
    expect(stats.totalHours).toBe(2.5);
    expect(stats.lastPlayedAt).toBe("2026-12-02T12:00:00.000Z");
    expect(stats.standings).toHaveLength(2);
    expect(stats.standings.find((s) => !s.isSelf)).toMatchObject({ plays: 2, wins: 1 });
  });
});

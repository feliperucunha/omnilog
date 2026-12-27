import { describe, expect, it } from "vitest";
import {
  CHIP_GAP,
  fitPlayerRows,
  layoutChipRows,
  playerRowsHeight,
  resolveShareBandHeight,
  shareArtworkBandHeight,
  wrapText,
} from "./logCompleteShareImage";

describe("fitPlayerRows", () => {
  it("shows every player when they fit", () => {
    expect(fitPlayerRows(4, playerRowsHeight(4))).toEqual({ shown: 4, overflow: 0 });
  });

  it("turns the last fitting row into an overflow row", () => {
    expect(fitPlayerRows(9, playerRowsHeight(5))).toEqual({ shown: 4, overflow: 5 });
  });

  it("collapses to a single overflow row when only one row fits", () => {
    expect(fitPlayerRows(3, playerRowsHeight(1))).toEqual({ shown: 0, overflow: 3 });
  });

  it("handles no players", () => {
    expect(fitPlayerRows(0, 1000)).toEqual({ shown: 0, overflow: 0 });
  });
});

/** 10px per character. */
const measure = (s: string) => s.length * 10;

describe("wrapText", () => {
  it("wraps on word boundaries", () => {
    expect(wrapText("the quick brown fox", 100, measure, 5)).toEqual(["the quick", "brown fox"]);
  });

  it("keeps explicit newlines and collapses blank-line runs", () => {
    expect(wrapText("one\n\n\n\ntwo", 100, measure, 5)).toEqual(["one", "", "two"]);
  });

  it("breaks words longer than the line", () => {
    expect(wrapText("abcdefghijklmnop", 50, measure, 5)).toEqual(["abcde", "fghij", "klmno", "p"]);
  });

  it("ellipsizes the last visible line", () => {
    const lines = wrapText("aaaa bbbb cccc dddd eeee", 90, measure, 2);
    expect(lines).toHaveLength(2);
    expect(lines[1].endsWith("…")).toBe(true);
    expect(measure(lines[1])).toBeLessThanOrEqual(90);
  });

  it("does not end on a blank line when truncating", () => {
    expect(wrapText("one\n\ntwo three four", 50, measure, 2)).toEqual(["one…"]);
  });

  it("returns nothing for zero lines", () => {
    expect(wrapText("hello", 100, measure, 0)).toEqual([]);
  });
});

describe("shareArtworkBandHeight", () => {
  it("lets portrait art grow tallest", () => {
    expect(shareArtworkBandHeight(2 / 3, 840).max).toBeGreaterThan(shareArtworkBandHeight(1, 840).max);
    expect(shareArtworkBandHeight(1, 840).max).toBeGreaterThan(shareArtworkBandHeight(16 / 9, 840).max);
  });

  it("caps landscape art near its full-width height", () => {
    expect(shareArtworkBandHeight(21 / 9, 840).max).toBe(Math.round(840 / (21 / 9)) + 96 + 120);
    expect(shareArtworkBandHeight(16 / 9, 840).max).toBe(680);
  });
});

describe("resolveShareBandHeight", () => {
  const bounds = { min: 500, max: 860 };

  it("grows into free space up to the max", () => {
    expect(resolveShareBandHeight(bounds, 1230, 300)).toBe(860);
    expect(resolveShareBandHeight(bounds, 1230, 600)).toBe(630);
  });

  it("never shrinks below the min, even with lots of text", () => {
    expect(resolveShareBandHeight(bounds, 1230, 1000)).toBe(500);
  });
});

describe("layoutChipRows", () => {
  it("keeps chips on one row while they fit", () => {
    const rows = layoutChipRows([100, 200], 400, 2);
    expect(rows).toEqual([[{ index: 0, x: 0, width: 100 }, { index: 1, x: 100 + CHIP_GAP, width: 200 }]]);
  });

  it("wraps to a new row like flex-wrap", () => {
    const rows = layoutChipRows([250, 250, 100], 400, 2);
    expect(rows.map((r) => r.map((c) => c.index))).toEqual([[0], [1, 2]]);
  });

  it("clamps chips wider than the line and drops chips past the row limit", () => {
    const rows = layoutChipRows([900, 300, 300], 400, 2);
    expect(rows[0]).toEqual([{ index: 0, x: 0, width: 400 }]);
    expect(rows.map((r) => r.map((c) => c.index))).toEqual([[0], [1]]);
  });
});

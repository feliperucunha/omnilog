import { describe, it, expect, beforeEach } from "vitest";
import {
  getBootProgress,
  getBootStep,
  resetBootProgressForTests,
  setBootStep,
  subscribeBootProgress,
} from "./bootProgress";

describe("bootProgress", () => {
  beforeEach(() => {
    resetBootProgressForTests();
  });

  it("starts at 10%", () => {
    expect(getBootStep()).toBe("start");
    expect(getBootProgress()).toBe(10);
  });

  it("advances forward and notifies subscribers", () => {
    const seen: number[] = [];
    subscribeBootProgress((v) => seen.push(v));
    setBootStep("storage_read");
    setBootStep("auth_ready");
    expect(getBootProgress()).toBe(90);
    expect(seen).toEqual([10, 30, 90]);
  });

  it("does not regress", () => {
    setBootStep("auth_ready");
    setBootStep("storage_read");
    expect(getBootStep()).toBe("auth_ready");
    expect(getBootProgress()).toBe(90);
  });

  it("reaches 100 on first_api", () => {
    setBootStep("first_api");
    expect(getBootProgress()).toBe(100);
  });
});

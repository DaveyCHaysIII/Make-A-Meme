import { describe, expect, it } from "vitest";
import { clampValue, parseValue } from "../../src/ui/ValueField";

describe("parseValue", () => {
  it("reads plain and signed numbers", () => {
    expect(parseValue("50")).toBe(50);
    expect(parseValue(" -90 ")).toBe(-90);
    expect(parseValue("+30")).toBe(30);
    expect(parseValue("2.5")).toBe(2.5);
    expect(parseValue(".5")).toBe(0.5);
  });
  it("allows a unit", () => {
    expect(parseValue("50%")).toBe(50);
    expect(parseValue("-90°")).toBe(-90);
    expect(parseValue("12px")).toBe(12);
    expect(parseValue("12 PX")).toBe(12);
  });
  it("reads 'off' only where the setting has an off value", () => {
    expect(parseValue("off", 0)).toBe(0);
    expect(parseValue("Off", 1)).toBe(1);
    expect(parseValue("off")).toBeUndefined();
  });
  it("rejects anything else", () => {
    for (const t of ["", "abc", "5a", "--5", "5%%", "1e3", "50 %x", "-"]) expect(parseValue(t)).toBeUndefined();
  });
});

describe("clampValue", () => {
  it("rounds and clamps to the range", () => {
    expect(clampValue(150, 0, 100)).toBe(100);
    expect(clampValue(-5, 0, 100)).toBe(0);
    expect(clampValue(2.6, 1, 500)).toBe(3);
    expect(clampValue(-180.4, -180, 180)).toBe(-180);
  });
});

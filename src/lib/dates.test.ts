import { describe, expect, test } from "bun:test";
import { ageOn, fromParts, inRange, spellDate, toParts } from "./dates";

describe("typed dates", () => {
  test("builds a date from day, month and year", () => {
    expect(fromParts({ day: "3", month: "7", year: "1995" })).toBe("1995-07-03");
    expect(fromParts({ day: "29", month: "2", year: "2024" })).toBe("2024-02-29");
  });
  test("rejects impossible or half-typed dates", () => {
    expect(fromParts({ day: "31", month: "2", year: "1995" })).toBe("");
    expect(fromParts({ day: "29", month: "2", year: "2023" })).toBe("");
    expect(fromParts({ day: "3", month: "13", year: "1995" })).toBe("");
    expect(fromParts({ day: "3", month: "7", year: "199" })).toBe("");
    expect(fromParts({ day: "", month: "7", year: "1995" })).toBe("");
  });
  test("round-trips through the boxes", () => {
    expect(toParts("1995-07-03")).toEqual({ day: "3", month: "7", year: "1995" });
    expect(fromParts(toParts("2001-12-25"))).toBe("2001-12-25");
    expect(toParts("")).toEqual({ day: "", month: "", year: "" });
  });
  test("checks the allowed range", () => {
    expect(inRange("1995-07-03", "1905-01-01", "2026-12-25")).toBe(true);
    expect(inRange("2027-01-01", "1905-01-01", "2026-12-25")).toBe(false);
    expect(inRange("", "1905-01-01")).toBe(false);
  });
  test("works out age and reads the date back", () => {
    expect(ageOn("2000-12-26", "2026-12-25")).toBe(25);
    expect(ageOn("2000-12-25", "2026-12-25")).toBe(26);
    expect(spellDate("1995-07-03")).toBe("3 July 1995");
  });
});

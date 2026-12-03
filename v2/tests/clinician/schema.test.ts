// Task 9: the small shape checker used for case files, AI output and gateway requests.
// Every problem comes back with a path and a plain message; nothing throws; unknown keys are reported.
import { describe, expect, it } from "vitest";
import { array, boolean, literal, number, object, oneOf, optional, parseWith, string, type Infer } from "../../src/shared/schema.ts";

const lens = object({
  id: string({ pattern: /^lens-[a-z]+$/u, patternHint: "lens- と小文字" }),
  level: oneOf(["L1", "L2"]),
  facts: array(string(), { min: 1, unique: true }),
  weight: number({ integer: true, min: 1, max: 3 }),
  synthetic: literal(true),
  active: boolean(),
  note: optional(string({ maxLength: 5 })),
});
type Lens = Infer<typeof lens>;

const valid = { id: "lens-a", level: "L1", facts: ["F01"], weight: 2, synthetic: true, active: false };

describe("parseWith", () => {
  it("reads a valid value and keeps optional keys absent", () => {
    const result = parseWith(lens, valid);
    expect(result.issues).toEqual([]);
    const value: Lens | undefined = result.value;
    expect(value).toEqual(valid);
    expect(value !== undefined && "note" in value).toBe(false);
  });

  it("reads an optional key when it is present", () => {
    expect(parseWith(lens, { ...valid, note: "短い" }).value?.note).toBe("短い");
  });

  it("reports every problem with its path and returns no value", () => {
    const result = parseWith(lens, {
      id: "LENS-A",
      level: "L9",
      facts: ["F01", "F01", 3],
      weight: 2.5,
      synthetic: false,
      active: "yes",
      note: "長すぎる注記です",
      extra: 1,
    });
    expect(result.value).toBeUndefined();
    expect(result.issues.map((found) => found.path)).toEqual([
      "extra",
      "id",
      "level",
      "facts[1]",
      "facts[2]",
      "weight",
      "synthetic",
      "active",
      "note",
    ]);
    expect(result.issues[0]?.message).toContain("知らない項目");
    expect(result.issues[1]?.message).toContain("lens- と小文字");
  });

  it("reports missing required keys but not missing optional ones", () => {
    const result = parseWith(lens, { level: "L2", facts: ["F02"], weight: 1, synthetic: true, active: true });
    expect(result.issues).toEqual([{ path: "id", message: "id が必要です。" }]);
  });

  it("rejects blank strings unless allowed, and non-finite numbers", () => {
    expect(parseWith(string(), "  ").issues[0]?.message).toBe("空です。");
    expect(parseWith(string({ allowBlank: true }), "  ").value).toBe("  ");
    expect(parseWith(number(), Number.NaN).value).toBeUndefined();
    expect(parseWith(number(), Number.POSITIVE_INFINITY).value).toBeUndefined();
  });

  it("checks array length limits", () => {
    expect(parseWith(array(string(), { min: 2 }), ["a"]).issues[0]?.message).toContain("少なくとも 2 個");
    expect(parseWith(array(string(), { max: 1 }), ["a", "b"]).issues[0]?.message).toContain("1 個まで");
    expect(parseWith(array(string()), "a").issues[0]?.message).toContain("配列が必要");
  });

  it("refuses arrays and null where an object is expected", () => {
    expect(parseWith(lens, []).issues[0]?.message).toContain("オブジェクトが必要");
    expect(parseWith(lens, null).issues[0]?.message).toContain("オブジェクトが必要");
  });

  it("prefixes nested paths", () => {
    const outer = object({ lenses: array(lens) });
    const result = parseWith(outer, { lenses: [valid, { ...valid, weight: 0 }] });
    expect(result.issues.map((found) => found.path)).toEqual(["lenses[1].weight"]);
  });
});

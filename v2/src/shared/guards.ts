/** 実行時に、受け取った値の形を確かめるための小さな関数。 */

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 文字列でない、または空白だけの値。 */
export const isBlank = (value: unknown): boolean => typeof value !== "string" || value.trim() === "";

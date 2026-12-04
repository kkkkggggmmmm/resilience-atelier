/**
 * 小さな形チェッカー（スキーマ）。JSON などの「中身がまだ分からない値」を、型の付いた値へ安全に読み込む。
 *
 * - 例外は投げない。見つけた問題を、場所（パス。例: "lenses[2].summary"）と平易な説明の組で集める。
 * - オブジェクトは知らない項目（綴り間違い）も問題として報告する。
 * - 1 か所でも問題があれば、その値（とそれを含む親）は undefined になる。問題はすべて最後まで集める。
 *
 * 症例データ（validate:content）、AI の出力（カンファレンスの検証ゲート）、中継サーバーへの要求の 3 か所で同じ部品を使う。
 */

export interface SchemaIssue {
  /** 問題のある場所（例: "lenses[2].summary"。値そのものなら ""） */
  readonly path: string;
  readonly message: string;
}

type ParseFn<T> = (value: unknown, path: string, issues: SchemaIssue[]) => T | undefined;

/** 必須の値の形。 */
export interface Schema<T> {
  readonly parse: ParseFn<T>;
  readonly optional?: false;
}

/** オブジェクトの中で、書かなくてもよい項目の形。 */
export interface OptionalSchema<T> {
  readonly parse: ParseFn<T>;
  readonly optional: true;
}

type AnySchema = Schema<unknown> | OptionalSchema<unknown>;
type Shape = Readonly<Record<string, AnySchema>>;

/** 形から、読み込んだ後の型を取り出す。 */
export type Infer<S> = S extends Schema<infer T> ? T : S extends OptionalSchema<infer T> ? T : never;

type RequiredKeys<S extends Shape> = { [K in keyof S]: S[K] extends OptionalSchema<unknown> ? never : K }[keyof S];
type OptionalKeys<S extends Shape> = { [K in keyof S]: S[K] extends OptionalSchema<unknown> ? K : never }[keyof S];
type Simplify<T> = { [K in keyof T]: T[K] } & {};
export type InferObject<S extends Shape> = Simplify<
  { readonly [K in RequiredKeys<S>]: Infer<S[K]> } & { readonly [K in OptionalKeys<S>]?: Infer<S[K]> }
>;

const describe = (value: unknown): string => {
  if (value === undefined) {
    return "なし";
  }
  if (typeof value === "string") {
    return value.length > 24 ? `「${value.slice(0, 24)}…」` : `「${value}」`;
  }
  if (Array.isArray(value)) {
    return "配列";
  }
  if (typeof value === "number" || typeof value === "boolean" || typeof value === "bigint" || value === null) {
    return String(value);
  }
  return typeof value === "object" ? "オブジェクト" : typeof value;
};

const at = (path: string, key: string): string => (path === "" ? key : `${path}.${key}`);
const atIndex = (path: string, index: number): string => `${path}[${String(index)}]`;
const report = (issues: SchemaIssue[], path: string, message: string): void => {
  issues.push({ path, message });
};

export interface StringOptions {
  /** 形の決まり（例: ID の形） */
  readonly pattern?: RegExp;
  /** pattern に合わないときに見せる、形の説明（例: "F と 2 桁の数字（例: F01）"） */
  readonly patternHint?: string;
  /** 文字数の上限 */
  readonly maxLength?: number;
  /** 空文字や空白だけを許すか（既定: 許さない） */
  readonly allowBlank?: boolean;
}

/** 文字列。既定では空や空白だけの文字列を許さない。 */
export function string(options: StringOptions = {}): Schema<string> {
  return {
    parse: (value, path, issues) => {
      if (typeof value !== "string") {
        report(issues, path, `文字列が必要です（いまの値: ${describe(value)}）。`);
        return undefined;
      }
      if (options.allowBlank !== true && value.trim() === "") {
        report(issues, path, "空です。");
        return undefined;
      }
      if (options.maxLength !== undefined && value.length > options.maxLength) {
        report(issues, path, `${String(options.maxLength)} 文字以内にしてください（いま ${String(value.length)} 文字）。`);
        return undefined;
      }
      if (options.pattern !== undefined && !options.pattern.test(value)) {
        report(issues, path, `形が違います${options.patternHint === undefined ? "" : `（${options.patternHint}）`}: ${describe(value)}`);
        return undefined;
      }
      return value;
    },
  };
}

/** 決まった 1 つの値だけ。 */
export function literal<const T extends string | number | boolean>(expected: T): Schema<T> {
  return {
    parse: (value, path, issues) => {
      if (value === expected) {
        return expected;
      }
      report(issues, path, `${JSON.stringify(expected)} でなければなりません（いまの値: ${describe(value)}）。`);
      return undefined;
    },
  };
}

/** 選択肢のどれか。 */
export function oneOf<const T extends string>(allowed: readonly T[]): Schema<T> {
  return {
    parse: (value, path, issues) => {
      if ((allowed as readonly unknown[]).includes(value)) {
        return value as T;
      }
      report(issues, path, `${allowed.join("・")} のどれかです（いまの値: ${describe(value)}）。`);
      return undefined;
    },
  };
}

export interface NumberOptions {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
}

/** 数値（有限の値だけ）。 */
export function number(options: NumberOptions = {}): Schema<number> {
  return {
    parse: (value, path, issues) => {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        report(issues, path, `数値が必要です（いまの値: ${describe(value)}）。`);
        return undefined;
      }
      if (options.integer === true && !Number.isInteger(value)) {
        report(issues, path, `整数が必要です（いまの値: ${String(value)}）。`);
        return undefined;
      }
      if (options.min !== undefined && value < options.min) {
        report(issues, path, `${String(options.min)} 以上が必要です（いまの値: ${String(value)}）。`);
        return undefined;
      }
      if (options.max !== undefined && value > options.max) {
        report(issues, path, `${String(options.max)} 以下が必要です（いまの値: ${String(value)}）。`);
        return undefined;
      }
      return value;
    },
  };
}

/** true か false。 */
export function boolean(): Schema<boolean> {
  return {
    parse: (value, path, issues) => {
      if (typeof value === "boolean") {
        return value;
      }
      report(issues, path, `true か false です（いまの値: ${describe(value)}）。`);
      return undefined;
    },
  };
}

export interface ArrayOptions {
  readonly min?: number;
  readonly max?: number;
  /** 同じ値（文字列）の重複を許さない */
  readonly unique?: boolean;
}

/** 配列。要素はすべて item の形でなければならない。 */
export function array<T>(item: Schema<T>, options: ArrayOptions = {}): Schema<readonly T[]> {
  return {
    parse: (value, path, issues) => {
      if (!Array.isArray(value)) {
        report(issues, path, `配列が必要です（いまの値: ${describe(value)}）。`);
        return undefined;
      }
      const list: unknown[] = value;
      const before = issues.length;
      if (options.min !== undefined && list.length < options.min) {
        report(issues, path, `少なくとも ${String(options.min)} 個必要です（いま ${String(list.length)} 個）。`);
      }
      if (options.max !== undefined && list.length > options.max) {
        report(issues, path, `${String(options.max)} 個までです（いま ${String(list.length)} 個）。`);
      }
      const parsed: T[] = [];
      const seen = new Set<string>();
      list.forEach((element, index) => {
        const result = item.parse(element, atIndex(path, index), issues);
        if (result === undefined) {
          return;
        }
        if (options.unique === true && typeof result === "string") {
          if (seen.has(result)) {
            report(issues, atIndex(path, index), `${describe(result)} が重複しています。`);
            return;
          }
          seen.add(result);
        }
        parsed.push(result);
      });
      return issues.length > before ? undefined : parsed;
    },
  };
}

/** オブジェクト。shape にない項目は「知らない項目」として報告する。 */
export function object<const S extends Shape>(shape: S): Schema<InferObject<S>> {
  const keys = Object.keys(shape);
  return {
    parse: (value, path, issues) => {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        report(issues, path, `オブジェクトが必要です（いまの値: ${describe(value)}）。`);
        return undefined;
      }
      const record = value as Record<string, unknown>;
      const before = issues.length;
      for (const key of Object.keys(record)) {
        if (!keys.includes(key)) {
          report(issues, at(path, key), `知らない項目「${key}」があります（綴りを確かめてください）。`);
        }
      }
      const result: Record<string, unknown> = {};
      for (const key of keys) {
        const field = shape[key];
        if (field === undefined) {
          continue;
        }
        const raw = record[key];
        if (raw === undefined) {
          if (field.optional !== true) {
            report(issues, at(path, key), `${key} が必要です。`);
          }
          continue;
        }
        const parsed = field.parse(raw, at(path, key), issues);
        if (parsed !== undefined) {
          result[key] = parsed;
        }
      }
      return issues.length > before ? undefined : (result as InferObject<S>);
    },
  };
}

/** オブジェクトの中で、書かなくてもよい項目。書くなら schema の形でなければならない。 */
export function optional<T>(schema: Schema<T>): OptionalSchema<T> {
  return { parse: schema.parse, optional: true };
}

export interface ParseResult<T> {
  /** 問題が 1 つもなければ、読み込んだ値 */
  readonly value: T | undefined;
  readonly issues: readonly SchemaIssue[];
}

/** 値を形に照らして読み込む。 */
export function parseWith<T>(schema: Schema<T>, value: unknown, path = ""): ParseResult<T> {
  const issues: SchemaIssue[] = [];
  const parsed = schema.parse(value, path, issues);
  return { value: issues.length > 0 ? undefined : parsed, issues };
}

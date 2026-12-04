/**
 * 端末内の保存（IndexedDB）。保存できない環境（保存の無効化・一部のプライベートブラウズ・古い端末など）でも例外を投げず、
 * { ok: false, error: "unavailable" } を返す。画面はそれを見て「この端末では保存できません」と伝える（黙って捨てない）。
 * Capacitor 版では、同じ形（StorageAdapter）の別実装に差し替える。
 */
import { err, ok, type Result } from "../shared/result.ts";

export type StorageFailure =
  /** この環境では保存できない */
  | "unavailable"
  /** 保存容量が足りない */
  | "quota_exceeded"
  /** 保存できない値など、その他の失敗 */
  | "failed";

export type StorageResult<T> = Result<T, StorageFailure>;

export interface StorageAdapter {
  /** 値を読む。なければ ok(undefined)。 */
  get(key: string): Promise<StorageResult<unknown>>;
  set(key: string, value: unknown): Promise<StorageResult<undefined>>;
  /** 1 件だけ消す。 */
  remove(key: string): Promise<StorageResult<undefined>>;
  /** この保存領域を全部消す。 */
  clear(): Promise<StorageResult<undefined>>;
  keys(): Promise<StorageResult<readonly string[]>>;
  close(): void;
}

export interface IndexedDbStorageOptions {
  /** 保存領域の名前（例: "patient-pocket"）。名前ごとに別のデータベースになる。 */
  readonly namespace: string;
  /** 使う IndexedDB。省略時はブラウザのもの。null は「保存できない環境」として扱う。 */
  readonly indexedDB?: IDBFactory | null;
}

const DATABASE_PREFIX = "resilience-atelier/";
const STORE = "entries";

class StorageFailureError extends Error {
  readonly failure: StorageFailure;

  constructor(failure: StorageFailure, options?: ErrorOptions) {
    super(failure, options);
    this.failure = failure;
  }
}

function resolveFactory(option: IDBFactory | null | undefined): IDBFactory | undefined {
  if (option === null) {
    return undefined;
  }
  if (option !== undefined) {
    return option;
  }
  const candidate: unknown = Reflect.get(globalThis, "indexedDB");
  return typeof candidate === "object" && candidate !== null && typeof Reflect.get(candidate, "open") === "function"
    ? (candidate as IDBFactory)
    : undefined;
}

function failureOf(error: unknown): StorageFailure {
  if (error instanceof StorageFailureError) {
    return error.failure;
  }
  const name: unknown = typeof error === "object" && error !== null ? Reflect.get(error, "name") : undefined;
  return name === "QuotaExceededError" ? "quota_exceeded" : "failed";
}

function openDatabase(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(name, 1);
    } catch (error: unknown) {
      reject(new StorageFailureError("unavailable", { cause: error }));
      return;
    }
    request.onupgradeneeded = () => {
      request.result.createObjectStore(STORE);
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(new StorageFailureError("unavailable", { cause: request.error }));
    };
    request.onblocked = () => {
      reject(new StorageFailureError("unavailable"));
    };
  });
}

/** IndexedDB を使う保存アダプタを作る。最初に使うときに開き、開けなければ以後も "unavailable" を返す（次の呼び出しで再試行）。 */
export function createIndexedDbStorage(options: IndexedDbStorageOptions): StorageAdapter {
  const factory = resolveFactory(options.indexedDB);
  const name = `${DATABASE_PREFIX}${options.namespace}`;
  let connection: Promise<IDBDatabase> | undefined;

  const open = (): Promise<IDBDatabase> => {
    if (factory === undefined) {
      return Promise.reject(new StorageFailureError("unavailable"));
    }
    if (connection === undefined) {
      const attempt = openDatabase(factory, name).then((database) => {
        database.onversionchange = () => {
          database.close();
          if (connection === attempt) {
            connection = undefined;
          }
        };
        database.onclose = () => {
          if (connection === attempt) {
            connection = undefined;
          }
        };
        return database;
      });
      connection = attempt;
      // 開けなかったときは覚えておかず、次の呼び出しで開き直す。
      attempt.catch(() => {
        if (connection === attempt) {
          connection = undefined;
        }
      });
    }
    return connection;
  };

  const run = async <T>(mode: IDBTransactionMode, operate: (store: IDBObjectStore) => IDBRequest<T>): Promise<StorageResult<T>> => {
    try {
      const database = await open();
      const value = await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode);
        const request = operate(transaction.objectStore(STORE));
        transaction.oncomplete = () => {
          resolve(request.result);
        };
        transaction.onerror = () => {
          reject(transaction.error ?? request.error ?? new StorageFailureError("failed"));
        };
        transaction.onabort = () => {
          reject(transaction.error ?? request.error ?? new StorageFailureError("failed"));
        };
      });
      return ok(value);
    } catch (error: unknown) {
      return err(failureOf(error));
    }
  };

  const done = (result: StorageResult<unknown>): StorageResult<undefined> => (result.ok ? ok(undefined) : result);

  return {
    get: (key) => run<unknown>("readonly", (store) => store.get(key)),
    set: async (key, value) => done(await run("readwrite", (store) => store.put(value, key))),
    remove: async (key) => done(await run("readwrite", (store) => store.delete(key))),
    clear: async () => done(await run("readwrite", (store) => store.clear())),
    keys: async () => {
      const result = await run("readonly", (store) => store.getAllKeys());
      return result.ok ? ok(result.value.filter((key): key is string => typeof key === "string")) : result;
    },
    close: () => {
      const current = connection;
      connection = undefined;
      current?.then(
        (database) => {
          database.close();
        },
        () => undefined,
      );
    },
  };
}

/**
 * 「この端末の記録を消さないで」とブラウザに頼む（永続保存の申請・A-8）。
 * - 決めるのはブラウザ。Chrome などは画面を出さずに決め、Firefox は「許可しますか」とたずねる画面を出すことがある。
 * - 頼む仕組みがない環境（古いブラウザ・テスト環境など）や、頼む途中で失敗したときは "unsupported" を返し、例外を投げない。
 * - 引き受けてもらえても、ブラウザの設定で「サイトのデータを消す」と記録は消える。画面はそれを約束しない。
 * テストや将来のアプリ版では、同じ形（PersistAdapter）の別実装に差し替える。
 */

export type PersistState =
  /** ブラウザが「消さずに残す」扱いにしている */
  | "persisted"
  /** 残すかどうかを、ブラウザに任せている（ふつうの扱い） */
  | "not_persisted"
  /** この環境では頼めない、または頼む途中で失敗した */
  | "unsupported";

/** ブラウザの StorageManager のうち、ここで使う 2 つだけ。 */
export interface PersistentStorageManagerLike {
  persisted(): Promise<boolean>;
  persist(): Promise<boolean>;
}

export interface PersistAdapter {
  /** いまの扱いを確かめる（たずねる画面は出ない）。 */
  check(): Promise<PersistState>;
  /** 消さないよう頼む。ブラウザによっては、たずねる画面が出る。押した操作の中から呼ぶ。 */
  request(): Promise<PersistState>;
}

function resolveManager(option: PersistentStorageManagerLike | null | undefined): PersistentStorageManagerLike | undefined {
  if (option === null) {
    return undefined;
  }
  if (option !== undefined) {
    return option;
  }
  const nav: unknown = Reflect.get(globalThis, "navigator");
  const storage: unknown = typeof nav === "object" && nav !== null ? Reflect.get(nav, "storage") : undefined;
  if (typeof storage !== "object" || storage === null) {
    return undefined;
  }
  const persisted: unknown = Reflect.get(storage, "persisted");
  const persist: unknown = Reflect.get(storage, "persist");
  if (typeof persisted !== "function" || typeof persist !== "function") {
    return undefined;
  }
  return {
    persisted: () => Promise.resolve(Reflect.apply(persisted, storage, []) as Promise<boolean>),
    persist: () => Promise.resolve(Reflect.apply(persist, storage, []) as Promise<boolean>),
  };
}

/**
 * 永続保存の申請アダプタを作る。manager を省略するとブラウザのもの（navigator.storage）を使い、
 * null を渡すと「頼めない環境」として扱う。
 */
export function createPersistAdapter(manager?: PersistentStorageManagerLike | null): PersistAdapter {
  const resolved = resolveManager(manager);
  const ask = async (operate: (target: PersistentStorageManagerLike) => Promise<boolean>): Promise<PersistState> => {
    if (resolved === undefined) {
      return "unsupported";
    }
    try {
      return (await operate(resolved)) ? "persisted" : "not_persisted";
    } catch {
      return "unsupported";
    }
  };
  return {
    check: () => ask((target) => target.persisted()),
    request: () => ask((target) => target.persist()),
  };
}

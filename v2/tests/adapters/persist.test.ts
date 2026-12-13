// A-8: 「この端末の記録を消さないで」とブラウザに頼む手続き（永続保存の申請）。
// 決めるのはブラウザ。頼めない環境や途中の失敗では例外を投げず "unsupported" を返す。
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPersistAdapter, type PersistentStorageManagerLike } from "../../src/adapters/persistAdapter.ts";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** 本物の StorageManager と同じく、持ち主から外して呼ぶと失敗する（this を確かめる）。 */
class FakeStorageManager {
  persistedCalls = 0;
  persistCalls = 0;
  #persisted: boolean;
  readonly #grant: boolean;

  constructor(persisted: boolean, grant: boolean) {
    this.#persisted = persisted;
    this.#grant = grant;
  }

  persisted(): Promise<boolean> {
    if (!(this instanceof FakeStorageManager)) {
      throw new TypeError("Illegal invocation");
    }
    this.persistedCalls += 1;
    return Promise.resolve(this.#persisted);
  }

  persist(): Promise<boolean> {
    if (!(this instanceof FakeStorageManager)) {
      throw new TypeError("Illegal invocation");
    }
    this.persistCalls += 1;
    this.#persisted = this.#persisted || this.#grant;
    return Promise.resolve(this.#persisted);
  }
}

describe("createPersistAdapter", () => {
  it("says the browser cannot be asked when there is no StorageManager (and never throws)", async () => {
    const adapter = createPersistAdapter(null);
    await expect(adapter.check()).resolves.toBe("unsupported");
    await expect(adapter.request()).resolves.toBe("unsupported");

    vi.stubGlobal("navigator", {});
    await expect(createPersistAdapter().check()).resolves.toBe("unsupported");
    vi.stubGlobal("navigator", { storage: { estimate: () => Promise.resolve({}) } });
    await expect(createPersistAdapter().request()).resolves.toBe("unsupported");
  });

  it("uses navigator.storage by default, calling it on the StorageManager itself", async () => {
    const manager = new FakeStorageManager(false, true);
    vi.stubGlobal("navigator", { storage: manager });
    const adapter = createPersistAdapter();

    await expect(adapter.check()).resolves.toBe("not_persisted");
    expect(manager.persistCalls).toBe(0); // 確かめるだけでは、頼まない（たずねる画面を出さない）
    await expect(adapter.request()).resolves.toBe("persisted");
    expect(manager.persistCalls).toBe(1);
    await expect(adapter.check()).resolves.toBe("persisted");
  });

  it("reports a refusal as not_persisted, so the person can ask again later", async () => {
    const manager = new FakeStorageManager(false, false);
    const adapter = createPersistAdapter(manager);
    await expect(adapter.request()).resolves.toBe("not_persisted");
    await expect(adapter.check()).resolves.toBe("not_persisted");
  });

  it("turns a failure while asking into unsupported instead of an error", async () => {
    const rejecting: PersistentStorageManagerLike = {
      persisted: () => Promise.reject(new Error("blocked")),
      persist: () => Promise.reject(new Error("blocked")),
    };
    await expect(createPersistAdapter(rejecting).check()).resolves.toBe("unsupported");
    await expect(createPersistAdapter(rejecting).request()).resolves.toBe("unsupported");

    const throwing: PersistentStorageManagerLike = {
      persisted: () => {
        throw new Error("sync failure");
      },
      persist: () => {
        throw new Error("sync failure");
      },
    };
    await expect(createPersistAdapter(throwing).check()).resolves.toBe("unsupported");
    await expect(createPersistAdapter(throwing).request()).resolves.toBe("unsupported");
  });
});

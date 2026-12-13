// @vitest-environment jsdom
// A-8: 「この端末の記録を消さないで」とブラウザに頼む（永続保存の申請）。
// - 開いただけでは頼まない（確かめるだけ）。記録を新しく残した操作の中で、この起動中に一度だけ頼む。
// - 断られたら、自動では頼み直さない。棚にブラウザの答えを出し、押せば頼み直せる。
// - 頼めない環境・すでに引き受けてもらえている環境では、頼まない。
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PersistState } from "../../src/adapters/persistAdapter.ts";
import { createIndexedDbStorage, type StorageAdapter } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { createEmptyPatientState, readStoredPatientState, savePatientState, upsertPocketItem } from "../../src/patient/store/patientStore.ts";

afterEach(() => {
  cleanup();
});

function fakePersistence(checkResult: PersistState, ...requestResults: Promise<PersistState>[]) {
  const queue = [...requestResults];
  return {
    check: vi.fn(() => Promise.resolve(checkResult)),
    request: vi.fn(() => queue.shift() ?? Promise.resolve<PersistState>("not_persisted")),
  };
}

let dbCount = 0;
function newStorage(): StorageAdapter {
  dbCount += 1;
  return createIndexedDbStorage({ namespace: `persist-ws-${String(dbCount)}`, indexedDB: new IDBFactory() });
}

function renderWorkspace(persistence: ReturnType<typeof fakePersistence>, storage: StorageAdapter) {
  render(
    <PatientWorkspace
      headingRef={{ current: null }}
      onOpenSupport={vi.fn()}
      storage={storage}
      syncTransport={createMemorySyncTransport()}
      persistence={persistence}
      now={() => 70_000}
    />,
  );
}

/** 起動時の読み込み（読んで、開いた時刻を書く）が終わるまで待つ。 */
async function waitForLoaded(storage: StorageAdapter): Promise<void> {
  await waitFor(async () => {
    const stored = await readStoredPatientState(storage, 70_000);
    expect(stored.ok && stored.value?.lastVisitAt === 70_000).toBe(true);
  });
}

const openShelf = (): void => {
  fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
};
const openPocket = (): void => {
  fireEvent.click(screen.getByRole("button", { name: /1\. 今すぐ/u }));
};
const keepFirstStarter = (): void => {
  const [first] = screen.getAllByRole("button", { name: "ポケットへ残す" });
  if (first === undefined) {
    throw new Error("no starter line to keep");
  }
  fireEvent.click(first);
};
const addSupport = (): void => {
  fireEvent.change(screen.getByLabelText(/支えの名前/u), { target: { value: "好きな曲の一番だけ聴く" } });
  fireEvent.change(screen.getByLabelText(/いつ・どんなときに助かるか/u), { target: { value: "夕方に頭がいっぱいなとき" } });
  fireEvent.click(screen.getByRole("button", { name: /支えを追加する/u }));
};

describe("asking the browser not to delete the records (A-8)", () => {
  it("only checks on opening, asks once when something is first kept, and shows the answer on the shelf", async () => {
    const storage = newStorage();
    const persistence = fakePersistence("not_persisted", Promise.resolve("persisted"));
    renderWorkspace(persistence, storage);
    await waitForLoaded(storage);

    openShelf();
    expect(await screen.findByText(/いまは、残すかどうかをブラウザに任せています/u)).toBeDefined();
    expect(screen.getByRole("button", { name: "消さないよう、ブラウザに頼む" })).toBeDefined();
    expect(persistence.check).toHaveBeenCalled();
    expect(persistence.request).not.toHaveBeenCalled();

    openPocket();
    keepFirstStarter();
    expect(persistence.request).toHaveBeenCalledTimes(1);
    addSupport();
    expect(persistence.request).toHaveBeenCalledTimes(1);

    openShelf();
    expect(await screen.findByText(/記録を「消さずに残す」扱いにしています/u)).toBeDefined();
    // 引き受けてもらえても「必ず残る」とは書かない
    expect(screen.getByText(/ブラウザの設定でこのサイトのデータを消すと、記録も消えます/u)).toBeDefined();
    expect(screen.queryByRole("button", { name: /消さないよう/u })).toBeNull();
  });

  it("does not ask again on its own after a refusal, and lets the person ask again from the shelf", async () => {
    const storage = newStorage();
    let finishSecond: (state: PersistState) => void = () => undefined;
    const second = new Promise<PersistState>((resolve) => {
      finishSecond = resolve;
    });
    const persistence = fakePersistence("not_persisted", Promise.resolve("not_persisted"), second);
    renderWorkspace(persistence, storage);
    await waitForLoaded(storage);
    await waitFor(() => {
      expect(persistence.check).toHaveBeenCalled();
    });
    // 確かめの答えが画面に届くまで待つ（棚で見る）
    openShelf();
    await screen.findByText(/いまは、残すかどうかをブラウザに任せています/u);
    openPocket();

    keepFirstStarter();
    expect(persistence.request).toHaveBeenCalledTimes(1);
    openShelf();
    expect(await screen.findByText(/ブラウザは、いまは引き受けませんでした/u)).toBeDefined();
    openPocket();
    addSupport();
    expect(persistence.request).toHaveBeenCalledTimes(1);

    openShelf();
    fireEvent.click(screen.getByRole("button", { name: "もう一度、消さないよう頼む" }));
    expect(persistence.request).toHaveBeenCalledTimes(2);
    const asking = screen.getByRole<HTMLButtonElement>("button", { name: "ブラウザに頼んでいます…" });
    expect(asking.disabled).toBe(true);

    finishSecond("persisted");
    expect(await screen.findByText(/記録を「消さずに残す」扱いにしています/u)).toBeDefined();
    expect(screen.queryByRole("button", { name: /頼/u })).toBeNull();
  });

  it("never asks where it cannot, or where the browser already keeps the records", async () => {
    for (const [answer, shown] of [
      ["unsupported", /このブラウザでは、「消さないで」と頼むことができませんでした/u],
      ["persisted", /記録を「消さずに残す」扱いにしています/u],
    ] as const) {
      const storage = newStorage();
      const persistence = fakePersistence(answer);
      renderWorkspace(persistence, storage);
      await waitForLoaded(storage);
      openShelf();
      expect(await screen.findByText(shown)).toBeDefined();
      expect(screen.queryByRole("button", { name: /消さないよう/u })).toBeNull();
      openPocket();
      keepFirstStarter();
      expect(persistence.request).not.toHaveBeenCalled();
      cleanup();
    }
  });

  it("does not ask when nothing new is kept (moving a line to the shelf), only when a new record is added", async () => {
    const storage = newStorage();
    await savePatientState(
      storage,
      upsertPocketItem(createEmptyPatientState(60_000), { origin: "own", ifCondition: "夕方に疲れたら", thenAction: "湯を沸かす", pinnedInPocket: true }, 60_001),
    );
    const persistence = fakePersistence("not_persisted", Promise.resolve("persisted"));
    renderWorkspace(persistence, storage);
    await waitForLoaded(storage);
    openShelf();
    await screen.findByText(/いまは、残すかどうかをブラウザに任せています/u);
    openPocket();

    fireEvent.click(await screen.findByRole("button", { name: "棚へしまう" }));
    expect(persistence.request).not.toHaveBeenCalled();
    keepFirstStarter();
    expect(persistence.request).toHaveBeenCalledTimes(1);
  });
});

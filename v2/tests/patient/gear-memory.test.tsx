// @vitest-environment jsdom
// C-8: 今日のスタジオは、前回選んだギアから始まる（端末の記録 preferences.preferredGear を読む）。
// 「ひと呼吸おく」など、決まったギアで開くボタンから来たときは、その回だけそのギアにする。
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { readStoredPatientState } from "../../src/patient/store/patientStore.ts";
import type { StorageAdapter } from "../../src/adapters/storageAdapter.ts";

afterEach(() => {
  cleanup();
});

const renderWorkspace = (storage: StorageAdapter) =>
  render(
    <PatientWorkspace
      headingRef={{ current: null }}
      onOpenSupport={vi.fn()}
      storage={storage}
      syncTransport={createMemorySyncTransport()}
      now={() => 10_000}
    />,
  );

const openTab = (name: RegExp): void => {
  fireEvent.click(screen.getByRole("button", { name }));
};
const POCKET = /1\. 今すぐポケット/u;
const STUDIO = /2\. 今日のスタジオ/u;

const storedGear = async (storage: StorageAdapter): Promise<string | undefined> => {
  const stored = await readStoredPatientState(storage);
  return stored.ok ? stored.value?.preferences.preferredGear : "read-failed";
};

// 起動時の読み込みが済むまでの操作は保存しない決まり（端末の記録を空の画面で上書きしない）なので、読み込みを待つ。
// 新しい端末の記録は、読み込みが済むと最初の 1 件が書かれる
const waitForFirstLoad = async (storage: StorageAdapter): Promise<void> => {
  await waitFor(async () => {
    const stored = await readStoredPatientState(storage);
    expect(stored.ok && stored.value !== undefined).toBe(true);
  });
};

const pressedGear = (): string => {
  const bar = screen.getByRole("group", { name: "今日のギア切替" });
  return within(bar).getByRole("button", { pressed: true }).querySelector(".gear-btn__title")?.textContent ?? "";
};

describe("C-8 the studio starts from the gear chosen last time", () => {
  it("keeps 整えるギア after moving to another space and back, and after opening the app again", async () => {
    const factory = new IDBFactory();
    const storage = createIndexedDbStorage({ namespace: "gear-memory-1", indexedDB: factory });
    const first = renderWorkspace(storage);
    await waitForFirstLoad(storage);

    openTab(STUDIO);
    expect(pressedGear()).toBe("練習ギア");
    fireEvent.click(screen.getByRole("button", { name: /整えるギア/u }));
    expect(pressedGear()).toBe("整えるギア");

    openTab(POCKET);
    openTab(STUDIO);
    expect(pressedGear()).toBe("整えるギア");

    await waitFor(async () => {
      expect(await storedGear(storage)).toBe("tune");
    });
    first.unmount();
    storage.close();

    // 開き直す（同じ端末の記録を読む）
    const reopened = createIndexedDbStorage({ namespace: "gear-memory-1", indexedDB: factory });
    renderWorkspace(reopened);
    openTab(STUDIO);
    await waitFor(() => {
      expect(pressedGear()).toBe("整えるギア");
    });
    reopened.close();
  });

  it("opens リカバリーギア from 「ひと呼吸おく」 for that visit only, then goes back to the gear chosen last time", async () => {
    const storage = createIndexedDbStorage({ namespace: "gear-memory-2", indexedDB: new IDBFactory() });
    renderWorkspace(storage);
    await waitForFirstLoad(storage);

    openTab(STUDIO);
    fireEvent.click(screen.getByRole("button", { name: /整えるギア/u }));
    await waitFor(async () => {
      expect(await storedGear(storage)).toBe("tune");
    });

    openTab(POCKET);
    fireEvent.click(screen.getByRole("button", { name: "ひと呼吸おく" }));
    expect(pressedGear()).toBe("リカバリーギア");

    // その回だけ：ポケットへ戻ってからタブで開き直すと、前回選んだギアに戻る（選んだ記録は書き換えない）
    openTab(POCKET);
    openTab(STUDIO);
    expect(pressedGear()).toBe("整えるギア");
    expect(await storedGear(storage)).toBe("tune");
    storage.close();
  });
});

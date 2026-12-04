// @vitest-environment jsdom
// Task 28 (TDD): PatientWorkspace full 3-space flow, IndexedDB persistence,
// Space 3 unbreakable shelf (no streak/ranking), opt-in notification default OFF,
// 2-step local clear, and zero-knowledge E2E encrypted sync UI (setup -> recovery key -> pull).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { createEmptyPatientState, savePatientState } from "../../src/patient/store/patientStore.ts";
import { WELCOME_BACK_THRESHOLD_MS } from "../../src/patient/studio/welcomeBack.ts";

afterEach(() => {
  cleanup();
});

describe("PatientWorkspace (3 spaces + local-first + E2E sync UI)", () => {
  it("opens in Space 1 (今すぐポケット) with zero login, switches across 3 spaces, supports 2-step delete, and keeps notification default OFF", async () => {
    const storage = createIndexedDbStorage({ namespace: "pat-ws-1", indexedDB: new IDBFactory() });
    const syncTransport = createMemorySyncTransport();

    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={storage}
        syncTransport={syncTransport}
        now={() => 10_000}
      />,
    );

    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("当事者向け");
    expect(screen.getByRole("heading", { level: 1 }).textContent).toContain("V1 α");

    // Save a starter line in Space 1
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: /ポケットへ残す/u }).length).toBeGreaterThan(0);
    });
    const firstSave = screen.getAllByRole("button", { name: /ポケットへ残す/u })[0];
    if (firstSave !== undefined) {
      fireEvent.click(firstSave);
    }

    // Switch to Space 3 (アトリエの棚)
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    expect(screen.getByRole("heading", { name: /壊れない蓄積/u })).toBeDefined();
    // Must not show streak or ranking pressure
    expect(document.body.textContent).not.toContain("連続日数");
    expect(document.body.textContent).not.toContain("ランキング");

    // Notification is strictly OFF by default
    expect(screen.getByText(/現在の通知：オフ（初期設定は完全オフ）/u)).toBeDefined();

    // Local export shows JSON text
    fireEvent.click(screen.getByRole("button", { name: /端末の記録を書き出す/u }));
    expect(screen.getByLabelText(/書き出した記録（JSON）/u)).toBeDefined();

    // 2-step delete clears stored items
    fireEvent.click(screen.getByRole("button", { name: /端末の記録をすべて消す/u }));
    fireEvent.click(screen.getByRole("button", { name: /本当に端末の記録をすべて消す/u }));
    await waitFor(() => {
      expect(screen.getByText(/端末内の記録をすべて消しました/u)).toBeDefined();
    });

    storage.close();
  });

  it("shows Welcome-Back 3-choice banner when returning after 7+ days and completes E2E encrypted sync setup with one-time recovery key", async () => {
    const storage = createIndexedDbStorage({ namespace: "pat-ws-2", indexedDB: new IDBFactory() });
    const syncTransport = createMemorySyncTransport();
    const initial = { ...createEmptyPatientState(1_000), lastVisitAt: 1_000 };
    await savePatientState(storage, initial);

    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={storage}
        syncTransport={syncTransport}
        now={() => 1_000 + WELCOME_BACK_THRESHOLD_MS + 10_000}
      />,
    );

    // Welcome-back banner appears automatically
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /おかえりなさい/u })).toBeDefined();
    });
    fireEvent.click(screen.getByRole("button", { name: /今日は休む/u }));
    expect(screen.getByRole("region", { name: /リカバリーギア/u })).toBeDefined();

    // Open Space 3 -> E2E Encrypted Sync setup
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const syncSection = screen.getByRole("region", { name: /任意アカウント・E2E 暗号化同期/u });
    fireEvent.change(within(syncSection).getByLabelText(/^ニックネーム（/u), { target: { value: "atelier-demo" } });
    fireEvent.change(within(syncSection).getByLabelText(/合言葉（8 文字以上）/u), { target: { value: "quiet-forest-2026" } });
    fireEvent.click(within(syncSection).getByRole("button", { name: /暗号化して同期を始める/u }));

    await waitFor(
      () => {
        expect(within(syncSection).getByTestId("one-time-recovery-key").textContent).toMatch(/^[0-9A-Z]{5}(?:-[0-9A-Z]{5}){7}$/u);
      },
      { timeout: 15_000 },
    );

    storage.close();
  }, 20_000);
});

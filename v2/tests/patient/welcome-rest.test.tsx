// @vitest-environment jsdom
// B-12：おかえり画面の「今日は休む」を 1 回押すだけで、棚の「休んだ記録」が 1 増える。
// 移った先（リカバリーギア）の先頭で「休む日として記録しました」と伝え、もう一度押させない。
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import type { PatientStateSnapshot } from "../../src/patient/model/types.ts";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { createEmptyPatientState, savePatientState } from "../../src/patient/store/patientStore.ts";
import { StudioSpace } from "../../src/patient/studio/StudioSpace.tsx";
import { WELCOME_BACK_THRESHOLD_MS } from "../../src/patient/studio/welcomeBack.ts";
import { savedNow } from "../support/savedNow.ts";

afterEach(() => {
  cleanup();
});

const recoveryCard = (): HTMLElement => screen.getByRole("region", { name: /リカバリーギア/u });
const restRecorded = PATIENT_TONES.safetyLocked.welcomeRestRecorded;

describe("B-12 おかえり画面の「今日は休む」", () => {
  it("records the rest day with the first press and says so at the top of the rest screen", async () => {
    const storage = createIndexedDbStorage({ namespace: "b12-welcome", indexedDB: new IDBFactory() });
    await savePatientState(storage, { ...createEmptyPatientState(1_000), lastVisitAt: 1_000 });

    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={storage}
        syncTransport={createMemorySyncTransport()}
        now={() => 1_000 + WELCOME_BACK_THRESHOLD_MS + 10_000}
      />,
    );
    await waitFor(() => {
      expect(screen.getByRole("heading", { name: /おかえりなさい/u })).toBeDefined();
    });
    fireEvent.click(screen.getByRole("button", { name: "今日は休む" }));

    // 書き終わったら、移った先の先頭で 1 行で伝え、フォーカスもそこへ（押したボタンは消える）
    const notice = await within(recoveryCard()).findByRole("status");
    expect(notice.textContent).toBe(restRecorded);
    expect(restRecorded.startsWith("休む日として記録しました。")).toBe(true);
    // すぐ下の「今日は休む日です。…画面を閉じて大丈夫です。」を、知らせでもう一度言わない（B-4 の繰り返しを減らす）
    expect(within(recoveryCard()).getByText(PATIENT_TONES.safetyLocked.recoveryIntro)).toBeDefined();
    expect(restRecorded).not.toMatch(/画面を閉じ/u);
    await waitFor(() => {
      expect(document.activeElement).toBe(notice);
    });
    // もう記録したので、記録のボタンとメモ欄は出さない（押し直して二重にしない）
    expect(within(recoveryCard()).queryByRole("button", { name: /今日は休む（回復セッション完了）/u })).toBeNull();
    expect(within(recoveryCard()).queryByLabelText(/ひとことメモ/u)).toBeNull();
    // 支援先への 1 手は残る
    expect(within(recoveryCard()).getByRole("button", { name: "つらいときは支援先へ" })).toBeDefined();

    // 棚の「休んだ記録」が 1 回になっている
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    const stat = screen.getByText("回復セッション（休んだ記録）").closest(".shelf-stat");
    expect(stat?.textContent).toContain("1 回");
    storage.close();
  });
});

describe("B-12 リカバリーギアの「今日は休む（回復セッション完了）」", () => {
  it("records once, moves focus to the message and does not offer the same button again", async () => {
    let latest: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      latest = next;
      return savedNow();
    });
    render(
      <StudioSpace
        state={latest}
        toneCopy={PATIENT_TONES.tones.friendly}
        safetyCopy={PATIENT_TONES.safetyLocked}
        initialGear="recovery"
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );
    fireEvent.change(within(recoveryCard()).getByLabelText(/ひとことメモ/u), { target: { value: "早めに横になる" } });
    fireEvent.click(within(recoveryCard()).getByRole("button", { name: /今日は休む（回復セッション完了）/u }));

    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(latest.recoveryRecords.map((rec) => rec.note)).toEqual(["早めに横になる"]);
    // 「記録しました」は書き終わってから出る
    const notice = await within(recoveryCard()).findByRole("status");
    expect(notice.textContent).toBe(PATIENT_TONES.safetyLocked.recoveryCompleteMessage);
    await waitFor(() => {
      expect(document.activeElement).toBe(notice);
    });
    expect(within(recoveryCard()).queryByRole("button", { name: /今日は休む（回復セッション完了）/u })).toBeNull();
  });
});

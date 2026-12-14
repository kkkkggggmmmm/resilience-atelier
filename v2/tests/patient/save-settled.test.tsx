// @vitest-environment jsdom
// 保存の知らせ（「控えました ✓」「ポケットへ残しました。」「休む日として記録しました。」など）は、
// 端末への書き込みが終わってから出す。書き込めなかったときは、押した場所のすぐ近くで、保存していないことを伝える。
// 危機語を含む一文の支援先の案内だけは、保存を待たずにすぐ出す（安全の案内を保存の都合で遅らせない）。
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage, type StorageAdapter, type StorageFailure } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import { MyContactsCard } from "../../src/patient/contacts/MyContactsCard.tsx";
import { SaveNotice } from "../../src/patient/pocket/SaveNotice.tsx";
import type { PatientSpace } from "../../src/patient/model/types.ts";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import {
  createEmptyPatientState,
  readStoredPatientState,
  savePatientState,
  upsertPocketItem,
} from "../../src/patient/store/patientStore.ts";
import { NOT_SAVED_MESSAGES } from "../../src/patient/store/saveOutcome.ts";
import { WELCOME_BACK_THRESHOLD_MS } from "../../src/patient/studio/welcomeBack.ts";
import { err } from "../../src/shared/result.ts";
import { SupportScreen } from "../../src/shell/SupportScreen.tsx";

afterEach(() => {
  cleanup();
});

/** 書き込み（set）や読み込み（get）を止めておいたり、書き込みを失敗させたりできる保存先。 */
function controllableStorage(namespace: string) {
  const inner = createIndexedDbStorage({ namespace, indexedDB: new IDBFactory() });
  let held = false;
  let readsHeld = false;
  let failure: StorageFailure | undefined;
  let finishedWrites = 0;
  const waiting: (() => void)[] = [];
  const waitingReads: (() => void)[] = [];
  const adapter: StorageAdapter = {
    get: async (key) => {
      if (readsHeld) {
        await new Promise<void>((resume) => {
          waitingReads.push(resume);
        });
      }
      return inner.get(key);
    },
    set: async (key, value) => {
      if (held) {
        await new Promise<void>((resume) => {
          waiting.push(resume);
        });
      }
      const result = failure === undefined ? await inner.set(key, value) : err(failure);
      finishedWrites += 1;
      return result;
    },
    remove: (key) => inner.remove(key),
    clear: () => inner.clear(),
    keys: () => inner.keys(),
    close: () => {
      inner.close();
    },
  };
  return {
    adapter,
    inner,
    /** 開いた直後の読み込みと、その書き込みが終わるまで待つ */
    loaded: async (): Promise<void> => {
      await waitFor(() => {
        expect(finishedWrites).toBeGreaterThanOrEqual(1);
      });
    },
    hold: (): void => {
      held = true;
    },
    /** 止めた書き込みが、本当に途中で止まっているところまで来たか */
    writeIsWaiting: async (): Promise<void> => {
      await waitFor(() => {
        expect(waiting.length).toBeGreaterThan(0);
      });
    },
    release: (): void => {
      held = false;
      for (const resume of waiting.splice(0)) {
        resume();
      }
    },
    fail: (next: StorageFailure): void => {
      failure = next;
    },
    /** 開いた直後の読み込みを止めておく（描く前に呼ぶ） */
    holdReads: (): void => {
      readsHeld = true;
    },
    readIsWaiting: async (): Promise<void> => {
      await waitFor(() => {
        expect(waitingReads.length).toBeGreaterThan(0);
      });
    },
    releaseReads: (): void => {
      readsHeld = false;
      for (const resume of waitingReads.splice(0)) {
        resume();
      }
    },
  };
}

/** アプリと同じように、開いている空間と教材を覚えておく（アドレス欄の代わり） */
function RoutedWorkspace({ storage, now }: { readonly storage: StorageAdapter; readonly now: number }) {
  const [route, setRoute] = useState<{ readonly space: PatientSpace; readonly moduleId: string | undefined }>({
    space: "pocket",
    moduleId: undefined,
  });
  return (
    <PatientWorkspace
      headingRef={{ current: null }}
      onOpenSupport={vi.fn()}
      storage={storage}
      syncTransport={createMemorySyncTransport()}
      now={() => now}
      routeSpace={route.space}
      {...(route.moduleId === undefined ? {} : { routeModuleId: route.moduleId })}
      onRouteChange={(space, moduleId) => {
        setRoute({ space, moduleId });
      }}
    />
  );
}

function renderWorkspace(storage: StorageAdapter, now = 10_000) {
  return render(<RoutedWorkspace storage={storage} now={now} />);
}

const clinicForm = (): HTMLElement => {
  const form = screen.getByLabelText("診察で見せる一文").closest("form");
  if (form === null) throw new Error("missing clinic line form");
  return form;
};

const typeClinicLine = (text: string): void => {
  fireEvent.change(screen.getByLabelText("診察で見せる一文"), { target: { value: text } });
  fireEvent.click(within(clinicForm()).getByRole("button", { name: "この一文を控える" }));
};

describe("診察で見せる一行：「控えました ✓」は書き込みのあと", () => {
  it("does not say 控えました while the line is still being written, and says it once the write is done", async () => {
    const gate = controllableStorage("settle-clinic");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    gate.hold();
    typeClinicLine("眠気について相談したいです。");
    await gate.writeIsWaiting();
    expect(within(clinicForm()).queryByRole("button", { name: "控えました ✓" })).toBeNull();
    expect(screen.queryByText("「診察で見せる一行」を端末内に控えました。")).toBeNull();

    gate.release();
    expect(await within(clinicForm()).findByRole("button", { name: "控えました ✓" })).toBeDefined();
    expect(screen.getByText("「診察で見せる一行」を端末内に控えました。")).toBeDefined();
    const stored = await readStoredPatientState(gate.inner, 20_000);
    expect(stored.ok ? stored.value?.clinicLine?.text : undefined).toBe("眠気について相談したいです。");
  });

  it("says, next to the button, that the line was not saved when the device is full", async () => {
    const gate = controllableStorage("settle-clinic-full");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    gate.fail("quota_exceeded");
    typeClinicLine("眠気について相談したいです。");
    await waitFor(() => {
      expect(within(clinicForm()).getByRole("alert").textContent).toBe(NOT_SAVED_MESSAGES.storage_full);
    });
    expect(within(clinicForm()).queryByRole("button", { name: "控えました ✓" })).toBeNull();
    expect(screen.queryByText("「診察で見せる一行」を端末内に控えました。")).toBeNull();
    // 同じ文を、ページ上の帯にもう一度出さない（目で見ても、読み上げでも 1 回だけ）
    expect(screen.getAllByText(NOT_SAVED_MESSAGES.storage_full)).toHaveLength(1);
  });

  it("says it did not save when another tab changed the records first (and does not overwrite them)", async () => {
    const gate = controllableStorage("settle-clinic-stale");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    // 別のタブが先に書いた
    const otherTab = upsertPocketItem(
      createEmptyPatientState(1_000),
      { origin: "own", ifCondition: "別のタブで", thenAction: "先に残した一手", pinnedInPocket: true },
      11_000,
    );
    await savePatientState(gate.inner, otherTab);

    typeClinicLine("眠気について相談したいです。");
    await waitFor(() => {
      expect(within(clinicForm()).getByRole("alert").textContent).toBe(NOT_SAVED_MESSAGES.reloaded);
    });
    expect(within(clinicForm()).queryByRole("button", { name: "控えました ✓" })).toBeNull();
    // 上の知らせは、なぜ読み込み直したか（別のタブ）だけを言う。「もう一度」は押した場所の近くで 1 回だけ
    expect(screen.getByText(/上書きせずに、最新の記録を読み込みました/u)).toBeDefined();
    expect(screen.queryByText(/いまの操作は保存していないので/u)).toBeNull();
    const stored = await readStoredPatientState(gate.inner, 20_000);
    expect(stored.ok ? stored.value?.pocketItems.map((item) => item.thenAction) : undefined).toEqual(["先に残した一手"]);
    expect(stored.ok ? stored.value?.clinicLine : "unread").toBeUndefined();
  });
});

describe("ポケット・教材ページ・棚：「残しました」は書き込みのあと", () => {
  it("pocket starter line: 「ポケットへ残しました。」 only after the write", async () => {
    const gate = controllableStorage("settle-starter");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    gate.hold();
    fireEvent.click(screen.getAllByRole("button", { name: "ポケットへ残す" })[0] as HTMLElement);
    await gate.writeIsWaiting();
    expect(screen.queryByText("ポケットへ残しました。")).toBeNull();

    gate.release();
    expect(await screen.findByText("ポケットへ残しました。")).toBeDefined();
  });

  it("pocket starter line: a press made before the records finished loading is not saved, and the screen says so (not silently dropped)", async () => {
    const gate = controllableStorage("settle-early");
    gate.holdReads();
    renderWorkspace(gate.adapter);
    await gate.readIsWaiting();

    // 端末の記録を読み終える前に押す（読み込んだ記録で画面を入れ替えるので、この操作は書かない）
    fireEvent.click(screen.getAllByRole("button", { name: "ポケットへ残す" })[0] as HTMLElement);
    gate.releaseReads();
    await waitFor(() => {
      expect(screen.getAllByRole("status").some((el) => el.textContent.includes(NOT_SAVED_MESSAGES.reloaded))).toBe(true);
    });
    expect(screen.queryByText("ポケットへ残しました。")).toBeNull();
    // もう一度押せば残る
    fireEvent.click(screen.getAllByRole("button", { name: "ポケットへ残す" })[0] as HTMLElement);
    expect(await screen.findByText("ポケットへ残しました。")).toBeDefined();
  });

  it("pocket starter line: says it was not saved when the write fails", async () => {
    const gate = controllableStorage("settle-starter-fail");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    gate.fail("unavailable");
    fireEvent.click(screen.getAllByRole("button", { name: "ポケットへ残す" })[0] as HTMLElement);
    // 押した結果を出す場所（ポケットの知らせ）に、保存していないことを出す
    await waitFor(() => {
      expect(screen.getAllByRole("status").some((el) => el.textContent.includes(NOT_SAVED_MESSAGES.write_failed))).toBe(true);
    });
    expect(screen.queryByText("ポケットへ残しました。")).toBeNull();
    // 押した場所の知らせだけに出し、ページ上の帯には重ねない
    expect(screen.getAllByText(NOT_SAVED_MESSAGES.write_failed)).toHaveLength(1);
    // 済んだ知らせと同じ見た目にしない（失敗の見た目で出す）
    expect(screen.getByText(NOT_SAVED_MESSAGES.write_failed).closest(".pocket-toast")?.classList.contains("patient-status--problem")).toBe(true);
  });

  it("a change with no words of its own nearby (この支えを消す) still says, in the page-wide band, that it was not saved", async () => {
    const gate = controllableStorage("settle-band");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    fireEvent.change(screen.getByLabelText(/支えの名前/u), { target: { value: "好きな曲の一番だけ聴く" } });
    fireEvent.change(screen.getByLabelText(/いつ・どんなときに助かるか/u), { target: { value: "夕方に頭がいっぱいなとき" } });
    fireEvent.click(screen.getByRole("button", { name: /支えを追加する/u }));
    // 追加の書き込みが終わってから、書き込みを失敗させる
    expect(await screen.findByText("「私を支えるもの」を端末内に保存しました（外部へは送りません）。")).toBeDefined();
    const remove = screen.getByRole("button", { name: "この支えを消す" });

    gate.fail("quota_exceeded");
    fireEvent.click(remove);
    await waitFor(() => {
      expect(screen.getAllByText(NOT_SAVED_MESSAGES.storage_full)).toHaveLength(1);
    });
    expect(screen.getByText(NOT_SAVED_MESSAGES.storage_full).getAttribute("role")).toBe("alert");
  });

  it("a change with no words of its own nearby says in the top notice that it was not saved when another tab changed the records first", async () => {
    const gate = controllableStorage("settle-band-stale");
    renderWorkspace(gate.adapter);
    await gate.loaded();

    fireEvent.change(screen.getByLabelText(/支えの名前/u), { target: { value: "好きな曲の一番だけ聴く" } });
    fireEvent.change(screen.getByLabelText(/いつ・どんなときに助かるか/u), { target: { value: "夕方に頭がいっぱいなとき" } });
    fireEvent.click(screen.getByRole("button", { name: /支えを追加する/u }));
    expect(await screen.findByText("「私を支えるもの」を端末内に保存しました（外部へは送りません）。")).toBeDefined();

    // 別のタブが先に書いた
    const otherTab = upsertPocketItem(
      createEmptyPatientState(1_000),
      { origin: "own", ifCondition: "別のタブで", thenAction: "先に残した一手", pinnedInPocket: true },
      11_000,
    );
    await savePatientState(gate.inner, otherTab);

    fireEvent.click(screen.getByRole("button", { name: "この支えを消す" }));
    expect(await screen.findByText(/上書きせずに、最新の記録を読み込みました。いまの操作は保存していないので、もう一度お願いします。/u)).toBeDefined();
  });

  it("lesson page lines, rephrase box and condition mix: the 「残しました」 words wait for the write", async () => {
    const gate = controllableStorage("settle-lesson");
    renderWorkspace(gate.adapter);
    await gate.loaded();
    fireEvent.click(screen.getByRole("button", { name: /2\. 今日のスタジオ/u }));
    fireEvent.click(await screen.findByRole("button", { name: /返事は、確かめてからでいい/u }));
    const linesCard = (): HTMLElement => {
      const card = screen.getByRole("heading", { name: "2. 手元に残せる一文" }).closest("section");
      if (card === null) throw new Error("missing lines card");
      return card;
    };

    // 2. 手元に残せる一文
    gate.hold();
    fireEvent.click(within(linesCard()).getAllByRole("button", { name: "ポケットへ残す" })[0] as HTMLElement);
    await gate.writeIsWaiting();
    expect(within(linesCard()).getByRole("status").textContent).toBe("");
    gate.release();
    await waitFor(() => {
      expect(within(linesCard()).getByRole("status").textContent).toBe("ポケットへ残しました。");
    });

    // 言い換えの欄の「送信せずこのままポケットへ保存」（危機語を含む一文）
    gate.hold();
    fireEvent.change(screen.getByLabelText(/言い換えたい一文/u), { target: { value: "生きるのに疲れた" } });
    fireEvent.click(screen.getByRole("button", { name: /送信せずこのままポケットへ保存/u }));
    await gate.writeIsWaiting();
    // 支援先の案内は、保存を待たずにすぐ出す
    const crisisCard = screen.getByText(/身の安全に関わる言葉が入っています/u).closest(".crisis-stop-card");
    if (!(crisisCard instanceof HTMLElement)) throw new Error("missing support card for a crisis sentence");
    expect(within(crisisCard).getByRole("button", { name: /支援先を開く/u })).toBeDefined();
    // 「保存しました」「保存済み」は、まだ言わない
    expect(screen.queryByText("ポケットへ保存しました")).toBeNull();
    expect(screen.queryByRole("button", { name: /ポケットへ保存済み/u })).toBeNull();
    gate.release();
    expect(await screen.findByText("ポケットへ保存しました")).toBeDefined();
    expect(screen.getByRole("button", { name: /ポケットへ保存済み/u })).toBeDefined();

    // 条件ミックスの「ポケットへ持ち帰る」
    const mixRegion = screen.getByRole("region", { name: /条件ミックス/u });
    fireEvent.click(within(mixRegion).getByRole("button", { name: /電話・通話の場面/u }));
    gate.hold();
    fireEvent.click(within(mixRegion).getByRole("button", { name: "この条件の If-Then をポケットへ持ち帰る" }));
    await gate.writeIsWaiting();
    expect(within(mixRegion).queryByRole("button", { name: "ポケットへ持ち帰りました" })).toBeNull();
    expect(screen.queryByText("条件ミックスの If-Then をポケットへ持ち帰りました。")).toBeNull();
    gate.release();
    expect(await within(mixRegion).findByRole("button", { name: "ポケットへ持ち帰りました" })).toBeDefined();
    expect(screen.getByText("条件ミックスの If-Then をポケットへ持ち帰りました。")).toBeDefined();
  });

  it("shelf: 「棚へしまいました」 only after the write", async () => {
    const gate = controllableStorage("settle-shelf");
    const seeded = upsertPocketItem(
      createEmptyPatientState(1_000),
      { origin: "own", ifCondition: "急に頼まれたら", thenAction: "一度持ち帰る", pinnedInPocket: true },
      2_000,
    );
    await savePatientState(gate.inner, seeded);
    renderWorkspace(gate.adapter);
    await gate.loaded();
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));

    gate.hold();
    fireEvent.click(await screen.findByRole("button", { name: "棚へしまう" }));
    await gate.writeIsWaiting();
    expect(screen.queryByText("棚へしまいました（消えていません）。")).toBeNull();
    gate.release();
    expect(await screen.findByText("棚へしまいました（消えていません）。")).toBeDefined();
  });
});

describe("休む記録：「記録しました」は書き込みのあと", () => {
  const recoveryCard = (): HTMLElement => screen.getByRole("region", { name: /リカバリーギア/u });
  const restRecorded = PATIENT_TONES.safetyLocked.welcomeRestRecorded;
  const longAgo = { ...createEmptyPatientState(1_000), lastVisitAt: 1_000 };
  const later = 1_000 + WELCOME_BACK_THRESHOLD_MS + 10_000;

  it("welcome back 「今日は休む」: says 記録しました only after the write, and does not offer a second press meanwhile", async () => {
    const gate = controllableStorage("settle-welcome");
    await savePatientState(gate.inner, longAgo);
    renderWorkspace(gate.adapter, later);
    await gate.loaded();

    gate.hold();
    fireEvent.click(await screen.findByRole("button", { name: "今日は休む" }));
    await gate.writeIsWaiting();
    expect(within(recoveryCard()).queryByText(restRecorded)).toBeNull();
    // 書いている途中に、もう一度押して二重にしない
    expect(within(recoveryCard()).queryByRole("button", { name: /今日は休む（回復セッション完了）/u })).toBeNull();

    gate.release();
    await waitFor(() => {
      expect(within(recoveryCard()).getByRole("status").textContent).toBe(restRecorded);
    });
    await waitFor(() => {
      expect(document.activeElement).toBe(within(recoveryCard()).getByRole("status"));
    });
  });

  it("welcome back 「今日は休む」: says it was not recorded when the write fails, and offers the button again", async () => {
    const gate = controllableStorage("settle-welcome-fail");
    await savePatientState(gate.inner, longAgo);
    renderWorkspace(gate.adapter, later);
    await gate.loaded();

    gate.fail("unavailable");
    fireEvent.click(await screen.findByRole("button", { name: "今日は休む" }));
    await waitFor(() => {
      expect(within(recoveryCard()).getByRole("alert").textContent).toBe(NOT_SAVED_MESSAGES.write_failed);
    });
    expect(within(recoveryCard()).queryByText(restRecorded)).toBeNull();
    expect(within(recoveryCard()).getByRole("button", { name: /今日は休む（回復セッション完了）/u })).toBeDefined();
  });

  it("rest gear button: 「記録しました」 only after the write; on failure the button stays", async () => {
    const gate = controllableStorage("settle-rest-gear");
    renderWorkspace(gate.adapter);
    await gate.loaded();
    fireEvent.click(screen.getByRole("button", { name: /2\. 今日のスタジオ/u }));
    fireEvent.click(await screen.findByRole("button", { name: /リカバリーギア/u }));
    const recordButton = (): HTMLElement =>
      within(recoveryCard()).getByRole("button", { name: /今日は休む（回復セッション完了）/u });

    gate.fail("quota_exceeded");
    fireEvent.click(recordButton());
    await waitFor(() => {
      expect(within(recoveryCard()).getByRole("alert").textContent).toBe(NOT_SAVED_MESSAGES.storage_full);
    });
    expect(within(recoveryCard()).queryByText(PATIENT_TONES.safetyLocked.recoveryCompleteMessage)).toBeNull();
    expect(recordButton()).toBeDefined();
  });
});

describe("自分の連絡先：「控えました」は書き込みのあと", () => {
  it("does not say 控えました while the contact is still being written", async () => {
    const gate = controllableStorage("settle-contacts");
    render(<SupportScreen headingRef={{ current: null }} onBack={vi.fn()} personalContacts={<MyContactsCard storage={gate.adapter} />} />);
    const region = screen.getByRole("region", { name: "自分の連絡先" });
    fireEvent.click(await within(region).findByRole("button", { name: /控える/u }));
    fireEvent.change(within(region).getByLabelText("だれ・どこ"), { target: { value: "家族（姉）" } });
    fireEvent.change(within(region).getByLabelText("電話番号"), { target: { value: "090-0000-0000" } });

    gate.hold();
    fireEvent.click(within(region).getByRole("button", { name: "控える" }));
    await gate.writeIsWaiting();
    expect(within(region).queryByText(/「家族（姉）」を控えました。/u)).toBeNull();
    gate.release();
    expect(await within(region).findByText(/「家族（姉）」を控えました。/u)).toBeDefined();
  });
});

describe("「保存できませんでした」は、済んだ知らせと同じ見た目にしない", () => {
  it("SaveNotice shows a not-saved line in the problem look, and a done line in the usual look", () => {
    const { rerender } = render(<SaveNotice message={NOT_SAVED_MESSAGES.storage_full} />);
    const notice = screen.getByRole("status");
    expect(notice.classList.contains("save-notice--problem")).toBe(true);

    rerender(<SaveNotice message="ポケットへ残しました。" />);
    expect(screen.getByRole("status").classList.contains("save-notice--problem")).toBe(false);
  });
});

// @vitest-environment jsdom
// B-10：押しても反応がない・同じ文が二重に入る・ポケットから黙って棚へ移る、をなくす。
// 3 つの操作それぞれで、起きたことが 1 行で分かること（空の欄を示す／「もうあります」／「棚へしまいました（戻す）」）。
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { IDBFactory } from "fake-indexeddb";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import { createMemorySyncTransport } from "../../src/adapters/syncAdapter.ts";
import type { PatientStateSnapshot } from "../../src/patient/model/types.ts";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import { PatientWorkspace } from "../../src/patient/PatientWorkspace.tsx";
import { PocketSpace } from "../../src/patient/pocket/PocketSpace.tsx";
import { SWAPPED_BACK_MESSAGE } from "../../src/patient/pocket/SaveNotice.tsx";
import {
  createEmptyPatientState,
  savePatientState,
  savePocketItem,
  swapBackIntoPocket,
  togglePocketPinWithReport,
  upsertPocketItem,
} from "../../src/patient/store/patientStore.ts";
import { StudioSpace } from "../../src/patient/studio/StudioSpace.tsx";
import { savedNow } from "../support/savedNow.ts";

afterEach(() => {
  cleanup();
});

const own = (ifCondition: string, thenAction: string) => ({ origin: "own" as const, ifCondition, thenAction, pinnedInPocket: true });

/** 3 件をポケットに留めた状態（古い順に 1・2・3）。 */
const threePinned = (): PatientStateSnapshot => {
  let state = createEmptyPatientState(1_000);
  state = upsertPocketItem(state, own("場面 1", "いちばん古い一手"), 1_001);
  state = upsertPocketItem(state, own("場面 2", "二つ目の一手"), 1_002);
  state = upsertPocketItem(state, own("場面 3", "三つ目の一手"), 1_003);
  return state;
};

describe("B-10 保存の結果を返す（データの側）", () => {
  it("reports an empty input instead of silently doing nothing, and never stores the same line twice", () => {
    const empty = savePocketItem(createEmptyPatientState(1_000), own("  ", "一手"), 2_000);
    expect(empty.outcome).toBe("empty");
    expect(empty.next.pocketItems).toHaveLength(0);

    const first = savePocketItem(createEmptyPatientState(1_000), own("場面", "一手"), 2_000);
    expect(first.outcome).toBe("added");
    const again = savePocketItem(first.next, own(" 場面 ", "一手 "), 3_000);
    expect(again.outcome).toBe("already_saved");
    expect(again.next).toBe(first.next);
    expect(again.next.pocketItems).toHaveLength(1);
  });

  it("brings the shelved copy back to the pocket instead of adding a duplicate", () => {
    const first = savePocketItem(createEmptyPatientState(1_000), own("場面", "一手"), 2_000);
    const id = first.saved?.id ?? "";
    const shelved = togglePocketPinWithReport(first.next, id, 3_000).next;
    expect(shelved.pocketItems[0]?.pinnedInPocket).toBe(false);

    const back = savePocketItem(shelved, own("場面", "一手"), 4_000);
    expect(back.outcome).toBe("back_from_shelf");
    expect(back.next.pocketItems).toHaveLength(1);
    expect(back.next.pocketItems[0]?.pinnedInPocket).toBe(true);
  });

  it("names the line it moved to the shelf at the 4th pin, and can swap it back without losing either line", () => {
    const fourth = savePocketItem(threePinned(), own("場面 4", "新しい一手"), 2_000);
    expect(fourth.outcome).toBe("added");
    expect(fourth.movedToShelf.map((item) => item.thenAction)).toEqual(["いちばん古い一手"]);
    expect(fourth.next.pocketItems).toHaveLength(4);

    const shelvedId = fourth.movedToShelf[0]?.id ?? "";
    const newId = fourth.saved?.id ?? "";
    const swapped = swapBackIntoPocket(fourth.next, shelvedId, newId, 3_000);
    const pinned = swapped.pocketItems.filter((item) => item.pinnedInPocket).map((item) => item.thenAction);
    expect(pinned.sort()).toEqual(["いちばん古い一手", "三つ目の一手", "二つ目の一手"].sort());
    expect(swapped.pocketItems.find((item) => item.id === newId)?.pinnedInPocket).toBe(false);
    expect(swapped.pocketItems).toHaveLength(4);

    // 前提が変わっていたら（もう戻した後など）何もしない
    expect(swapBackIntoPocket(swapped, shelvedId, newId, 4_000)).toBe(swapped);
  });

  it("reports the line moved when a shelved line is pinned back over the limit", () => {
    const fourth = savePocketItem(threePinned(), own("場面 4", "新しい一手"), 2_000);
    const oldest = fourth.movedToShelf[0]?.id ?? "";
    const report = togglePocketPinWithReport(fourth.next, oldest, 3_000);
    expect(report.movedToShelf.map((item) => item.thenAction)).toEqual(["二つ目の一手"]);
  });
});

function PocketHarness({ initial, onState }: { readonly initial: PatientStateSnapshot; readonly onState: (s: PatientStateSnapshot) => void }) {
  const [state, setState] = useState(initial);
  return (
    <PocketSpace
      state={state}
      toneCopy={PATIENT_TONES.tones.friendly}
      onStateChange={(next) => {
        onState(next);
        setState(next);
        return savedNow();
      }}
      onOpenSupport={vi.fn()}
    />
  );
}

describe("B-10 ポケット：自分の If-Then を足す欄", () => {
  const ifBox = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>("もし（場面・条件）");
  const thenBox = (): HTMLInputElement => screen.getByLabelText<HTMLInputElement>("まず（一手）");
  const submit = (): HTMLElement => screen.getByRole("button", { name: "自分の If-Then を保存する" });
  const addForm = (): HTMLElement => {
    const form = submit().closest("form");
    if (form === null) throw new Error("missing add form");
    return form;
  };

  it("points at the empty fields instead of doing nothing, and clears the mark as the person writes", async () => {
    let latest = createEmptyPatientState(1_000);
    render(
      <PocketHarness
        initial={latest}
        onState={(s) => {
          latest = s;
        }}
      />,
    );

    fireEvent.click(submit());
    expect(screen.getByRole("alert").textContent).toBe(
      "「もし（場面・条件）」と「まず（一手）」が、まだ空です。両方を書くと保存できます。",
    );
    expect(ifBox().getAttribute("aria-invalid")).toBe("true");
    expect(thenBox().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(ifBox());
    expect(latest.pocketItems).toHaveLength(0);

    fireEvent.change(ifBox(), { target: { value: "急に頼まれたら" } });
    expect(ifBox().getAttribute("aria-invalid")).toBeNull();
    expect(screen.getByRole("alert").textContent).toBe("「まず（一手）」が、まだ空です。");
    const errorId = thenBox().getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(errorId)?.textContent).toBe("「まず（一手）」が、まだ空です。");

    fireEvent.click(submit());
    expect(document.activeElement).toBe(thenBox());

    fireEvent.change(thenBox(), { target: { value: "一度持ち帰る" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(submit());
    expect(latest.pocketItems).toHaveLength(1);
    // 結果は、書き込みが終わってから、押した場所（この欄）のすぐ下に出る
    await waitFor(() => {
      expect(within(addForm()).getByRole("status").textContent).toBe("自分の If-Then をポケットへ追加しました。");
    });

    // 同じ一文をもう一度：二重には入れず、そう言う
    fireEvent.change(ifBox(), { target: { value: "急に頼まれたら" } });
    fireEvent.change(thenBox(), { target: { value: "一度持ち帰る" } });
    fireEvent.click(submit());
    expect(latest.pocketItems).toHaveLength(1);
    await waitFor(() => {
      expect(within(addForm()).getByRole("status").textContent).toBe(
        "同じ一文が、もうポケットにあります（二重には保存しません）。",
      );
    });
  });

  it("says which line went to the shelf at the 4th line, and the person can put it back", async () => {
    let latest = threePinned();
    render(
      <PocketHarness
        initial={latest}
        onState={(s) => {
          latest = s;
        }}
      />,
    );
    fireEvent.change(ifBox(), { target: { value: "場面 4" } });
    fireEvent.change(thenBox(), { target: { value: "新しい一手" } });
    fireEvent.click(submit());

    const notice = within(addForm()).getByRole("status");
    await waitFor(() => {
      expect(notice.textContent).toContain("自分の If-Then をポケットへ追加しました。");
    });
    expect(notice.textContent).toContain("いちばん古い一文「いちばん古い一手」を棚へしまいました（消えていません）。");

    fireEvent.click(within(notice).getByRole("button", { name: "しまった一文を手元に戻す" }));
    const pinned = latest.pocketItems.filter((item) => item.pinnedInPocket).map((item) => item.thenAction);
    expect(pinned).toContain("いちばん古い一手");
    expect(pinned).not.toContain("新しい一手");
    expect(latest.pocketItems).toHaveLength(4);
    // 押したボタンは消えるので、すぐ上の保存ボタンへ戻る
    expect(document.activeElement).toBe(submit());
    expect(within(addForm()).queryByRole("button", { name: "しまった一文を手元に戻す" })).toBeNull();
    await waitFor(() => {
      expect(within(addForm()).getByRole("status").textContent).toBe(SWAPPED_BACK_MESSAGE);
    });
  });

  it("points at the empty field when editing a line, and keeps the line unchanged", () => {
    let latest = threePinned();
    render(
      <PocketHarness
        initial={latest}
        onState={(s) => {
          latest = s;
        }}
      />,
    );
    fireEvent.click(screen.getAllByRole("button", { name: "言葉を整える" })[0] as HTMLElement);
    const editThen = document.querySelector<HTMLInputElement>("input[id^='edit-then-']");
    if (editThen === null) throw new Error("missing edit field");
    fireEvent.change(editThen, { target: { value: "  " } });
    fireEvent.click(screen.getByRole("button", { name: "この内容で更新する" }));

    expect(screen.getByRole("alert").textContent).toBe("「まず（一手）」が、まだ空です。");
    expect(editThen.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(editThen);
    expect(latest.pocketItems.map((item) => item.thenAction)).toEqual(threePinned().pocketItems.map((item) => item.thenAction));
  });

  it("moves focus to the pocket heading after saving a starter line (the pressed button disappears)", () => {
    render(<PocketHarness initial={createEmptyPatientState(1_000)} onState={vi.fn()} />);
    fireEvent.click(screen.getAllByRole("button", { name: "ポケットへ残す" })[0] as HTMLElement);
    expect(document.activeElement).toBe(screen.getByRole("heading", { name: "If-Then ポケット" }));
  });
});

function StudioHarness({ initial, onState }: { readonly initial: PatientStateSnapshot; readonly onState: (s: PatientStateSnapshot) => void }) {
  const [state, setState] = useState(initial);
  return (
    <StudioSpace
      state={state}
      toneCopy={PATIENT_TONES.tones.friendly}
      safetyCopy={PATIENT_TONES.safetyLocked}
      onStateChange={(next) => {
        onState(next);
        setState(next);
        return savedNow();
      }}
      onOpenSupport={vi.fn()}
      reducedMotionOverride={true}
    />
  );
}

describe("B-10 教材ページの「ポケットへ残す」", () => {
  const openPauseReply = (): void => {
    fireEvent.click(screen.getByRole("button", { name: /返事は、確かめてからでいい/u }));
  };
  const linesCard = (): HTMLElement => {
    const card = screen.getByRole("heading", { name: "2. 手元に残せる一文" }).closest("section");
    if (card === null) throw new Error("missing lines card");
    return card;
  };

  it("shows 「ポケットにあります」 from the real pocket, even after coming back, and does not save twice", async () => {
    let latest = createEmptyPatientState(1_000);
    render(
      <StudioHarness
        initial={latest}
        onState={(s) => {
          latest = s;
        }}
      />,
    );
    openPauseReply();
    const firstButton = (): HTMLElement => within(linesCard()).getAllByRole("button")[0] as HTMLElement;
    expect(firstButton().textContent).toBe("ポケットへ残す");
    fireEvent.click(firstButton());
    expect(firstButton().textContent).toBe("ポケットにあります");
    // 結果は、書き込みが終わってから、一文の一覧のすぐ下に出る
    await waitFor(() => {
      expect(within(linesCard()).getByRole("status").textContent).toBe("ポケットへ残しました。");
    });

    // 一覧へ戻って、もう一度開く
    fireEvent.click(screen.getByRole("button", { name: /棚の一覧へ戻る/u }));
    openPauseReply();
    expect(firstButton().textContent).toBe("ポケットにあります");
    fireEvent.click(firstButton());
    expect(latest.pocketItems).toHaveLength(1);
    await waitFor(() => {
      expect(within(linesCard()).getByRole("status").textContent).toBe(
        "同じ一文が、もうポケットにあります（二重には保存しません）。",
      );
    });
  });

  it("says which line went to the shelf when the pocket is full, and puts it back on request", async () => {
    let latest = threePinned();
    render(
      <StudioHarness
        initial={latest}
        onState={(s) => {
          latest = s;
        }}
      />,
    );
    openPauseReply();
    const firstButton = within(linesCard()).getAllByRole("button")[0] as HTMLElement;
    firstButton.focus();
    fireEvent.click(firstButton);
    const notice = within(linesCard()).getByRole("status");
    await waitFor(() => {
      expect(notice.textContent).toContain("いちばん古い一文「いちばん古い一手」を棚へしまいました（消えていません）。");
    });

    fireEvent.click(within(notice).getByRole("button", { name: "しまった一文を手元に戻す" }));
    const pinned = latest.pocketItems.filter((item) => item.pinnedInPocket).map((item) => item.thenAction);
    expect(pinned).toContain("いちばん古い一手");
    expect(pinned).not.toContain("確認して、午後にお返事します。");
    expect(document.activeElement).toBe(within(linesCard()).getAllByRole("button")[0]);
    await waitFor(() => {
      expect(within(linesCard()).getByRole("status").textContent).toBe(SWAPPED_BACK_MESSAGE);
    });
    // 棚へ移った一文は、ボタンも「ポケットへ残す」に戻る
    expect(within(linesCard()).getAllByRole("button")[0]?.textContent).toBe("ポケットへ残す");
  });

  it("points at the empty sentence box instead of silently ignoring 「このままポケットへ保存」", () => {
    let latest = createEmptyPatientState(1_000);
    render(
      <StudioHarness
        initial={latest}
        onState={(s) => {
          latest = s;
        }}
      />,
    );
    openPauseReply();
    const box = screen.getByLabelText<HTMLInputElement>("言い換えたい一文（200 字以内・1 行）");
    fireEvent.change(box, { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "送信せずこのままポケットへ保存" }));

    expect(screen.getByRole("alert").textContent).toBe("「言い換えたい一文」が、まだ空です。残したい一文を書いてから押してください。");
    expect(box.getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(box);
    expect(latest.pocketItems).toHaveLength(0);

    fireEvent.change(box, { target: { value: "少しだけ時間をください。" } });
    expect(screen.queryByRole("alert")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "送信せずこのままポケットへ保存" }));
    expect(latest.pocketItems).toHaveLength(1);
  });
});

describe("B-10 棚の「ポケットへ戻す」", () => {
  it("says which line went to the shelf when pinning back over the limit", async () => {
    const storage = createIndexedDbStorage({ namespace: "b10-shelf", indexedDB: new IDBFactory() });
    const fourth = savePocketItem(threePinned(), own("場面 4", "新しい一手"), 2_000).next;
    await savePatientState(storage, fourth);

    render(
      <PatientWorkspace
        headingRef={{ current: null }}
        onOpenSupport={vi.fn()}
        storage={storage}
        syncTransport={createMemorySyncTransport()}
        now={() => 10_000}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /3\. アトリエの棚/u }));
    await waitFor(() => {
      expect(screen.getAllByRole("button", { name: "ポケットへ戻す" })).toHaveLength(1);
    });
    fireEvent.click(screen.getByRole("button", { name: "ポケットへ戻す" }));
    expect(await screen.findByText(/いちばん古い一文「二つ目の一手」を棚へしまいました（消えていません）。/u)).toBeDefined();
  });
});

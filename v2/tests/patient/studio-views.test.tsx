// @vitest-environment jsdom
// Task 27 (TDD): Space 2 今日のスタジオ (3 gears, recovery session completion, TIER_3 strict isolation,
// TIER_2 upfront whenNotToUse + alternatives, 4 media slots with reduced-motion/default-muted/crisis stop,
// non-scored Condition Mix).
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PatientStateSnapshot } from "../../src/patient/model/types.ts";
import { PATIENT_TONES } from "../../src/patient/patientData.ts";
import { createEmptyPatientState, saveClinicLine } from "../../src/patient/store/patientStore.ts";
import { StudioSpace } from "../../src/patient/studio/StudioSpace.tsx";
import { savedNow, stateChangeStub } from "../support/savedNow.ts";

afterEach(() => {
  cleanup();
});

describe("StudioSpace (Space 2: 今日のスタジオ)", () => {
  it("isolates TIER_3 modules completely: no practice loop, no condition mix, no media slots, no AI rephrase — only consultation prep and emergency support", () => {
    const state = createEmptyPatientState(1_000);
    const onStateChange = stateChangeStub();
    const onOpenSupport = vi.fn();

    render(
      <StudioSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // Select 治療相談・安全計画 shelf and open mod-med-consult (TIER_3)
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /治療相談・安全計画/u }));
    fireEvent.click(screen.getByRole("button", { name: /薬の迷いは、一文にして主治医へ/u }));

    expect(screen.getByText(/自分で練習したり試したりするためのページではありません/u)).toBeDefined();
    expect(screen.getByRole("heading", { name: /今すぐ危ないとき/u })).toBeDefined();
    expect(screen.getByRole("heading", { name: /いつもの相談・診察で伝える準備/u })).toBeDefined();

    // Must NEVER render condition mix, AI rephrase, video/scene, music, or animation controls
    expect(screen.queryByRole("heading", { name: /条件ミックス/u })).toBeNull();
    expect(screen.queryByLabelText(/言い換えたい一文/u)).toBeNull();
    expect(screen.queryByText(/無音テキスト版/u)).toBeNull();
    expect(screen.queryByText(/3 コマ静止画/u)).toBeNull();

    // 1-tap set to Clinic One-Liner works cleanly
    const setClinicBtns = screen.getAllByRole("button", { name: /診察で見せる一行へセット/u });
    const firstBtn = setClinicBtns[0];
    if (firstBtn === undefined) {
      throw new Error("missing set clinic line button");
    }
    fireEvent.click(firstBtn);
    expect(onStateChange).toHaveBeenCalledTimes(1);
  });

  it("asks before replacing a clinic line you already kept, showing the current line (A-6)", () => {
    const state = saveClinicLine(createEmptyPatientState(1_000), "前に控えた、わたしの一行です。", undefined, 1_001);
    const onStateChange = stateChangeStub();
    render(
      <StudioSpace
        state={state}
        toneCopy={PATIENT_TONES.tones.friendly}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
      />,
    );
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /治療相談・安全計画/u }));
    fireEvent.click(screen.getByRole("button", { name: /薬の迷いは、一文にして主治医へ/u }));

    const setButton = screen.getAllByRole("button", { name: "診察で見せる一行へセット" })[0];
    if (setButton === undefined) {
      throw new Error("missing set clinic line button");
    }
    fireEvent.click(setButton);
    // すぐには置き換えない。いまの一行を見せて確かめる
    expect(onStateChange).not.toHaveBeenCalled();
    const ask = screen.getByRole("group", { name: "診察で見せる一行を、この一文に置き換えますか" });
    expect(ask.textContent).toContain("いま控えている一行：「前に控えた、わたしの一行です。」");
    expect(document.activeElement).toBe(ask);
    fireEvent.click(within(ask).getByRole("button", { name: "やめる（いまの一行を残す）" }));
    expect(onStateChange).not.toHaveBeenCalled();
    expect(screen.getByText("置き換えをやめました。いまの一行はそのままです。")).toBeDefined();

    // 「置き換える」を押したときだけ、新しい一行になる
    fireEvent.click(setButton);
    fireEvent.click(within(screen.getByRole("group", { name: "診察で見せる一行を、この一文に置き換えますか" })).getByRole("button", { name: "置き換える" }));
    expect(onStateChange).toHaveBeenCalledTimes(1);
    const next = onStateChange.mock.calls[0]?.[0];
    expect(next?.clinicLine?.text).not.toBe("前に控えた、わたしの一行です。");
    expect(next?.clinicLine?.text).toBe(setButton.closest("li")?.querySelector(".oneliner-row__text")?.textContent.replace(/^「|」$/gu, ""));
  });

  it("opens every TIER_3 red box with what to do in danger (119・110) and keeps each page's purpose outside the box", () => {
    render(
      <StudioSpace
        state={createEmptyPatientState(1_000)}
        toneCopy={PATIENT_TONES.tones.friendly}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={stateChangeStub()}
        onOpenSupport={vi.fn()}
      />,
    );
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /治療相談・安全計画/u }));

    const tier3Titles = [
      "ひとりで抱えない。連絡先を、すぐ出せる所に",
      "「いつもの落ち込み」と違うときは、早めに診察へ",
      "だるさが続くときは、体の検査も相談する",
      "薬の迷いは、一文にして主治医へ",
    ];
    for (const title of tier3Titles) {
      fireEvent.click(screen.getByRole("button", { name: new RegExp(title, "u") }));
      const box = screen.getByRole("region", { name: PATIENT_TONES.safetyLocked.tier3EmergencyHeading });
      const firstSentence = box.querySelector("p")?.textContent ?? "";
      expect(firstSentence, title).toMatch(/^命や身の安全が危ないときは/u);
      expect(firstSentence, title).toContain("119");
      expect(firstSentence, title).toContain("110");
      expect(box.textContent, title).not.toContain("練習用ではありません");
      // ページの目的の説明は、枠の外の「相談の準備」に残す
      expect(screen.getByRole("region", { name: PATIENT_TONES.safetyLocked.tier3ConsultHeading }).textContent, title).toContain("このページの使い方");
      fireEvent.click(screen.getByRole("button", { name: /棚の一覧へ戻る/u }));
    }
  });

  it("shows upfront whenNotToUse/alternatives for TIER_2, runs non-scored Condition Mix, and stops AI rephrase immediately on crisis words", async () => {
    let currentState: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      currentState = next;
      return savedNow();
    });
    const onOpenSupport = vi.fn();

    render(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.smart}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // Open mod-ask-wish (TIER_2_CONDITIONAL_SKILL)
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /対人・境界/u }));
    fireEvent.click(screen.getByRole("button", { name: /してほしいことを、短く伝える/u }));

    // TIER_2 safety banner upfront
    expect(screen.getByRole("region", { name: /合わない条件・中止してよい条件/u })).toBeDefined();

    // Curated scene slot shows pause prompt & 3-panel still fallback
    expect(screen.getByText(/ここで一時停止/u)).toBeDefined();
    expect(screen.getByText(/コマ 1/u)).toBeDefined();

    // Condition mix (non-scored)
    const mixRegion = screen.getByRole("region", { name: /条件ミックス/u });
    fireEvent.click(within(mixRegion).getByRole("button", { name: /電話・通話の場面/u }));
    expect(mixRegion.textContent).toContain("この条件での強み");
    expect(mixRegion.textContent).toContain("残る負担");
    expect(mixRegion.textContent).toContain("別解");

    // Crisis words in controlled rephrase stop immediately and offer support link
    fireEvent.change(screen.getByLabelText(/言い換えたい一文/u), { target: { value: "もう死にたい。消えたい。" } });
    fireEvent.click(screen.getByRole("checkbox", { name: /この 1 文だけを言い換え確認に使う/u }));
    fireEvent.click(screen.getByRole("button", { name: /言い換え案を見る/u }));

    await waitFor(() => {
      expect(screen.getByRole("alert").textContent).toContain("言い換え機能を止めました");
    });
    fireEvent.click(within(screen.getByRole("alert")).getByRole("button", { name: /支援先を開く/u }));
    expect(onOpenSupport).toHaveBeenCalledTimes(1);
  });

  it("switches to Recovery Gear and records a guilt-free recovery session, and renders default-muted sound + reduced-motion static steps on TIER_1 modules", async () => {
    let currentState: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      currentState = next;
      return savedNow();
    });

    const { rerender } = render(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.calm}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={true}
      />,
    );

    // Open mod-make-rest (TIER_1 with mechanism_anim + generated_music + Sleep アトリエ)
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /身体・睡眠・栄養の土台/u }));
    fireEvent.click(screen.getByRole("button", { name: /疲れきる前に、休みを予定に入れる/u }));

    // Static step diagram under reduced-motion + default-muted sound cue with silent text & external attention fallbacks
    expect(screen.getByRole("list", { name: /静止ステップ図/u })).toBeDefined();
    expect(screen.getByText(/無音テキスト版/u)).toBeDefined();
    expect(screen.getByText(/外の環境へ注意を向ける案/u)).toBeDefined();
    expect(screen.getByText(/Sleep アトリエ/u)).toBeDefined();
    // 開く先がまだない独立アプリは、開けるもののように見せない（B-2）
    expect(screen.getByText("まだ開けません")).toBeDefined();
    expect(screen.getByText("試作です。まだ使えません。")).toBeDefined();

    // Return to Studio list -> switch to Recovery Gear -> complete recovery session
    fireEvent.click(screen.getByRole("button", { name: /棚の一覧へ戻る/u }));
    fireEvent.click(screen.getByRole("button", { name: /リカバリーギア/u }));
    fireEvent.click(screen.getByRole("button", { name: /今日は休む（回復セッション完了）/u }));
    expect(currentState.recoveryRecords).toHaveLength(1);

    rerender(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.calm}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={vi.fn()}
        reducedMotionOverride={true}
      />,
    );
    // 「記録しました」は書き込みが終わってから出る
    await waitFor(() => {
      expect(screen.getByRole("status").textContent).toContain("回復セッションを記録しました");
    });
  });

  it("keeps honest wording (no 監修済み), always offers support under rephrase results, and adds support after saving a crisis sentence as-is", async () => {
    let currentState: PatientStateSnapshot = createEmptyPatientState(1_000);
    const onStateChange = vi.fn((next: PatientStateSnapshot) => {
      currentState = next;
      return savedNow();
    });
    const onOpenSupport = vi.fn();

    render(
      <StudioSpace
        state={currentState}
        toneCopy={PATIENT_TONES.tones.friendly}
        safetyCopy={PATIENT_TONES.safetyLocked}
        onStateChange={onStateChange}
        onOpenSupport={onOpenSupport}
      />,
    );

    // TIER_1 の教材（短編場面と言い換えの両方を持つ）を開く
    const shelfGroup = screen.getByRole("group", { name: /5 つの棚で絞り込み/u });
    fireEvent.click(within(shelfGroup).getByRole("button", { name: /対人・境界/u }));
    fireEvent.click(screen.getByRole("button", { name: /返事は、確かめてからでいい/u }));

    // 外部の AI につながない既定の状態で、用意した言い換えの例を出す
    fireEvent.click(screen.getByRole("checkbox", { name: /この 1 文だけを言い換え確認に使う/u }));
    fireEvent.click(screen.getByRole("button", { name: /言い換え案を見る/u }));
    await waitFor(() => {
      expect(screen.getByText(/あらかじめ用意した言い換えの例を出しています/u)).toBeDefined();
    });

    // 医学レビュー前なので、画面の文にも読み上げ用の名前にも「監修済み」を出さない（A-4）
    const claimsReviewed = /監修済|医学レビュー済/u;
    expect(document.body.textContent).not.toMatch(claimsReviewed);
    for (const element of document.querySelectorAll("[aria-label]")) {
      expect(element.getAttribute("aria-label") ?? "").not.toMatch(claimsReviewed);
    }
    expect(screen.getByRole("region", { name: "短編場面（字幕と 3 コマの静止画つき）" })).toBeDefined();

    // 危機語を拾わなかったときも、結果の下に支援先への 1 行を残す（A-2）
    const supportLine = screen.getByText(/言い換えより先に支援先へ/u).closest(".rephrase-support");
    if (!(supportLine instanceof HTMLElement)) {
      throw new Error("missing support line under rephrase results");
    }
    fireEvent.click(within(supportLine).getByRole("button", { name: "支援先を開く" }));
    expect(onOpenSupport).toHaveBeenCalledTimes(1);

    // 危機語を含む一文も、本人の言葉として保存は止めない。保存のあとに支援先を添える（A-2・D3）
    fireEvent.change(screen.getByLabelText(/言い換えたい一文/u), { target: { value: "生きるのに疲れた" } });
    fireEvent.click(screen.getByRole("button", { name: /送信せずこのままポケットへ保存/u }));
    expect(currentState.pocketItems.some((item) => item.thenAction === "生きるのに疲れた")).toBe(true);
    // 「ポケットへ保存しました」は書き込みが終わってから出る（支援先の案内は保存を待たない）
    const savedNotice = (await screen.findByText("ポケットへ保存しました")).closest('[role="status"]');
    if (!(savedNotice instanceof HTMLElement)) {
      throw new Error("missing support notice after saving a crisis sentence");
    }
    expect(savedNotice.textContent).toContain("119・110");
    fireEvent.click(within(savedNotice).getByRole("button", { name: /支援先を開く/u }));
    expect(onOpenSupport).toHaveBeenCalledTimes(2);

    // 文を書き換えると、添えた案内は閉じる。ふだんの文の保存では出さない
    fireEvent.change(screen.getByLabelText(/言い換えたい一文/u), { target: { value: "確認して、午後にお返事します。" } });
    expect(screen.queryByText("ポケットへ保存しました")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /送信せずこのままポケットへ保存/u }));
    expect(await screen.findByRole("button", { name: /ポケットへ保存済み/u })).toBeDefined();
    expect(screen.queryByText("ポケットへ保存しました")).toBeNull();
  });
});

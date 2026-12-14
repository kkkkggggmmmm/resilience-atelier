/**
 * 空間 2：今日のスタジオ（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節）。
 * - 任意の 3 ギア切替（練習ギア 2〜5 分／整えるギア 30 秒〜1 分／リカバリーギア 10 秒〜）。選ばず棚へ直行も可能。
 * - モジュールを開く／閉じる際にスクロール位置を必ず 0 へ戻し、TIER_2・TIER_3 の冒頭安全案内を確実に先頭表示する。
 * - リカバリーギアでは「今日は休む（回復セッション完了）」を肯定的に記録する（未達成扱いなし）。
 */
import { useEffect, useId, useRef, useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import {
  LEGACY_LIFE_THEMES,
  PATIENT_SHELF_LABELS,
  PATIENT_SHELVES,
  type LegacyLifeTheme,
  type PatientShelf,
  type SharedModule,
} from "../../shared/ontology.ts";
import type { CopyTone, PatientStateSnapshot, SafetyLockedCopy, StudioGear, ToneVariantCopy } from "../model/types.ts";
import { LEGACY_THEME_LABELS, PATIENT_MODULES, PATIENT_TONES, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";
import {
  recordRecoverySession,
  recordTriedMix,
  saveClinicLine,
  savePocketItem,
  swapBackIntoPocket,
  updatePreferences,
} from "../store/patientStore.ts";
import { describeNotSaved, FAILURE_SHOWN_NEAR_ACTION, type RequestSave, type SaveOutcome } from "../store/saveOutcome.ts";
import { ModuleDetailView } from "./ModuleDetailView.tsx";

/** おかえり画面の「今日は休む」で付けた休む記録の書き込み。pending は書いている途中（B-12）。 */
export type WelcomeRestState = "pending" | SaveOutcome;

export interface StudioSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly safetyCopy: SafetyLockedCopy;
  /**
   * この回だけ使うギア（「すこし休む」から来たらリカバリーなど）。
   * 渡さなければ、前回選んだギア（preferences.preferredGear）から始める。どちらもなければ練習ギア（C-8）。
   */
  readonly initialGear?: StudioGear;
  readonly initialShelf?: PatientShelf;
  /**
   * おかえり画面の「今日は休む」から来たとき、その休む記録の書き込み（B-12）。
   * 書き終わったら（saved）先頭で「記録しました」と伝え、書けなかったらそう伝えて、記録のボタンをもう一度出す。
   */
  readonly welcomeRest?: WelcomeRestState;
  readonly controlledModuleId?: string;
  readonly onModuleChange?: (moduleId: string | undefined) => void;
  /** 記録を変える。返す約束（Promise）は、端末への書き込みが終わってから結果を渡す */
  readonly onStateChange: RequestSave;
  readonly onOpenSupport: () => void;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
}

type ShelfFilter = PatientShelf | "all";
type ThemeFilter = LegacyLifeTheme | "all";

const matchesFilters = (mod: SharedModule, shelf: ShelfFilter, theme: ThemeFilter): boolean =>
  (shelf === "all" || mod.patientShelf === shelf) && (theme === "all" || mod.legacyThemes.includes(theme));

const countModules = (shelf: ShelfFilter, theme: ThemeFilter): number =>
  PATIENT_MODULES.filter((mod) => matchesFilters(mod, shelf, theme)).length;

/** 0 件のときに、なぜ 0 件なのかを 1 行で言う（B-8）。 */
const describeEmptyResult = (shelf: ShelfFilter, theme: ThemeFilter): string => {
  if (shelf !== "all" && theme !== "all") {
    return `「${PATIENT_SHELF_LABELS[shelf]}」の棚には、「${LEGACY_THEME_LABELS[theme]}」の教材がまだありません。`;
  }
  if (shelf !== "all") {
    return `「${PATIENT_SHELF_LABELS[shelf]}」の棚には、まだ教材がありません。`;
  }
  if (theme !== "all") {
    return `「${LEGACY_THEME_LABELS[theme]}」の教材は、まだありません。`;
  }
  return "教材はまだありません。";
};

const GEAR_META: readonly { readonly id: StudioGear; readonly title: string; readonly duration: string }[] = [
  { id: "practice", title: "練習ギア", duration: "2〜5 分" },
  { id: "tune", title: "整えるギア", duration: "30 秒〜1 分" },
  { id: "recovery", title: "リカバリーギア", duration: "10 秒〜" },
];

export function StudioSpace({
  state,
  toneCopy,
  safetyCopy,
  initialGear,
  initialShelf,
  welcomeRest,
  controlledModuleId,
  onModuleChange,
  onStateChange,
  onOpenSupport,
  reducedMotionOverride,
  rephraseEndpoint,
  rephraseFetchImpl,
}: StudioSpaceProps) {
  const gearHeadingId = useId();
  const shelfHeadingId = useId();
  const recoveryNoteId = useId();

  // 選んだギアは端末の記録（preferredGear）にも残す。記録の読み込みが画面より後になっても前回のギアで始まるよう、
  // この画面で選び直すまでは記録から決める（C-8）
  const [gearChoice, setGearChoice] = useState<StudioGear | undefined>(initialGear);
  const gear: StudioGear = gearChoice ?? state.preferences.preferredGear ?? "practice";
  const [selectedShelf, setSelectedShelf] = useState<ShelfFilter>(initialShelf ?? "all");
  const [selectedTheme, setSelectedTheme] = useState<ThemeFilter>("all");
  const moduleListRef = useRef<HTMLUListElement>(null);
  const focusFirstResultPending = useRef(false);
  const [activeModuleId, setActiveModuleId] = useState<string | undefined>(controlledModuleId);
  const [recoveryNote, setRecoveryNote] = useState("");
  // 休んだ記録を書き終えたときの知らせと、書けなかったときの知らせ（どちらもカードの先頭に 1 行で出す・B-12）
  const [recoveryDoneMessage, setRecoveryDoneMessage] = useState(welcomeRest === "saved" ? safetyCopy.welcomeRestRecorded : "");
  const [recoveryNotSaved, setRecoveryNotSaved] = useState(
    welcomeRest === undefined || welcomeRest === "pending" || welcomeRest === "saved" ? "" : describeNotSaved(welcomeRest),
  );
  const recoveryDoneRef = useRef<HTMLParagraphElement>(null);
  const recoveryNotSavedRef = useRef<HTMLParagraphElement>(null);
  // 書いている途中にもう一度押して、休んだ記録を二重にしない
  const recordingRestRef = useRef(false);
  const [dismissedNotice, setDismissedNotice] = useState("");

  // 外部ハッシュ・ブラウザ戻る操作と同期
  useEffect(() => {
    if (controlledModuleId !== activeModuleId && onModuleChange !== undefined) {
      setActiveModuleId(controlledModuleId);
    }
  }, [controlledModuleId, activeModuleId, onModuleChange]);

  // 安全上の重要仕様：モジュールを開くときは必ず先頭（y=0）へ戻し、TIER_2・TIER_3 の冒頭案内が隠れないようにする。
  // 閉じて一覧へ戻るときは、いま読んでいた教材のカードへフォーカスを戻し、見える位置へ送る（一覧の先頭からやり直させない・C-3）。
  // 「今日は見送る」で閉じたときは、先頭の知らせが読めるよう先頭へ戻す。
  const previousModuleRef = useRef<string | undefined>(activeModuleId);
  const keepTopOnCloseRef = useRef(false);
  useEffect(() => {
    const closedModuleId = previousModuleRef.current;
    previousModuleRef.current = activeModuleId;
    const keepTop = keepTopOnCloseRef.current;
    keepTopOnCloseRef.current = false;
    const scroller = document.scrollingElement ?? document.documentElement;
    if (activeModuleId === undefined && closedModuleId !== undefined && !keepTop) {
      const card = Array.from(moduleListRef.current?.querySelectorAll<HTMLButtonElement>("button[data-module-id]") ?? []).find(
        (button) => button.dataset.moduleId === closedModuleId,
      );
      if (card !== undefined) {
        card.focus({ preventScroll: true });
        const rect = card.getBoundingClientRect();
        scroller.scrollTop += rect.top - Math.max(0, (window.innerHeight - rect.height) / 2);
        return;
      }
    }
    scroller.scrollTop = 0;
  }, [activeModuleId]);

  // おかえり画面の「今日は休む」の書き込みが終わったら、その結果を先頭の知らせにする
  useEffect(() => {
    if (welcomeRest === undefined || welcomeRest === "pending") {
      return;
    }
    if (welcomeRest === "saved") {
      setRecoveryDoneMessage(safetyCopy.welcomeRestRecorded);
      setRecoveryNotSaved("");
      return;
    }
    setRecoveryNotSaved(describeNotSaved(welcomeRest));
  }, [welcomeRest, safetyCopy.welcomeRestRecorded]);

  // 休んだ記録を書き終えたら、その知らせへフォーカスを移す（押したボタンは消える。おかえり画面から来たときも同じ・B-12）
  useEffect(() => {
    if (recoveryDoneMessage !== "") {
      recoveryDoneRef.current?.focus();
    }
  }, [recoveryDoneMessage]);

  // 書けなかったときも、その知らせへフォーカスを移す（記録のボタンはすぐ下に残す）
  useEffect(() => {
    if (recoveryNotSaved !== "") {
      recoveryNotSavedRef.current?.focus();
    }
  }, [recoveryNotSaved]);

  // 書き終わるまで（おかえり画面から来て書いている途中）は、記録のボタンとメモ欄を出さない（二重に記録しない）
  const showRecordControls = recoveryDoneMessage === "" && welcomeRest !== "pending";

  // 0 件の案内から絞り込みを外したら、押したボタンは消えるので、出てきた最初の教材へフォーカスを移す（B-8）
  useEffect(() => {
    if (!focusFirstResultPending.current) return;
    focusFirstResultPending.current = false;
    moduleListRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
  }, [selectedShelf, selectedTheme]);

  const selectModule = (nextId: string | undefined): void => {
    setActiveModuleId(nextId);
    onModuleChange?.(nextId);
  };

  const activeModule = activeModuleId === undefined ? undefined : PATIENT_MODULES.find((item) => item.id === activeModuleId);

  if (activeModule !== undefined) {
    return (
      <ModuleDetailView
        key={activeModule.id}
        module={activeModule}
        toneCopy={toneCopy}
        safetyCopy={safetyCopy}
        soundOptIn={state.preferences.soundOptIn}
        onToggleSound={(enabled) => {
          void onStateChange(updatePreferences(state, { soundOptIn: enabled }));
        }}
        onSaveToPocket={(ifCondition, thenAction, settingTag, sourceModuleId) => {
          const result = savePocketItem(state, {
            origin: "module_derived",
            sourceModuleId,
            ifCondition,
            thenAction,
            ...(settingTag === undefined ? {} : { settingTag }),
            pinnedInPocket: true,
          });
          return onStateChange(result.next, FAILURE_SHOWN_NEAR_ACTION).then((outcome) => ({ report: result, outcome }));
        }}
        pocketItems={state.pocketItems}
        onReturnShelvedToPocket={(swap) => onStateChange(swapBackIntoPocket(state, swap.shelvedId, swap.newId), FAILURE_SHOWN_NEAR_ACTION)}
        onSetClinicLine={(line, contextNote) => onStateChange(saveClinicLine(state, line, contextNote), FAILURE_SHOWN_NEAR_ACTION)}
        currentClinicLine={state.clinicLine?.text}
        onRecordTriedMix={(moduleId, conditionId) => {
          void onStateChange(recordTriedMix(state, moduleId, conditionId));
        }}
        onBack={() => {
          selectModule(undefined);
        }}
        onDismissModule={() => {
          setDismissedNotice("今日は見送ることにしました。無理に使わず、また必要なときに開けます。");
          keepTopOnCloseRef.current = true;
          selectModule(undefined);
        }}
        onOpenSupport={onOpenSupport}
        {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
        rephraseEndpoint={rephraseEndpoint}
        {...(rephraseFetchImpl === undefined ? {} : { rephraseFetchImpl })}
      />
    );
  }

  const filteredModules = PATIENT_MODULES.filter((mod) => matchesFilters(mod, selectedShelf, selectedTheme));

  return (
    <div className="patient-space">
      {dismissedNotice !== "" ? (
        <p className="patient-status patient-status--notice" role="status">
          {dismissedNotice}
        </p>
      ) : null}

      <section className="patient-section" aria-labelledby={gearHeadingId}>
        <div className="section-head">
          <h2 id={gearHeadingId}>今日のギア（任意・選ばず下の棚から開いても構いません）</h2>
          <p className="patient-note">{toneCopy.studioIntro}</p>
        </div>

        <div className="gear-bar" role="group" aria-label="今日のギア切替">
          {GEAR_META.map((item) => {
            const active = gear === item.id;
            return (
              <button
                key={item.id}
                type="button"
                className={active ? "gear-btn is-active" : "gear-btn"}
                aria-pressed={active}
                onClick={() => {
                  setGearChoice(item.id);
                  setDismissedNotice("");
                  void onStateChange(updatePreferences(state, { preferredGear: item.id }));
                }}
              >
                <span className="gear-btn__title">{item.title}</span>
                <span className="gear-btn__duration">{item.duration}</span>
              </button>
            );
          })}
        </div>
      </section>

      {gear === "recovery" ? (
        <section className="patient-card recovery-card" aria-label="リカバリーギア（休養セッション）">
          <h3>リカバリーギア（10 秒〜）</h3>
          {/* 記録したことは、カードの先頭で 1 行で伝える。記録は 1 回で済むので、記録のボタンとメモ欄は下げる（B-12） */}
          {recoveryDoneMessage !== "" ? (
            <p ref={recoveryDoneRef} tabIndex={-1} className="patient-status patient-status--notice recovery-done" role="status">
              {recoveryDoneMessage}
            </p>
          ) : null}
          {recoveryDoneMessage === "" && recoveryNotSaved !== "" ? (
            <p ref={recoveryNotSavedRef} tabIndex={-1} className="patient-error" role="alert">
              {recoveryNotSaved}
            </p>
          ) : null}
          <p>{safetyCopy.recoveryIntro}</p>

          <div className="sound-alternatives">
            <p>
              <strong>無音のひと呼吸：</strong>吐く息を少しだけ長めに 2 回だけ続け、肩の力を抜きます。
            </p>
            <p>
              <strong>外の環境へ注意を向ける案：</strong>呼吸に意識を向けると苦しいときは、窓の外の空や部屋にある静かな物を 1 つ眺めます。
            </p>
          </div>

          {state.personalResources.length > 0 ? (
            <div className="recovery-resources">
              <h4>登録している「私を支えるもの」</h4>
              <ul className="patient-bullets">
                {state.personalResources.map((res) => (
                  <li key={res.id}>
                    <strong>{res.title}</strong>（{PERSONAL_RESOURCE_KIND_LABELS[res.kind]}）— {res.whenUseful}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {showRecordControls ? (
            <div className="patient-field">
              <label htmlFor={recoveryNoteId}>ひとことメモ（任意・空でも構いません）</label>
              <input
                id={recoveryNoteId}
                type="text"
                maxLength={80}
                value={recoveryNote}
                placeholder="例：今日はここで閉じて早めに横になる"
                onChange={(event) => {
                  setRecoveryNote(event.target.value);
                }}
              />
            </div>
          ) : null}

          <div className="patient-btn-row">
            {showRecordControls ? (
              <button
                type="button"
                className="patient-btn patient-btn--primary"
                onClick={() => {
                  if (recordingRestRef.current) {
                    return;
                  }
                  recordingRestRef.current = true;
                  // 「記録しました」は書き終わってから出す。書けなかったら、メモを残したままそう伝える
                  void onStateChange(recordRecoverySession(state, recoveryNote), FAILURE_SHOWN_NEAR_ACTION).then((outcome) => {
                    recordingRestRef.current = false;
                    if (outcome !== "saved") {
                      setRecoveryNotSaved(describeNotSaved(outcome));
                      return;
                    }
                    setRecoveryNote("");
                    setRecoveryNotSaved("");
                    setRecoveryDoneMessage(safetyCopy.recoveryCompleteMessage);
                  });
                }}
              >
                今日は休む（回復セッション完了）
              </button>
            ) : null}
            <button type="button" className="patient-btn patient-btn--urgent-outline" onClick={onOpenSupport}>
              つらいときは支援先へ
            </button>
          </div>
        </section>
      ) : null}

      {gear === "tune" ? (
        <section className="patient-card" aria-label="整えるギア（30 秒〜1 分）">
          <h3>整えるギア（30 秒〜1 分）</h3>
          <p className="patient-note">{toneCopy.tuneGearHint}</p>

          <div className="tune-tone-picker">
            <h4>語り口（好みで選べます）</h4>
            <p className="patient-note">
              ※治療の相談・休むための画面・緊急の案内は、いつも同じ落ち着いた言い方のままです。
            </p>
            <div className="patient-chip-row" role="group" aria-label="語り口のトーン">
              {(["friendly", "smart", "calm"] as readonly CopyTone[]).map((toneKey) => {
                const active = state.preferences.tone === toneKey;
                return (
                  <button
                    key={toneKey}
                    type="button"
                    className={active ? "patient-pill is-active" : "patient-pill"}
                    aria-pressed={active}
                    onClick={() => {
                      void onStateChange(updatePreferences(state, { tone: toneKey }));
                    }}
                  >
                    {PATIENT_TONES.tones[toneKey].label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="tune-quick-list">
            <h4>手元の If-Then を 30 秒で見直す</h4>
            {state.pocketItems.filter((i) => i.pinnedInPocket).length > 0 ? (
              <ul className="patient-bullets">
                {state.pocketItems
                  .filter((i) => i.pinnedInPocket)
                  .map((item) => (
                    <li key={item.id}>
                      もし「{item.ifCondition}」→ まず「{item.thenAction}」
                    </li>
                  ))}
              </ul>
            ) : (
              <p className="patient-note">ポケットにまだ登録がありません。「今すぐポケット」または下の棚から 1 文選べます。</p>
            )}
          </div>
        </section>
      ) : null}

      {gear !== "recovery" ? (
        <section className="patient-section" aria-labelledby={shelfHeadingId}>
          <div className="section-head">
            <h2 id={shelfHeadingId}>5 つの生活領域棚から選ぶ</h2>
            <p className="patient-note">{toneCopy.practiceGearHint}</p>
          </div>

          <div className="patient-chip-row" role="group" aria-label="5 つの棚で絞り込み">
            <button
              type="button"
              className={selectedShelf === "all" ? "patient-pill is-active" : "patient-pill"}
              aria-pressed={selectedShelf === "all"}
              onClick={() => {
                setSelectedShelf("all");
              }}
            >
              すべて（{countModules("all", selectedTheme)}）
            </button>
            {PATIENT_SHELVES.map((shelf) => {
              // 件数は、いま選んでいるテーマと組み合わせたときの数。0 件になる棚は、押す前から薄く見せる（B-8）
              const count = countModules(shelf, selectedTheme);
              const active = selectedShelf === shelf;
              return (
                <button
                  key={shelf}
                  type="button"
                  className={active ? "patient-pill is-active" : count === 0 ? "patient-pill is-empty" : "patient-pill"}
                  aria-pressed={active}
                  onClick={() => {
                    setSelectedShelf(shelf);
                  }}
                >
                  {PATIENT_SHELF_LABELS[shelf]}（{count}）
                </button>
              );
            })}
          </div>

          <details className="patient-details">
            <summary>
              {selectedTheme === "all"
                ? "8 つの生活テーマ索引で絞り込む（任意）"
                : `8 つの生活テーマ索引で絞り込む（いま：${LEGACY_THEME_LABELS[selectedTheme]}）`}
            </summary>
            <div className="patient-chip-row" role="group" aria-label="8 生活テーマ索引">
              <button
                type="button"
                className={selectedTheme === "all" ? "patient-pill is-active" : "patient-pill"}
                aria-pressed={selectedTheme === "all"}
                onClick={() => {
                  setSelectedTheme("all");
                }}
              >
                テーマ指定なし
              </button>
              {LEGACY_LIFE_THEMES.map((theme) => {
                const active = selectedTheme === theme;
                const count = countModules(selectedShelf, theme);
                return (
                  <button
                    key={theme}
                    type="button"
                    className={active ? "patient-pill is-active" : count === 0 ? "patient-pill is-empty" : "patient-pill"}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedTheme(theme);
                    }}
                  >
                    {LEGACY_THEME_LABELS[theme]}（{count}）
                  </button>
                );
              })}
            </div>
          </details>

          {/* 件数の読み上げ（画面には出さない）。絞り込みを押すたびに、何件になったかを伝える。
              0 件の理由は、すぐ下の画面の文で 1 回だけ伝える（同じ文を二度読ませない） */}
          <p className="visually-hidden" role="status">
            当てはまる教材は {filteredModules.length} 件です。
          </p>

          {filteredModules.length === 0 ? (
            <div className="filter-empty">
              <p className="filter-empty__reason">{describeEmptyResult(selectedShelf, selectedTheme)}</p>
              <div className="patient-btn-row">
                {selectedTheme !== "all" ? (
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      focusFirstResultPending.current = true;
                      setSelectedTheme("all");
                    }}
                  >
                    テーマを外す
                  </button>
                ) : null}
                {selectedShelf !== "all" ? (
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      focusFirstResultPending.current = true;
                      setSelectedShelf("all");
                    }}
                  >
                    ほかの棚も見る
                  </button>
                ) : null}
              </div>
            </div>
          ) : (
            <ul className="module-grid" ref={moduleListRef}>
              {filteredModules.map((mod) => {
                const isTier3 = mod.riskTier === "TIER_3_CONSULT_SAFETY_ONLY";
                const isTier2 = mod.riskTier === "TIER_2_CONDITIONAL_SKILL";
                return (
                  <li key={mod.id} className={isTier3 ? "module-card module-card--tier3" : "module-card"}>
                    <button
                      type="button"
                      className="module-card__btn"
                      data-module-id={mod.id}
                      onClick={() => {
                        setDismissedNotice("");
                        selectModule(mod.id);
                      }}
                    >
                      <span className="pocket-item__meta">
                        <span
                          className={
                            isTier3
                              ? "patient-chip patient-chip--tier3"
                              : isTier2
                                ? "patient-chip patient-chip--tier2"
                                : "patient-chip"
                          }
                        >
                          {isTier3 ? "相談・安全のみ" : isTier2 ? "条件付きスキル" : "日常セルフスキル"}
                        </span>
                        <span className="patient-chip">{PATIENT_SHELF_LABELS[mod.patientShelf]}</span>
                      </span>
                      <span className="module-card__title">{mod.patientCopy.headline}</span>
                      <span className="module-card__when">{mod.patientCopy.whenUseful}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}

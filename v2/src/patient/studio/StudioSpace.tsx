/**
 * 空間 2：今日のスタジオ（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節）。
 * - 任意の 3 ギア切替（練習ギア 2〜5 分／整えるギア 30 秒〜1 分／リカバリーギア 10 秒〜）。選ばず棚へ直行も可能。
 * - モジュールを開く／閉じる際にスクロール位置を必ず 0 へ戻し、TIER_2・TIER_3 の冒頭安全案内を確実に先頭表示する。
 * - リカバリーギアでは「今日は休む（回復セッション完了）」を肯定的に記録する（未達成扱いなし）。
 */
import { useEffect, useId, useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import {
  LEGACY_LIFE_THEMES,
  PATIENT_SHELF_LABELS,
  PATIENT_SHELVES,
  type LegacyLifeTheme,
  type PatientShelf,
} from "../../shared/ontology.ts";
import type { CopyTone, PatientStateSnapshot, SafetyLockedCopy, StudioGear, ToneVariantCopy } from "../model/types.ts";
import { LEGACY_THEME_LABELS, PATIENT_MODULES, PATIENT_TONES, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";
import {
  recordRecoverySession,
  recordTriedMix,
  saveClinicLine,
  updatePreferences,
  upsertPocketItem,
} from "../store/patientStore.ts";
import { ModuleDetailView } from "./ModuleDetailView.tsx";

export interface StudioSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly safetyCopy: SafetyLockedCopy;
  readonly initialGear?: StudioGear;
  readonly initialShelf?: PatientShelf;
  readonly controlledModuleId?: string;
  readonly onModuleChange?: (moduleId: string | undefined) => void;
  readonly onStateChange: (next: PatientStateSnapshot) => void;
  readonly onOpenSupport: () => void;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
}

const GEAR_META: readonly { readonly id: StudioGear; readonly title: string; readonly duration: string }[] = [
  { id: "practice", title: "練習ギア", duration: "2〜5 分" },
  { id: "tune", title: "整えるギア", duration: "30 秒〜1 分" },
  { id: "recovery", title: "リカバリーギア", duration: "10 秒〜" },
];

export function StudioSpace({
  state,
  toneCopy,
  safetyCopy,
  initialGear = "practice",
  initialShelf,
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

  const [gear, setGear] = useState<StudioGear>(initialGear);
  const [selectedShelf, setSelectedShelf] = useState<PatientShelf | "all">(initialShelf ?? "all");
  const [selectedTheme, setSelectedTheme] = useState<LegacyLifeTheme | "all">("all");
  const [activeModuleId, setActiveModuleId] = useState<string | undefined>(controlledModuleId);
  const [recoveryNote, setRecoveryNote] = useState("");
  const [recoveryDoneMessage, setRecoveryDoneMessage] = useState("");
  const [dismissedNotice, setDismissedNotice] = useState("");

  // 外部ハッシュ・ブラウザ戻る操作と同期
  useEffect(() => {
    if (controlledModuleId !== activeModuleId && onModuleChange !== undefined) {
      setActiveModuleId(controlledModuleId);
    }
  }, [controlledModuleId, activeModuleId, onModuleChange]);

  // 安全上の重要仕様：モジュールを開く／閉じるときは必ず先頭（y=0）へ戻し、TIER_2・TIER_3 の冒頭案内が隠れないようにする
  useEffect(() => {
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
  }, [activeModuleId]);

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
          onStateChange(updatePreferences(state, { soundOptIn: enabled }));
        }}
        onSaveToPocket={(ifCondition, thenAction, settingTag, sourceModuleId) => {
          onStateChange(
            upsertPocketItem(state, {
              origin: "module_derived",
              sourceModuleId,
              ifCondition,
              thenAction,
              ...(settingTag === undefined ? {} : { settingTag }),
              pinnedInPocket: true,
            }),
          );
        }}
        onSetClinicLine={(line, contextNote) => {
          onStateChange(saveClinicLine(state, line, contextNote));
        }}
        currentClinicLine={state.clinicLine?.text}
        onRecordTriedMix={(moduleId, conditionId) => {
          onStateChange(recordTriedMix(state, moduleId, conditionId));
        }}
        onBack={() => {
          selectModule(undefined);
        }}
        onDismissModule={() => {
          setDismissedNotice("今日は見送ることにしました。無理に使わず、また必要なときに開けます。");
          selectModule(undefined);
        }}
        onOpenSupport={onOpenSupport}
        {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
        rephraseEndpoint={rephraseEndpoint}
        {...(rephraseFetchImpl === undefined ? {} : { rephraseFetchImpl })}
      />
    );
  }

  const filteredModules = PATIENT_MODULES.filter((mod) => {
    if (selectedShelf !== "all" && mod.patientShelf !== selectedShelf) {
      return false;
    }
    if (selectedTheme !== "all" && !mod.legacyThemes.includes(selectedTheme)) {
      return false;
    }
    return true;
  });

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
                  setGear(item.id);
                  setDismissedNotice("");
                  onStateChange(updatePreferences(state, { preferredGear: item.id }));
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

          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              onClick={() => {
                onStateChange(recordRecoverySession(state, recoveryNote));
                setRecoveryNote("");
                setRecoveryDoneMessage(safetyCopy.recoveryCompleteMessage);
              }}
            >
              今日は休む（回復セッション完了）
            </button>
            <button type="button" className="patient-btn patient-btn--urgent-outline" onClick={onOpenSupport}>
              つらいときは支援先へ
            </button>
          </div>

          {recoveryDoneMessage !== "" ? (
            <p className="patient-status patient-status--notice" role="status">
              {recoveryDoneMessage}
            </p>
          ) : null}
        </section>
      ) : null}

      {gear === "tune" ? (
        <section className="patient-card" aria-label="整えるギア（30 秒〜1 分）">
          <h3>整えるギア（30 秒〜1 分）</h3>
          <p className="patient-note">{toneCopy.tuneGearHint}</p>

          <div className="tune-tone-picker">
            <h4>語り口のトーン（検証用・任意切替）</h4>
            <p className="patient-note">
              ※治療相談（TIER_3）・リカバリー・緊急案内は常に静かな安全固定文体（A 基準）のまま変わりません。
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
                      onStateChange(updatePreferences(state, { tone: toneKey }));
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
              すべて（{PATIENT_MODULES.length}）
            </button>
            {PATIENT_SHELVES.map((shelf) => {
              const count = PATIENT_MODULES.filter((m) => m.patientShelf === shelf).length;
              const active = selectedShelf === shelf;
              return (
                <button
                  key={shelf}
                  type="button"
                  className={active ? "patient-pill is-active" : "patient-pill"}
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
            <summary>8 つの生活テーマ索引で絞り込む（任意）</summary>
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
                return (
                  <button
                    key={theme}
                    type="button"
                    className={active ? "patient-pill is-active" : "patient-pill"}
                    aria-pressed={active}
                    onClick={() => {
                      setSelectedTheme(theme);
                    }}
                  >
                    {LEGACY_THEME_LABELS[theme]}
                  </button>
                );
              })}
            </div>
          </details>

          <ul className="module-grid">
            {filteredModules.map((mod) => {
              const isTier3 = mod.riskTier === "TIER_3_CONSULT_SAFETY_ONLY";
              const isTier2 = mod.riskTier === "TIER_2_CONDITIONAL_SKILL";
              return (
                <li key={mod.id} className={isTier3 ? "module-card module-card--tier3" : "module-card"}>
                  <button
                    type="button"
                    className="module-card__btn"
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
        </section>
      ) : null}
    </div>
  );
}

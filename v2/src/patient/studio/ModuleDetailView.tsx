/**
 * モジュール詳細ビュー（spec/SPEC-patient-skill-studio.md 第 2.2 節・第 3 節・第 4.2 節）。
 * - TIER_3_CONSULT_SAFETY_ONLY：練習・ゲーム・条件ミックス・AI リハーサル・動画・音楽を完全遮断し、
 *   「今すぐ危ないとき（119/110・支援先）」と「いつもの相談・診察で伝える準備」のみを静かな安全文体で表示する。
 * - TIER_2_CONDITIONAL_SKILL：冒頭に「合わない条件・中止してよい条件」と「代案」を固定表示する。
 * - 画面を開いた直後に先頭見出しへフォーカスを移し、保存ボタンにはその場で「保存済み ✓」を表示する。
 * - 「今は見送る（このまま閉じる）」は実際に棚の一覧へ戻り、穏やかな確認文を表示する。
 */
import { useEffect, useId, useRef, useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { requestPrint } from "../../adapters/externalLinkAdapter.ts";
import { PATIENT_SHELF_LABELS, type SharedModule } from "../../shared/ontology.ts";
import { IconArrowLeft, IconCheck } from "../../shell/icons.tsx";
import { ConfirmCard } from "../ConfirmCard.tsx";
import { PatientMediaDeck } from "../media/PatientMediaDeck.tsx";
import { ConditionMixPanel } from "../mix/ConditionMixPanel.tsx";
import type { SafetyLockedCopy, ToneVariantCopy } from "../model/types.ts";
import { getProfileForModule } from "../patientData.ts";

export interface ModuleDetailViewProps {
  readonly module: SharedModule;
  readonly toneCopy: ToneVariantCopy;
  readonly safetyCopy: SafetyLockedCopy;
  readonly soundOptIn: boolean;
  readonly onToggleSound: (enabled: boolean) => void;
  readonly onSaveToPocket: (ifCondition: string, thenAction: string, settingTag: string | undefined, sourceModuleId: string) => void;
  readonly onSetClinicLine: (line: string, contextNote: string) => void;
  /** いま控えている「診察で見せる一行」（ないときは undefined）。別の一文で置き換える前に確かめる（A-6）。 */
  readonly currentClinicLine: string | undefined;
  readonly onRecordTriedMix: (moduleId: string, conditionId: string) => void;
  readonly onBack: () => void;
  readonly onDismissModule?: () => void;
  readonly onOpenSupport: () => void;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
}

export function ModuleDetailView({
  module,
  toneCopy,
  safetyCopy,
  soundOptIn,
  onToggleSound,
  onSaveToPocket,
  onSetClinicLine,
  currentClinicLine,
  onRecordTriedMix,
  onBack,
  onDismissModule,
  onOpenSupport,
  reducedMotionOverride,
  rephraseEndpoint,
  rephraseFetchImpl,
}: ModuleDetailViewProps) {
  const titleId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [savedKeys, setSavedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const profile = getProfileForModule(module.id);

  // モジュール切替時に先頭見出しへフォーカスを移す（TIER_2/TIER_3 安全案内が必ず画面先頭に見える）
  useEffect(() => {
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
  }, [module.id]);

  const markSaved = (key: string): void => {
    setSavedKeys((prev) => new Set(prev).add(key));
  };

  // 前に控えた一行を、黙って置き換えない。違う一行があるときは、いまの一行を見せて確かめる（A-6）
  const [pendingClinicLine, setPendingClinicLine] = useState<string | undefined>(undefined);
  const setClinicLine = (line: string): void => {
    onSetClinicLine(line, module.patientCopy.headline);
    setPendingClinicLine(undefined);
    setStatusMessage("「診察で見せる一行」へセットしました。今すぐポケットから大きく表示できます。");
  };

  // TIER_3 専用ビュー（相談準備・治療理解・緊急支援のみ）
  if (module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
    return (
      <article className="module-detail module-detail--tier3" aria-labelledby={titleId}>
        <button type="button" className="patient-btn" onClick={onBack}>
          <IconArrowLeft />
          棚の一覧へ戻る
        </button>

        <header className="module-detail__head">
          <div className="pocket-item__meta">
            <span className="patient-chip patient-chip--tier3">相談・安全のみ（練習対象外）</span>
            <span className="patient-chip">{PATIENT_SHELF_LABELS[module.patientShelf]}</span>
            <span className="patient-chip">医学レビュー未実施</span>
          </div>
          <h2 id={titleId} ref={headingRef} tabIndex={-1}>
            {module.patientCopy.headline}
          </h2>
          <p className="tier3-notice">{safetyCopy.tier3Notice}</p>
        </header>

        <section className="tier3-emergency-box" aria-label={safetyCopy.tier3EmergencyHeading}>
          <h3>{safetyCopy.tier3EmergencyHeading}</h3>
          {/* 枠の 1 行目は、どのページでも「危ないときにすること」（ページの目的の説明は枠の外） */}
          <p>{safetyCopy.tier3EmergencyAction}</p>
          <button type="button" className="patient-btn patient-btn--urgent" onClick={onOpenSupport}>
            支援先を開く（119・110・相談窓口）
          </button>
        </section>

        <section className="patient-card" aria-label={safetyCopy.tier3ConsultHeading}>
          <h3>{safetyCopy.tier3ConsultHeading}</h3>
          <p>
            <strong>相談を考える目安：</strong>
            {module.patientCopy.whenUseful}
          </p>
          <p>
            <strong>このページの使い方：</strong>
            {module.patientCopy.whenNotToUse}
          </p>

          <h4>診察や相談でそのまま使える一文</h4>
          <ul className="oneliner-list">
            {module.patientCopy.oneLiners.map((line) => {
              const done = currentClinicLine === line;
              return (
                <li key={line} className="oneliner-row">
                  <p className="oneliner-row__text">「{line}」</p>
                  <button
                    type="button"
                    className="patient-btn patient-btn--primary"
                    disabled={pendingClinicLine !== undefined}
                    onClick={() => {
                      if (currentClinicLine !== undefined && currentClinicLine !== line) {
                        setStatusMessage("");
                        setPendingClinicLine(line);
                        return;
                      }
                      setClinicLine(line);
                    }}
                  >
                    {done ? <IconCheck /> : null}
                    {done ? "診察で見せる一行へセット済み" : "診察で見せる一行へセット"}
                  </button>
                  {pendingClinicLine === line && currentClinicLine !== undefined ? (
                    <ConfirmCard
                      title="診察で見せる一行を、この一文に置き換えますか"
                      confirmLabel="置き換える"
                      cancelLabel="やめる（いまの一行を残す）"
                      onConfirm={() => {
                        setClinicLine(line);
                      }}
                      onCancel={() => {
                        setPendingClinicLine(undefined);
                        setStatusMessage("置き換えをやめました。いまの一行はそのままです。");
                      }}
                    >
                      <p className="patient-note">いま控えている一行：「{currentClinicLine}」</p>
                      <p className="patient-note">
                        置き換えると、いまの一行は戻せません。両方を残したいときは、いまの一行を紙やメモに写してから置き換えてください。
                      </p>
                    </ConfirmCard>
                  ) : null}
                </li>
              );
            })}
          </ul>

          <h4>頼れる選択肢</h4>
          <ul className="patient-bullets">
            {module.patientCopy.alternatives.map((alt) => (
              <li key={alt}>{alt}</li>
            ))}
          </ul>

          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                const res = requestPrint();
                setStatusMessage(res === "requested" ? "" : "この環境では印刷できません。紙に書き写して受診時に持参してください。");
              }}
            >
              この相談メモを印刷する
            </button>
          </div>
          {statusMessage !== "" ? (
            <p className="patient-status patient-status--notice" role="status">
              {statusMessage}
            </p>
          ) : null}
        </section>
      </article>
    );
  }

  // 当事者が参照できる姉妹アプリのみ抽出（医療者専用は出さない）
  const patientSisterApps = module.sisterApps.filter((app) => app.targetAudience !== "clinician");

  return (
    <article className="module-detail" aria-labelledby={titleId}>
      <button type="button" className="patient-btn" onClick={onBack}>
        <IconArrowLeft />
        棚の一覧へ戻る
      </button>

      <header className="module-detail__head">
        <div className="pocket-item__meta">
          <span className={module.riskTier === "TIER_2_CONDITIONAL_SKILL" ? "patient-chip patient-chip--tier2" : "patient-chip"}>
            {module.riskTier === "TIER_2_CONDITIONAL_SKILL" ? "条件付きスキル（体調・安全を先に確認）" : "日常セルフスキル"}
          </span>
          <span className="patient-chip">{PATIENT_SHELF_LABELS[module.patientShelf]}</span>
          <span className="patient-chip">医学レビュー未実施</span>
        </div>
        <h2 id={titleId} ref={headingRef} tabIndex={-1}>
          {module.patientCopy.headline}
        </h2>
        {module.patientCopy.metaphor !== undefined ? <p className="module-metaphor">{module.patientCopy.metaphor}</p> : null}
      </header>

      {/* TIER_2 は冒頭に「合わない条件・中止してよい条件」と「代案」を固定表示 */}
      {module.riskTier === "TIER_2_CONDITIONAL_SKILL" ? (
        <section className="tier2-safety-box" aria-label="合わない条件・中止してよい条件">
          <h3>先に確認：合わない条件・中止してよい条件</h3>
          <p>{module.patientCopy.whenNotToUse}</p>
          <p className="patient-note">
            <strong>合わないときの代案：</strong>
            {module.patientCopy.alternatives.join(" ／ ")}
          </p>
        </section>
      ) : null}

      <section className="patient-card">
        <h3>1. どんなときに役立つか</h3>
        <p>{module.patientCopy.whenUseful}</p>

        <h3>2. 手元に残せる一文</h3>
        <ul className="oneliner-list">
          {module.patientCopy.oneLiners.map((line) => {
            const done = savedKeys.has(line);
            return (
              <li key={line} className="oneliner-row">
                <p className="oneliner-row__text">「{line}」</p>
                <button
                  type="button"
                  className="patient-btn patient-btn--primary"
                  onClick={() => {
                    onSaveToPocket(module.patientCopy.whenUseful, line, PATIENT_SHELF_LABELS[module.patientShelf], module.id);
                    markSaved(line);
                    setStatusMessage("ポケットへ残しました。");
                  }}
                >
                  {done ? <IconCheck /> : null}
                  {done ? "ポケットへ残しました" : "ポケットへ残す"}
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      {profile !== undefined ? (
        <PatientMediaDeck
          module={module}
          profile={profile}
          safetyCopy={safetyCopy}
          soundOptIn={soundOptIn}
          onToggleSound={onToggleSound}
          onSaveOneLinerToPocket={(ifCond, thenAct, modId) => {
            onSaveToPocket(ifCond, thenAct, PATIENT_SHELF_LABELS[module.patientShelf], modId);
            setStatusMessage("言い換えた一文をポケットへ保存しました。");
          }}
          onOpenSupport={onOpenSupport}
          {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
          rephraseEndpoint={rephraseEndpoint}
          {...(rephraseFetchImpl === undefined ? {} : { rephraseFetchImpl })}
        />
      ) : null}

      <ConditionMixPanel
        module={module}
        introCopy={toneCopy.mixIntro}
        onRecordTriedMix={onRecordTriedMix}
        onSaveTakeaway={(ifCond, thenAct, tag, modId) => {
          onSaveToPocket(ifCond, thenAct, tag, modId);
          setStatusMessage("条件ミックスの If-Then をポケットへ持ち帰りました。");
        }}
      />

      <section className="patient-card">
        <h3>合わないときの代案・見送り（いつでも見送って大丈夫です）</h3>
        <p className="patient-note">使わないほうがよいとき：{module.patientCopy.whenNotToUse}</p>
        <ul className="patient-bullets">
          {module.patientCopy.alternatives.map((alt) => (
            <li key={alt}>{alt}</li>
          ))}
        </ul>
        <button
          type="button"
          className="patient-btn"
          onClick={() => {
            if (onDismissModule !== undefined) {
              onDismissModule();
            } else {
              onBack();
            }
          }}
        >
          今は見送る（このまま閉じる）
        </button>
      </section>

      {patientSisterApps.length > 0 ? (
        <section className="patient-card">
          <h3>関連する独立アプリ</h3>
          {patientSisterApps.map((app) => (
            <div key={app.appId} className="sister-box">
              <div className="pocket-item__meta">
                <strong>{app.displayName}</strong>
                <span className="patient-chip">未稼働・参照ラベルのみ</span>
              </div>
              <p className="patient-note">{app.boundaryNotice}</p>
            </div>
          ))}
        </section>
      ) : null}

      {statusMessage !== "" ? (
        <p className="patient-status patient-status--notice" role="status">
          {statusMessage}
        </p>
      ) : null}
    </article>
  );
}

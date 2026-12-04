/**
 * モジュール詳細ビュー（spec/SPEC-patient-skill-studio.md 第 2.2 節・第 3 節・第 4.2 節）。
 * - TIER_3_CONSULT_SAFETY_ONLY：練習・ゲーム・条件ミックス・AI リハーサル・動画・音楽を完全遮断し、
 *   「今すぐ危ないとき（119/110・支援先）」と「いつもの相談・診察で伝える準備」のみを静かな安全文体で表示する。
 * - TIER_2_CONDITIONAL_SKILL：冒頭に「合わない条件・中止してよい条件」と「代案」を固定表示する。
 * - TIER_1_SELF_SKILL：学習ループ＋適材適所メディア＋条件ミックス＋「今は見送る」対等選択を表示する。
 */
import { useId, useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { requestPrint } from "../../adapters/externalLinkAdapter.ts";
import { PATIENT_SHELF_LABELS, type SharedModule } from "../../shared/ontology.ts";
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
  readonly onRecordTriedMix: (moduleId: string, conditionId: string) => void;
  readonly onBack: () => void;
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
  onRecordTriedMix,
  onBack,
  onOpenSupport,
  reducedMotionOverride,
  rephraseEndpoint,
  rephraseFetchImpl,
}: ModuleDetailViewProps) {
  const titleId = useId();
  const [statusMessage, setStatusMessage] = useState("");
  const profile = getProfileForModule(module.id);

  // TIER_3 専用ビュー（相談準備・治療理解・緊急支援のみ）
  if (module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
    return (
      <article className="module-detail module-detail--tier3" aria-labelledby={titleId}>
        <button type="button" className="patient-btn" onClick={onBack}>
          棚の一覧へ戻る
        </button>

        <header className="module-detail__head">
          <div className="pocket-item__meta">
            <span className="patient-chip patient-chip--tier3">相談・安全のみ（練習対象外）</span>
            <span className="patient-chip">{PATIENT_SHELF_LABELS[module.patientShelf]}</span>
            <span className="patient-chip">医学レビュー未実施</span>
          </div>
          <h2 id={titleId}>{module.patientCopy.headline}</h2>
          <p className="tier3-notice">{safetyCopy.tier3Notice}</p>
        </header>

        <section className="tier3-emergency-box" aria-label={safetyCopy.tier3EmergencyHeading}>
          <h3>{safetyCopy.tier3EmergencyHeading}</h3>
          <p>{module.patientCopy.whenNotToUse}</p>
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

          <h4>診察や相談でそのまま使える一文</h4>
          <ul className="oneliner-list">
            {module.patientCopy.oneLiners.map((line) => (
              <li key={line} className="oneliner-row">
                <p className="oneliner-row__text">「{line}」</p>
                <button
                  type="button"
                  className="patient-btn patient-btn--primary"
                  onClick={() => {
                    onSetClinicLine(line, module.patientCopy.headline);
                    setStatusMessage("「診察で見せる一行」へセットしました。今すぐポケットから大きく表示できます。");
                  }}
                >
                  診察で見せる一行へセット
                </button>
              </li>
            ))}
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
        <h2 id={titleId}>{module.patientCopy.headline}</h2>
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
          {module.patientCopy.oneLiners.map((line) => (
            <li key={line} className="oneliner-row">
              <p className="oneliner-row__text">「{line}」</p>
              <button
                type="button"
                className="patient-btn patient-btn--primary"
                onClick={() => {
                  onSaveToPocket(module.patientCopy.whenUseful, line, PATIENT_SHELF_LABELS[module.patientShelf], module.id);
                  setStatusMessage("ポケットへ残しました。");
                }}
              >
                ポケットへ残す
              </button>
            </li>
          ))}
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
            setStatusMessage("今日は見送ることにしました。無理に使わず、また必要なときに開けます。");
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

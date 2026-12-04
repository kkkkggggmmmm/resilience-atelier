/**
 * 4 メディアスロットの適材適所デッキ（spec/SPEC-patient-skill-studio.md 第 4 節）。
 * - TIER_3 モジュールには一切描画しない（二重防御）。
 * - curated_video：自動再生禁止・一時停止問いかけ・同期字幕・話者付き台本・3 コマ静止画代替。
 * - generated_music：デフォルト無音・任意オン再生＋無音テキスト版＋外の環境へ注意を向ける案を常時併設。
 * - llm_rephrase：手動編集可・明示送信確認必須・危機語検知で即停止＋支援先誘導・未接続時は固定候補へフォールバック。
 */
import { useId, useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { planPlayback } from "../../adapters/mediaAdapter.ts";
import type { SharedModule } from "../../shared/ontology.ts";
import { requestControlledRephrase, type ControlledRephraseOutcome } from "../ai/crisisGuard.ts";
import type { ModuleMediaProfile, SafetyLockedCopy } from "../model/types.ts";
import { getPatientAnimation, PATIENT_FORBIDDEN_DICTIONARY, PATIENT_SCENARIOS } from "../patientData.ts";
import { PatientDiagramCard } from "./PatientDiagramCard.tsx";

export interface PatientMediaDeckProps {
  readonly module: SharedModule;
  readonly profile: ModuleMediaProfile;
  readonly safetyCopy: SafetyLockedCopy;
  readonly soundOptIn: boolean;
  readonly onToggleSound: (enabled: boolean) => void;
  readonly onSaveOneLinerToPocket: (ifCondition: string, thenAction: string, sourceModuleId: string) => void;
  readonly onOpenSupport: () => void;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
}

export function PatientMediaDeck({
  module,
  profile,
  safetyCopy,
  soundOptIn,
  onToggleSound,
  onSaveOneLinerToPocket,
  onOpenSupport,
  reducedMotionOverride,
  rephraseEndpoint,
  rephraseFetchImpl,
}: PatientMediaDeckProps) {
  const sentenceId = useId();
  const confirmId = useId();
  const [sceneRevealed, setSceneRevealed] = useState(false);
  const [pacingActive, setPacingActive] = useState(false);
  const [sentence, setSentence] = useState(module.patientCopy.oneLiners[0] ?? "");
  const [explicitConfirmed, setExplicitConfirmed] = useState(false);
  const [rephraseOutcome, setRephraseOutcome] = useState<ControlledRephraseOutcome | undefined>(undefined);
  const [loadingRephrase, setLoadingRephrase] = useState(false);

  // TIER_3 隔離（二重防御）
  if (module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY" || profile.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
    return null;
  }

  const diagram = profile.animationId === undefined ? undefined : getPatientAnimation(profile.animationId);
  const audioPlan = planPlayback("audio", { reducedMotion: reducedMotionOverride ?? false, soundEnabled: soundOptIn });

  return (
    <div className="media-deck">
      <div className="media-fallback-summary">
        <p className="patient-note">
          <strong>3 行テキスト要約（無音・静止・省通信でも完結）：</strong>
          {profile.fallbackTextSummary}
        </p>
      </div>

      {profile.matchedSlots.includes("mechanism_anim") && diagram !== undefined ? (
        <PatientDiagramCard
          diagram={diagram}
          {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
        />
      ) : null}

      {profile.matchedSlots.includes("curated_video") && profile.curatedScene !== undefined ? (
        <section className="media-card" aria-label="監修済み短編場面（字幕・静止画代替付き）">
          <div className="patient-card__head">
            <span className="patient-chip">場面の間・テンポ（{profile.curatedScene.durationSeconds} 秒）</span>
            <span className="patient-chip">自動再生なし・字幕常時表示</span>
            <span className="patient-chip">監修草案・医学レビュー未実施</span>
          </div>
          <h4>{profile.curatedScene.title}</h4>

          <div className="scene-pause-box">
            <p className="scene-pause-box__prompt">{profile.curatedScene.pausePrompt}</p>
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              onClick={() => {
                setSceneRevealed((prev) => !prev);
              }}
            >
              {sceneRevealed ? "返答例をいったん隠す" : "自分の案を考えたあとで返答例・台本を見る"}
            </button>
          </div>

          <div className="scene-captions">
            <h5>同期字幕（常時表示）</h5>
            <ol className="patient-steps-list">
              {profile.curatedScene.captions.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ol>
          </div>

          {sceneRevealed ? (
            <div className="scene-script">
              <h5>話者付き台本</h5>
              <dl className="scene-script__list">
                {profile.curatedScene.scriptLines.map((row) => (
                  <div key={`${row.speaker}:${row.line}`} className="scene-script__row">
                    <dt>{row.speaker}</dt>
                    <dd>{row.line}</dd>
                  </div>
                ))}
              </dl>
            </div>
          ) : null}

          <div className="scene-stills">
            <h5>3 コマ静止画代替（動画なしでそのまま使えます）</h5>
            <ol className="still-frame-grid">
              {profile.curatedScene.stillFrames.map((frame) => (
                <li key={frame.label} className="still-frame">
                  <p className="still-frame__label">{frame.label}</p>
                  <p className="still-frame__visual">{frame.visual}</p>
                  <p className="still-frame__caption">{frame.caption}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      ) : null}

      {profile.matchedSlots.includes("generated_music") && profile.soundCue !== undefined ? (
        <section className="media-card" aria-label="呼吸・移行サウンドガイド（デフォルト無音）">
          <div className="patient-card__head">
            <span className="patient-chip">音・リズム（{audioPlan.muted ? "無音モード" : "音あり・本人許可中"}）</span>
            <span className="patient-chip">デフォルト無音・任意再生</span>
          </div>
          <h4>{profile.soundCue.title}</h4>

          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn"
              aria-pressed={!audioPlan.muted}
              onClick={() => {
                onToggleSound(audioPlan.muted);
              }}
            >
              {audioPlan.muted ? "音をオンにする（任意）" : "無音に戻す"}
            </button>
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              aria-pressed={pacingActive}
              onClick={() => {
                setPacingActive((prev) => !prev);
              }}
            >
              {pacingActive ? "ガイドを止める" : "手順ガイドを始める（自動再生なし）"}
            </button>
          </div>

          {pacingActive ? (
            <p className="patient-status patient-status--notice" role="status">
              {audioPlan.muted
                ? "無音のまま手順ガイドを表示中です。ご自身のペースで進めてください。"
                : "穏やかなガイド表示中です（生成音源の本番接続は Ask first 前のため、現在は画面ペース案内で動作します）。"}
            </p>
          ) : null}

          <ol className="patient-steps-list">
            {profile.soundCue.pacingSteps.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>

          <div className="sound-alternatives">
            <p>
              <strong>無音テキスト版：</strong>
              {profile.soundCue.silentTextFallback}
            </p>
            <p>
              <strong>外の環境へ注意を向ける案：</strong>
              {profile.soundCue.externalAttentionAlternative}
            </p>
          </div>
        </section>
      ) : null}

      {profile.matchedSlots.includes("llm_rephrase") ? (
        <section className="media-card" aria-label="自分の口調へ言い換える">
          <div className="patient-card__head">
            <span className="patient-chip">言い換えスタジオ（手動編集・固定候補あり）</span>
            <span className="patient-chip">AI 学習に不使用</span>
          </div>
          <h4>自分の言い方に整える（送信せずにそのまま保存もできます）</h4>

          <div className="patient-field">
            <label htmlFor={sentenceId}>言い換えたい一文（200 字以内・1 行）</label>
            <input
              id={sentenceId}
              type="text"
              maxLength={200}
              value={sentence}
              onChange={(event) => {
                setSentence(event.target.value);
                setRephraseOutcome(undefined);
              }}
            />
          </div>

          <label className="patient-checkbox" htmlFor={confirmId}>
            <input
              id={confirmId}
              type="checkbox"
              checked={explicitConfirmed}
              onChange={(event) => {
                setExplicitConfirmed(event.target.checked);
              }}
            />
            <span>この 1 文だけを言い換え確認に使う（ほかの記録や「私を支えるもの」は送りません）</span>
          </label>

          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              disabled={loadingRephrase}
              onClick={() => {
                setLoadingRephrase(true);
                void requestControlledRephrase({
                  module,
                  confirmedSentence: sentence,
                  explicitUserConfirmed: explicitConfirmed,
                  scenarios: PATIENT_SCENARIOS,
                  dictionary: PATIENT_FORBIDDEN_DICTIONARY,
                  endpoint: rephraseEndpoint,
                  ...(rephraseFetchImpl === undefined ? {} : { fetchImpl: rephraseFetchImpl }),
                }).then((outcome) => {
                  setRephraseOutcome(outcome);
                  setLoadingRephrase(false);
                });
              }}
            >
              言い換え案を見る
            </button>
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                if (sentence.trim() !== "") {
                  onSaveOneLinerToPocket(module.patientCopy.whenUseful, sentence.trim(), module.id);
                }
              }}
            >
              送信せずこのままポケットへ保存
            </button>
          </div>

          {rephraseOutcome?.status === "crisis_stopped" ? (
            <div className="crisis-stop-card" role="alert">
              <h5>{safetyCopy.crisisStoppedHeading}</h5>
              <p>{safetyCopy.crisisStoppedBody}</p>
              <button type="button" className="patient-btn patient-btn--urgent" onClick={onOpenSupport}>
                支援先を開く（119・110・相談窓口）
              </button>
            </div>
          ) : null}

          {rephraseOutcome?.status === "confirmation_required" ? (
            <p className="patient-note" role="status">
              先に上のチェックボックスで「この 1 文だけを使う」ことを確認してください（チェックせずに「送信せずこのままポケットへ保存」も使えます）。
            </p>
          ) : null}

          {rephraseOutcome?.status === "invalid_sentence" ? (
            <p className="patient-error" role="alert">
              {rephraseOutcome.reason}
            </p>
          ) : null}

          {rephraseOutcome?.status === "live_ok" || rephraseOutcome?.status === "fallback_fixed" ? (
            <div className="rephrase-results">
              <p className="patient-note">
                {rephraseOutcome.status === "live_ok"
                  ? "安全検証ゲートを通過した言い換え案です。"
                  : "外部 AI 未接続（既定オフライン）のため、監修済みの定型言い換え候補を表示しています。"}
              </p>
              <ul className="rephrase-list">
                {rephraseOutcome.candidates.map((cand) => (
                  <li key={`${cand.styleLabel}:${cand.sentence}`} className="rephrase-item">
                    <span className="patient-chip">{cand.styleLabel}</span>
                    <p className="rephrase-item__sentence">{cand.sentence}</p>
                    <p className="patient-note">{cand.note}</p>
                    <button
                      type="button"
                      className="patient-btn"
                      onClick={() => {
                        onSaveOneLinerToPocket(module.patientCopy.whenUseful, cand.sentence, module.id);
                      }}
                    >
                      この言い方をポケットへ保存
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

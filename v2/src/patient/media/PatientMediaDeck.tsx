/**
 * 4 メディアスロットの適材適所デッキ（spec/SPEC-patient-skill-studio.md 第 4 節）。
 * - TIER_3 モジュールには一切描画しない（二重防御）。
 * - curated_video：自動再生禁止・コマ 2 で一時停止してからコマ 3 と台本を開示する 3 コマ絵コンテ・字幕常時表示。
 * - generated_music：デフォルト無音・任意オン時は端末内 Web Audio 合成音＋視覚ペースリング、
 *   無音テキスト版と「外の環境へ注意を向ける」1 タップ切替を常時併設。
 * - llm_rephrase：端末内ワンタップ口調候補＋手動編集＋明示送信確認＋危機語即停止・支援先誘導。
 */
import { useEffect, useId, useRef, useState } from "react";
import { createWebAudioPacer, type AudioPacerController } from "../../adapters/audioPacerAdapter.ts";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { detectReducedMotion, planPlayback } from "../../adapters/mediaAdapter.ts";
import type { SharedModule } from "../../shared/ontology.ts";
import { IconCheck, IconVolume, IconVolumeOff } from "../../shell/icons.tsx";
import { detectCrisisSignals, requestControlledRephrase, type ControlledRephraseOutcome } from "../ai/crisisGuard.ts";
import type { ModuleMediaProfile, SafetyLockedCopy } from "../model/types.ts";
import { getPatientAnimation, PATIENT_FORBIDDEN_DICTIONARY, PATIENT_SCENARIOS } from "../patientData.ts";
import { ModuleFold } from "../ModuleFold.tsx";
import type { SaveOutcome } from "../store/saveOutcome.ts";
import { PrototypeNote } from "../PrototypeNote.tsx";
import { PatientDiagramCard } from "./PatientDiagramCard.tsx";

export interface PatientMediaDeckProps {
  readonly module: SharedModule;
  readonly profile: ModuleMediaProfile;
  readonly safetyCopy: SafetyLockedCopy;
  readonly soundOptIn: boolean;
  readonly onToggleSound: (enabled: boolean) => void;
  /** ポケットへ保存する。返す約束（Promise）は、端末への書き込みが終わってから結果を渡す（書けなかったことは呼び出し元がすぐ下で伝える） */
  readonly onSaveOneLinerToPocket: (ifCondition: string, thenAction: string, sourceModuleId: string) => Promise<SaveOutcome>;
  readonly onOpenSupport: () => void;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
}

/** 3 コマ場面を静かな線画で表現する編集イラスト SVG（外部画像なし・テーマ色追従）。 */
function StoryboardBeatSvg({ beatIndex }: { readonly beatIndex: number }) {
  return (
    <svg className="storyboard-svg" viewBox="0 0 180 76" aria-hidden="true" focusable="false">
      <rect x="4" y="4" width="172" height="68" rx="8" fill="var(--sheet)" stroke="var(--rule)" strokeWidth="1.25" />
      {beatIndex === 0 ? (
        <>
          <circle cx="54" cy="36" r="14" fill="var(--ai-wash)" stroke="var(--ai)" strokeWidth="1.75" />
          <rect x="86" y="20" width="70" height="24" rx="6" fill="var(--kohaku-wash)" stroke="var(--kohaku)" strokeWidth="1.5" />
          <path d="M 96 32 L 146 32" stroke="var(--kohaku)" strokeWidth="2" strokeLinecap="round" />
          <path d="M 86 38 L 76 42 L 86 44" fill="var(--kohaku-wash)" stroke="var(--kohaku)" strokeWidth="1.25" />
        </>
      ) : beatIndex === 1 ? (
        <>
          <circle cx="90" cy="38" r="22" fill="var(--ai-wash)" stroke="var(--ai)" strokeWidth="1.75" strokeDasharray="4 3" />
          <line x1="84" y1="28" x2="84" y2="48" stroke="var(--ai)" strokeWidth="3" strokeLinecap="round" />
          <line x1="96" y1="28" x2="96" y2="48" stroke="var(--ai)" strokeWidth="3" strokeLinecap="round" />
        </>
      ) : (
        <>
          <circle cx="52" cy="38" r="14" fill="var(--ai-wash)" stroke="var(--koke)" strokeWidth="1.75" />
          <rect x="82" y="22" width="76" height="32" rx="8" fill="var(--paper)" stroke="var(--koke)" strokeWidth="1.75" />
          <path d="M 94 38 L 106 46 L 126 30" fill="none" stroke="var(--koke)" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round" />
        </>
      )}
    </svg>
  );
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
  const sentenceErrorId = useId();
  const confirmId = useId();
  const sentenceInputRef = useRef<HTMLInputElement>(null);
  const [sceneRevealed, setSceneRevealed] = useState(false);
  const [pacingActive, setPacingActive] = useState(false);
  const [pacingPhase, setPacingPhase] = useState<"inhale" | "exhale">("inhale");
  const [pacingElapsedSec, setPacingElapsedSec] = useState(0);
  const [externalGroundingMode, setExternalGroundingMode] = useState(false);
  const [sentence, setSentence] = useState(module.patientCopy.oneLiners[0] ?? "");
  const [explicitConfirmed, setExplicitConfirmed] = useState(false);
  const [rephraseOutcome, setRephraseOutcome] = useState<ControlledRephraseOutcome | undefined>(undefined);
  const [loadingRephrase, setLoadingRephrase] = useState(false);
  const [savedLocalChip, setSavedLocalChip] = useState<string | undefined>(undefined);
  // 危機語を含む一文をそのまま保存するときに、支援先を添えるための印（保存は止めない・本人の言葉を消さない）。
  // 支援先の案内は保存を待たずにすぐ出し、「ポケットへ保存しました」は書き終わってから足す
  const [crisisSupportShown, setCrisisSupportShown] = useState(false);
  const [crisisSentenceSaved, setCrisisSentenceSaved] = useState(false);
  // 空のまま「このままポケットへ保存」を押したとき、黙らずに空の欄を示す（B-10）
  const [sentenceMissing, setSentenceMissing] = useState(false);

  const pacerRef = useRef<AudioPacerController | undefined>(undefined);

  const reducedMotion = reducedMotionOverride ?? detectReducedMotion();
  const audioPlan = planPlayback("audio", { reducedMotion, soundEnabled: soundOptIn });
  const soundKind = profile.soundCue?.kind ?? "breath_4_6";

  // Web Audio 合成ペース音のライフサイクル管理（既定無音・任意オン時のみ再生・離脱時即停止）
  useEffect(() => {
    if (!pacingActive || audioPlan.muted || externalGroundingMode) {
      pacerRef.current?.stop();
      return undefined;
    }
    const controller = pacerRef.current ?? createWebAudioPacer();
    pacerRef.current = controller;
    controller.start(soundKind);
    return () => {
      controller.stop();
    };
  }, [pacingActive, audioPlan.muted, externalGroundingMode, soundKind]);

  // 視覚ペースタイマー（4 秒吸う → 6 秒吐くの 10 秒周期。reducedMotion 時は静止表示）
  useEffect(() => {
    if (!pacingActive || reducedMotion || externalGroundingMode) {
      return undefined;
    }
    setPacingElapsedSec(0);
    setPacingPhase("inhale");
    const timer = setInterval(() => {
      setPacingElapsedSec((prev) => {
        const next = (prev + 1) % 10;
        setPacingPhase(next < 4 ? "inhale" : "exhale");
        return next;
      });
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [pacingActive, reducedMotion, externalGroundingMode]);

  useEffect(() => {
    return () => {
      pacerRef.current?.stop();
    };
  }, []);

  // TIER_3 隔離（二重防御）
  if (module.riskTier === "TIER_3_CONSULT_SAFETY_ONLY" || profile.riskTier === "TIER_3_CONSULT_SAFETY_ONLY") {
    return null;
  }

  const diagram = profile.animationId === undefined ? undefined : getPatientAnimation(profile.animationId);
  const localRephrasePresets = PATIENT_SCENARIOS.fixedRephraseByModule[module.id] ?? [];
  // AI につないでいないとき（いまはいつも）は「試作」と書く（B-2）
  const rephraseIsPrototype = rephraseEndpoint === undefined || rephraseEndpoint.trim() === "";

  return (
    <div className="media-deck">
      <div className="media-fallback-summary">
        <p className="patient-note">
          <strong>3 行の要約（音や動きがなくても、通信が少なくても読めます）：</strong>
          {profile.fallbackTextSummary}
        </p>
      </div>

      {profile.matchedSlots.includes("mechanism_anim") && diagram !== undefined ? (
        <ModuleFold title="仕組みの図" hint={diagram.title}>
          <PatientDiagramCard
            diagram={diagram}
            {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
          />
        </ModuleFold>
      ) : null}

      {profile.matchedSlots.includes("curated_video") && profile.curatedScene !== undefined ? (
        <ModuleFold title="場面で見る（字幕と 3 コマの静止画）" hint={profile.curatedScene.title}>
          <section className="media-card" aria-label="短編場面（字幕と 3 コマの静止画つき）">
            <div className="patient-card__head">
              <span className="patient-chip">場面の間・テンポ（{profile.curatedScene.durationSeconds} 秒）</span>
              <span className="patient-chip">自動再生なし・字幕常時表示</span>
              <span className="patient-chip">下書き・医学レビューはまだです</span>
            </div>
            <h4>{profile.curatedScene.title}</h4>

            <div className="scene-stills">
              <h5>3 コマ静止画代替（動画なしでそのまま使えます）</h5>
              <ol className="still-frame-grid">
                {profile.curatedScene.stillFrames.map((frame, index) => {
                  const locked = index === 2 && !sceneRevealed;
                  return (
                    <li key={frame.label} className={locked ? "still-frame still-frame--locked" : "still-frame"}>
                      <StoryboardBeatSvg beatIndex={index} />
                      <p className="still-frame__label">{frame.label}</p>
                      {locked ? (
                        <>
                          <p className="still-frame__visual">コマ 2 の問いかけで一度止めてあります。</p>
                          <p className="still-frame__caption">自分の案を思い浮かべたあと、下のボタンで返答例を開けます。</p>
                        </>
                      ) : (
                        <>
                          <p className="still-frame__visual">{frame.visual}</p>
                          <p className="still-frame__caption">{frame.caption}</p>
                        </>
                      )}
                    </li>
                  );
                })}
              </ol>
            </div>

            <div className="scene-pause-box">
              <p className="scene-pause-box__prompt">{profile.curatedScene.pausePrompt}</p>
              <button
                type="button"
                className="patient-btn patient-btn--primary"
                aria-expanded={sceneRevealed}
                onClick={() => {
                  setSceneRevealed((prev) => !prev);
                }}
              >
                {sceneRevealed ? "返答例・コマ 3 をいったん隠す" : "自分の案を考えたあとで返答例・台本を見る"}
              </button>
            </div>

            <div className="scene-captions">
              <h5>字幕（いつも表示）</h5>
              <ol className="patient-steps-list">
                {(sceneRevealed ? profile.curatedScene.captions : profile.curatedScene.captions.slice(0, 2)).map((line) => (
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
          </section>
        </ModuleFold>
      ) : null}

      {profile.matchedSlots.includes("generated_music") && profile.soundCue !== undefined ? (
        <ModuleFold
          title="音のガイド（はじめは無音）"
          hint={profile.soundCue.title}
          onClose={() => {
            // たたんだら、見えないまま音や案内が続かないように止める
            setPacingActive(false);
          }}
        >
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
                {audioPlan.muted ? <IconVolume /> : <IconVolumeOff />}
                {audioPlan.muted ? "やさしい音をオンにする（任意）" : "無音に戻す"}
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
              <button
                type="button"
                className={externalGroundingMode ? "patient-pill is-active" : "patient-pill"}
                aria-pressed={externalGroundingMode}
                onClick={() => {
                  setExternalGroundingMode((prev) => !prev);
                }}
              >
                外の環境へ注意を向ける
              </button>
            </div>

            {externalGroundingMode ? (
              <div className="pacer-stage pacer-stage--grounding" role="status">
                <p className="pacer-stage__phase">外の環境へ注意を向けるモード（無音）</p>
                <p>{profile.soundCue.externalAttentionAlternative}</p>
              </div>
            ) : pacingActive ? (
              <div className="pacer-stage" role="status" aria-live="polite">
                <svg className="pacer-ring" viewBox="0 0 120 120" aria-hidden="true">
                  <circle cx="60" cy="60" r="46" fill="none" stroke="var(--rule)" strokeWidth="6" />
                  <circle
                    cx="60"
                    cy="60"
                    r={
                      profile.soundCue.kind === "anchor_chime"
                        ? 38
                        : reducedMotion
                          ? 36
                          : pacingPhase === "inhale"
                            ? 44
                            : 30
                    }
                    fill="var(--ai-wash)"
                    stroke="var(--ai)"
                    strokeWidth="2.5"
                    className="pacer-ring__core"
                  />
                  <text x="60" y="65" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">
                    {profile.soundCue.kind === "anchor_chime"
                      ? "合図"
                      : reducedMotion
                        ? "ゆっくり"
                        : pacingPhase === "inhale"
                          ? "吸う 4 秒"
                          : "吐く 6 秒"}
                  </text>
                </svg>
                <div className="pacer-stage__text">
                  <p className="pacer-stage__phase">
                    {profile.soundCue.kind === "anchor_chime"
                      ? "区切りの合図を表示しています（音は短い 1 回のみで静かに消えます）。"
                      : reducedMotion
                        ? "動きを減らす設定のため、静止ペースで案内しています。"
                        : pacingPhase === "inhale"
                          ? `ゆっくり吸います（${String(Math.min(4, pacingElapsedSec + 1))}/4 秒）`
                          : `少し長めに吐きます（${String(Math.max(1, pacingElapsedSec - 3))}/6 秒）`}
                  </p>
                  <p className="patient-note">
                    {audioPlan.muted
                      ? "無音のまま視覚ガイドを案内しています。つらければいつでも止められます。"
                      : "端末内で生成する穏やかな和音ガイドを小さく流しています（外部通信なし）。"}
                  </p>
                </div>
              </div>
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
        </ModuleFold>
      ) : null}

      {profile.matchedSlots.includes("llm_rephrase") ? (
        <ModuleFold
          title={rephraseIsPrototype ? "自分の言い方に整える（試作）" : "自分の言い方に整える"}
          hint="送らずに、自分で書き直して保存することもできます"
        >
          <section className="media-card" aria-label="自分の口調へ言い換える">
            {rephraseIsPrototype ? (
              <PrototypeNote>
                いまは AI につないでいないため、何を入れても、あらかじめ用意した言い換えの例を出します。自分で書き直して、そのまま保存することはできます。
              </PrototypeNote>
            ) : null}
            <div className="patient-card__head">
              <span className="patient-chip">言い換えスタジオ（手動編集・固定候補あり）</span>
              <span className="patient-chip">AI 学習に不使用</span>
            </div>
            <h4>自分の言い方に整える（送信せずにそのまま保存もできます）</h4>

            {localRephrasePresets.length > 0 ? (
              <div className="rephrase-presets">
                <p className="patient-note">すぐ使える言い方の候補（端末内・通信なし）：</p>
                <div className="patient-chip-row">
                  {localRephrasePresets.map((preset) => (
                    <button
                      key={preset.styleLabel}
                      type="button"
                      className={sentence === preset.sentence ? "patient-pill is-active" : "patient-pill"}
                      onClick={() => {
                        setSentence(preset.sentence);
                        setRephraseOutcome(undefined);
                        setCrisisSupportShown(false);
                        setCrisisSentenceSaved(false);
                        setSavedLocalChip(undefined);
                      }}
                    >
                      {preset.styleLabel}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="patient-field">
              <label htmlFor={sentenceId}>言い換えたい一文（200 字以内・1 行）</label>
              <input
                ref={sentenceInputRef}
                id={sentenceId}
                type="text"
                maxLength={200}
                value={sentence}
                aria-invalid={sentenceMissing ? true : undefined}
                aria-describedby={sentenceMissing ? sentenceErrorId : undefined}
                onChange={(event) => {
                  setSentence(event.target.value);
                  setSentenceMissing(false);
                  setRephraseOutcome(undefined);
                  // 「保存済み」は前の文のこと。書き換えたら、また保存できる表示に戻す
                  setCrisisSupportShown(false);
                  setCrisisSentenceSaved(false);
                  setSavedLocalChip(undefined);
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
                  if (sentence.trim() === "") {
                    setSentenceMissing(true);
                    sentenceInputRef.current?.focus();
                    return;
                  }
                  setSentenceMissing(false);
                  // 危機語を含む一文なら、支援先の案内は保存を待たずにすぐ出す（安全の案内を保存の都合で遅らせない・A-2）
                  setCrisisSupportShown(detectCrisisSignals(sentence).triggered);
                  setCrisisSentenceSaved(false);
                  // 「保存済み」「ポケットへ保存しました」は、端末への書き込みが終わってから出す
                  void onSaveOneLinerToPocket(module.patientCopy.whenUseful, sentence.trim(), module.id).then((outcome) => {
                    if (outcome !== "saved") {
                      return;
                    }
                    setCrisisSentenceSaved(true);
                    setSavedLocalChip("direct");
                    window.setTimeout(() => {
                      setSavedLocalChip(undefined);
                    }, 2200);
                  });
                }}
              >
                {savedLocalChip === "direct" ? <IconCheck /> : null}
                {savedLocalChip === "direct" ? "ポケットへ保存済み" : "送信せずこのままポケットへ保存"}
              </button>
            </div>

            {sentenceMissing ? (
              <p className="patient-error" id={sentenceErrorId} role="alert">
                「言い換えたい一文」が、まだ空です。残したい一文を書いてから押してください。
              </p>
            ) : null}

            {rephraseOutcome?.status === "crisis_stopped" ? (
              <div className="crisis-stop-card" role="alert">
                <h5>{safetyCopy.crisisStoppedHeading}</h5>
                <p>{safetyCopy.crisisStoppedBody}</p>
                <button type="button" className="patient-btn patient-btn--urgent" onClick={onOpenSupport}>
                  支援先を開く（119・110・相談窓口）
                </button>
              </div>
            ) : null}

            {crisisSupportShown ? (
              <div className="crisis-stop-card" role="status">
                {crisisSentenceSaved ? <h5>ポケットへ保存しました</h5> : null}
                <p>
                  つらい気持ちや身の安全に関わる言葉が入っています。ひとりで抱えず、支援先や 119・110、信頼できる人へつながってください。
                </p>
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
                    : "AI にはつないでいないため、あらかじめ用意した言い換えの例を出しています（医学レビュー前の草案です）。"}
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
                          void onSaveOneLinerToPocket(module.patientCopy.whenUseful, cand.sentence, module.id);
                        }}
                      >
                        この言い方をポケットへ保存
                      </button>
                    </li>
                  ))}
                </ul>
                <div className="rephrase-support">
                  <p>つらさが強いときや、身の安全が心配なときは、言い換えより先に支援先へ。</p>
                  <button type="button" className="patient-btn patient-btn--urgent-outline" onClick={onOpenSupport}>
                    支援先を開く
                  </button>
                </div>
              </div>
            ) : null}
          </section>
        </ModuleFold>
      ) : null}
    </div>
  );
}

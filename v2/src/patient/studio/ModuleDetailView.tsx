/**
 * モジュール詳細ビュー（spec/SPEC-patient-skill-studio.md 第 2.2 節・第 3 節・第 4.2 節）。
 * - TIER_3_CONSULT_SAFETY_ONLY：練習・ゲーム・条件ミックス・AI リハーサル・動画・音楽を完全遮断し、
 *   「今すぐ危ないとき（119/110・支援先）」と「いつもの相談・診察で伝える準備」のみを静かな安全文体で表示する。
 * - TIER_2_CONDITIONAL_SKILL：冒頭に「合わない条件・中止してよい条件」と「代案」を固定表示する。
 * - 画面を開いた直後に先頭見出しへフォーカスを移す。保存ボタンは、ポケットの中身から「ポケットにあります ✓」を出す
 *   （戻ってきても同じ一文を二重に入れない）。保存の結果は、押した場所のすぐ下に 1 行で出す（B-10）。
 * - 「今は見送る（このまま閉じる）」は実際に棚の一覧へ戻り、穏やかな確認文を表示する。
 */
import { useEffect, useId, useRef, useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { requestPrint } from "../../adapters/externalLinkAdapter.ts";
import { PATIENT_SHELF_LABELS, type SharedModule } from "../../shared/ontology.ts";
import { IconArrowLeft, IconCheck } from "../../shell/icons.tsx";
import { ConfirmCard } from "../ConfirmCard.tsx";
import { ModuleFold } from "../ModuleFold.tsx";
import { PrototypeNote } from "../PrototypeNote.tsx";
import { PatientMediaDeck } from "../media/PatientMediaDeck.tsx";
import { ConditionMixPanel } from "../mix/ConditionMixPanel.tsx";
import type { IfThenPocketItem, SafetyLockedCopy, ToneVariantCopy } from "../model/types.ts";
import {
  describePocketSave,
  SaveNotice,
  shelvedSwapOf,
  SWAPPED_BACK_MESSAGE,
  type SettledPocketSave,
  type ShelvedSwap,
} from "../pocket/SaveNotice.tsx";
import { describeNotSaved, type SaveOutcome } from "../store/saveOutcome.ts";
import { findSamePocketItem } from "../store/patientStore.ts";
import { getProfileForModule } from "../patientData.ts";

/** 保存ボタンのある場所。結果の 1 行は、その場所のすぐ下に出す。 */
type SavePlace = "lines" | "rephrase" | "mix";

export interface ModuleDetailViewProps {
  readonly module: SharedModule;
  readonly toneCopy: ToneVariantCopy;
  readonly safetyCopy: SafetyLockedCopy;
  readonly soundOptIn: boolean;
  readonly onToggleSound: (enabled: boolean) => void;
  /**
   * 保存して、端末への書き込みが終わったら、何が起きたか（新しく入れた・もうあった・棚から戻した・上限で棚へしまった一文）と
   * 書き込みの結果を返す。「残しました」は書き終わってから出す
   */
  readonly onSaveToPocket: (
    ifCondition: string,
    thenAction: string,
    settingTag: string | undefined,
    sourceModuleId: string,
  ) => Promise<SettledPocketSave>;
  /** いまのポケットと棚の一文。保存ボタンの「ポケットにあります」を、実際の中身から出すため */
  readonly pocketItems: readonly IfThenPocketItem[];
  /** 上限で棚へしまった一文を手元へ戻し、いま入れた一文を棚へ置く（書き込みが終わったら結果を返す） */
  readonly onReturnShelvedToPocket?: (swap: ShelvedSwap) => Promise<SaveOutcome>;
  readonly onSetClinicLine: (line: string, contextNote: string) => Promise<SaveOutcome>;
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
  pocketItems,
  onReturnShelvedToPocket,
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
  const moreHeadingId = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [statusMessage, setStatusMessage] = useState("");
  // 保存の結果。押した場所（一文の一覧・言い換え・条件ミックス）のすぐ下に出す（B-10）
  const [saveNotice, setSaveNotice] = useState<
    { readonly place: SavePlace; readonly message: string; readonly swap: ShelvedSwap | undefined } | undefined
  >(undefined);
  const noticeReturnFocusRef = useRef<HTMLElement | null>(null);
  const profile = getProfileForModule(module.id);

  // モジュール切替時に先頭見出しへフォーカスを移す（TIER_2/TIER_3 安全案内が必ず画面先頭に見える）
  useEffect(() => {
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
    headingRef.current?.focus({ preventScroll: true });
  }, [module.id]);

  // 書き込みが終わってから、押した場所のすぐ下に結果を出す。書けなかったときは、保存していないことを出す
  const reportSave = (place: SavePlace, saving: Promise<SettledPocketSave>, addedMessage: string): Promise<SaveOutcome> => {
    // 「戻す」を押すとそのボタンは消えるので、押す前にいた場所（保存ボタン）へ戻れるよう覚えておく
    const pressed = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return saving.then(({ report, outcome }) => {
      noticeReturnFocusRef.current = pressed;
      setSaveNotice(
        outcome === "saved"
          ? { place, message: describePocketSave(report, addedMessage), swap: shelvedSwapOf(report) }
          : { place, message: describeNotSaved(outcome), swap: undefined },
      );
      return outcome;
    });
  };

  const noticeFor = (place: SavePlace) => {
    const active = saveNotice?.place === place ? saveNotice : undefined;
    const swap = active?.swap;
    return (
      <SaveNotice
        message={active?.message ?? ""}
        {...(swap === undefined || onReturnShelvedToPocket === undefined
          ? {}
          : {
              actionLabel: "しまった一文を手元に戻す",
              onAction: () => {
                // 押したボタンはすぐ消し（二度押さない）、結果の 1 行は書き終わってから出す
                setSaveNotice({ place, message: active?.message ?? "", swap: undefined });
                const back = noticeReturnFocusRef.current;
                if (back?.isConnected === true) back.focus();
                void onReturnShelvedToPocket(swap).then((outcome) => {
                  setSaveNotice({ place, message: outcome === "saved" ? SWAPPED_BACK_MESSAGE : describeNotSaved(outcome), swap: undefined });
                });
              },
            })}
      />
    );
  };

  // 前に控えた一行を、黙って置き換えない。違う一行があるときは、いまの一行を見せて確かめる（A-6）
  const [pendingClinicLine, setPendingClinicLine] = useState<string | undefined>(undefined);
  const setClinicLine = (line: string): void => {
    setPendingClinicLine(undefined);
    // 「セットしました」は書き終わってから出す
    void onSetClinicLine(line, module.patientCopy.headline).then((outcome) => {
      setStatusMessage(
        outcome === "saved" ? "「診察で見せる一行」へセットしました。今すぐポケットから大きく表示できます。" : describeNotSaved(outcome),
      );
    });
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
            // 押したかどうかではなく、いまポケットにあるかで表示する（戻ってきても二重に入れない・B-10）
            const inPocket = findSamePocketItem(pocketItems, module.patientCopy.whenUseful, line)?.pinnedInPocket === true;
            return (
              <li key={line} className="oneliner-row">
                <p className="oneliner-row__text">「{line}」</p>
                <button
                  type="button"
                  className="patient-btn patient-btn--primary"
                  onClick={() => {
                    void reportSave(
                      "lines",
                      onSaveToPocket(module.patientCopy.whenUseful, line, PATIENT_SHELF_LABELS[module.patientShelf], module.id),
                      "ポケットへ残しました。",
                    );
                  }}
                >
                  {inPocket ? <IconCheck /> : null}
                  {inPocket ? "ポケットにあります" : "ポケットへ残す"}
                </button>
              </li>
            );
          })}
        </ul>
        {noticeFor("lines")}
      </section>

      {/* 先に読むもの（1・2）のあとは、図・場面・音・言い換え・条件ミックスを、名前だけ見える形でたたむ（B-4） */}
      <section className="module-more" aria-labelledby={moreHeadingId}>
        <div className="section-head">
          <h3 id={moreHeadingId}>3. もう少し知りたいときに</h3>
          <p className="patient-note">必要なものだけ開いてください。開かなくても、上の一文はそのまま使えます。</p>
        </div>
        {profile !== undefined ? (
          <PatientMediaDeck
            module={module}
            profile={profile}
            safetyCopy={safetyCopy}
            soundOptIn={soundOptIn}
            onToggleSound={onToggleSound}
            onSaveOneLinerToPocket={(ifCond, thenAct, modId) =>
              reportSave(
                "rephrase",
                onSaveToPocket(ifCond, thenAct, PATIENT_SHELF_LABELS[module.patientShelf], modId),
                "言い換えた一文をポケットへ保存しました。",
              )
            }
            onOpenSupport={onOpenSupport}
            {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
            rephraseEndpoint={rephraseEndpoint}
            {...(rephraseFetchImpl === undefined ? {} : { rephraseFetchImpl })}
          />
        ) : null}
        {noticeFor("rephrase")}

        <ModuleFold title="条件ミックス" hint="生活の条件を重ねて、合いそうな一手を試す">
          <ConditionMixPanel
            module={module}
            introCopy={toneCopy.mixIntro}
            onRecordTriedMix={onRecordTriedMix}
            onSaveTakeaway={(ifCond, thenAct, tag, modId) =>
              reportSave("mix", onSaveToPocket(ifCond, thenAct, tag, modId), "条件ミックスの If-Then をポケットへ持ち帰りました。")
            }
          />
        </ModuleFold>
        {noticeFor("mix")}
      </section>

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
          {/* まだ開く先がないものを、開けるもののように見せない（B-2・D2「試作と書いて残す」） */}
          {patientSisterApps.some((app) => app.launchUrl === undefined) ? (
            <PrototypeNote>いまは名前だけを載せています。開く先は、まだありません。</PrototypeNote>
          ) : null}
          {patientSisterApps.map((app) => (
            <div key={app.appId} className="sister-box">
              <div className="pocket-item__meta">
                <strong>{app.displayName}</strong>
                <span className="patient-chip">{app.launchUrl === undefined ? "まだ開けません" : "独立アプリ"}</span>
              </div>
              <p className="patient-note">
                {app.launchUrl === undefined ? `使えるようになったら：${app.boundaryNotice}` : app.boundaryNotice}
              </p>
            </div>
          ))}
        </section>
      ) : null}
    </article>
  );
}

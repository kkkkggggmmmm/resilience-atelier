/**
 * 空間 3：アトリエの棚（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節 第 2 柱・第 6 節）。
 * - 壊れない蓄積：連続日数・進捗％・鍵アイコン・他者ランキングを一切持たず、
 *   保存済み If-Then・回復セッションの履歴・試した条件ミックスを静かに見返せる。
 * - 穏やかな習慣トリガー通知：初期設定は完全オフ。Web 未対応環境では失敗するフォームを出さず誠実に案内する。
 * - プライバシー管理：平文書き出し（JSON／読みやすいメモ .md ダウンロード）と、
 *   パスフレーズ保護の「暗号化バックアップ書き出し／読み込み」を明確に分けて提供する。
 */
import { useId, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { createEncryptedExportBundle, openEncryptedExportBundle } from "../../adapters/cryptoAdapter.ts";
import {
  createNotificationAdapter,
  UNSUPPORTED_NOTIFICATION_PLATFORM,
  type NotificationPlatform,
} from "../../adapters/notificationAdapter.ts";
import type { SyncTransport } from "../../adapters/syncAdapter.ts";
import { copyTextToClipboard } from "../../shell/clipboard.ts";
import { IconCheck, IconCopy } from "../../shell/icons.tsx";
import { RECOMMENDED_POCKET_PIN_LIMIT, type PatientStateSnapshot, type ToneVariantCopy } from "../model/types.ts";
import { PATIENT_MODULES, PATIENT_SCENARIOS, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";
import {
  exportPatientStateJson,
  parsePatientStateSnapshot,
  removePocketItemWithUndo,
  restorePocketItem,
  togglePocketPinWithReport,
  type DeletedPocketItem,
} from "../store/patientStore.ts";
import { PrototypeNote } from "../PrototypeNote.tsx";
import { SaveNotice, shortenLine } from "../pocket/SaveNotice.tsx";
import { EncryptedSyncPanel } from "./EncryptedSyncPanel.tsx";
import { PersistNote, type PersistStatus } from "./PersistNote.tsx";
import { hasAnyRecords, ReplaceRecordsConfirm } from "./ReplaceRecordsConfirm.tsx";
import type { ShelfSessionMemory } from "./sessionMemory.ts";

/** 「端末の記録をすべて消す」で、実際に消えたもの（画面には、消えたものだけを書く・A-3）。 */
export interface ClearAllOutcome {
  /** ポケット・棚・支え・診察の一行などの記録 */
  readonly recordsCleared: boolean;
  /** この端末の中にある同期用の暗号化コピー（消せた件数。消せなかったときは undefined） */
  readonly syncCopiesRemoved: number | undefined;
}

/** すべて消したあとに出す文。実際に消えたものだけを書き、消せなかったものは消せなかったと書く。 */
export function describeClearAllOutcome(outcome: ClearAllOutcome): { readonly ok: boolean; readonly message: string } {
  if (!outcome.recordsCleared) {
    return {
      ok: false,
      message:
        "消せませんでした。記録はこの端末に残っています。もう一度試すか、ブラウザの設定から、このサイトのデータを消してください。",
    };
  }
  if (outcome.syncCopiesRemoved === undefined) {
    return {
      ok: false,
      message:
        "この端末の記録は消しました。ただ、同期用の暗号化コピーを消せませんでした。下の「同期データの削除」から消してください。同期の鍵は閉じました。",
    };
  }
  if (outcome.syncCopiesRemoved > 0) {
    return {
      ok: true,
      message: `この端末の記録を消しました。この端末の中にあった同期用の暗号化コピー（${String(outcome.syncCopiesRemoved)} 件）も消し、同期の鍵を閉じました。`,
    };
  }
  return { ok: true, message: "この端末の記録を消しました。" };
}

export interface ShelfSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly syncTransport: SyncTransport;
  readonly notificationPlatform?: NotificationPlatform;
  readonly onStateChange: (next: PatientStateSnapshot) => void;
  readonly onClearAllLocal: () => Promise<ClearAllOutcome>;
  /** この起動中だけのメモリ（一度だけのリカバリキー・暗号化バックアップ・開いた同期）。ワークスペースが持つ。 */
  readonly sessionMemory: ShelfSessionMemory;
  readonly onSessionMemoryChange: Dispatch<SetStateAction<ShelfSessionMemory>>;
  /** 「この端末の記録を消さないで」とブラウザに頼んだ結果（A-8）。ワークスペースが持つ。 */
  readonly persistStatus: PersistStatus;
  readonly onRequestPersist: () => void;
}

const MODULE_TITLE_BY_ID = new Map(PATIENT_MODULES.map((mod) => [mod.id, mod.patientCopy.headline]));
const CONDITION_LABEL_BY_ID = new Map(PATIENT_SCENARIOS.conditions.map((cond) => [cond.id, cond.label]));

function formatLocalTimestamp(ms: number): string {
  try {
    const d = new Date(ms);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    const h = String(d.getHours()).padStart(2, "0");
    const min = String(d.getMinutes()).padStart(2, "0");
    return `${String(y)}/${m}/${day} ${h}:${min}`;
  } catch {
    return "";
  }
}

function buildReadableMarkdownExport(state: PatientStateSnapshot): string {
  const lines: string[] = [
    "# レジリエンス・アトリエ 手元の控え（端末内書き出し）",
    "",
    "※ このファイルは端末内の記録を読みやすく書き出した平文メモです。共有端末への保存や送信にはご注意ください。",
    "",
  ];
  if (state.clinicLine !== undefined) {
    lines.push("## 診察で見せる一行", `- ${state.clinicLine.text}`);
    if (state.clinicLine.contextNote !== undefined) {
      lines.push(`  - 補足：${state.clinicLine.contextNote}`);
    }
    lines.push("");
  }
  lines.push("## If-Then ポケット・棚の控え");
  if (state.pocketItems.length === 0) {
    lines.push("- まだ登録はありません。");
  } else {
    for (const item of state.pocketItems) {
      const place = item.pinnedInPocket ? "ポケット" : "棚";
      lines.push(`- [${place}] もし「${item.ifCondition}」→ まず「${item.thenAction}」`);
    }
  }
  lines.push("", "## 私を支えるもの");
  if (state.personalResources.length === 0) {
    lines.push("- まだ登録はありません。");
  } else {
    for (const res of state.personalResources) {
      lines.push(`- ${res.title}（${PERSONAL_RESOURCE_KIND_LABELS[res.kind]}）：${res.whenUseful}`);
    }
  }
  if (state.recoveryRecords.length > 0) {
    lines.push("", "## 休んだ記録（回復セッション）");
    for (const rec of state.recoveryRecords) {
      lines.push(`- ${formatLocalTimestamp(rec.completedAt)}：${rec.note}`);
    }
  }
  return lines.join("\n");
}

function triggerFileDownload(filename: string, content: string, mimeType: string): boolean {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") {
    return false;
  }
  try {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    window.setTimeout(() => {
      URL.revokeObjectURL(url);
    }, 1000);
    return true;
  } catch {
    return false;
  }
}

export function ShelfSpace({
  state,
  toneCopy,
  syncTransport,
  notificationPlatform = UNSUPPORTED_NOTIFICATION_PLATFORM,
  onStateChange,
  onClearAllLocal,
  sessionMemory,
  onSessionMemoryChange,
  persistStatus,
  onRequestPersist,
}: ShelfSpaceProps) {
  const accumulationId = useId();
  const notifId = useId();
  const notifTimeId = useId();
  const notifMsgId = useId();
  const privacyId = useId();
  const exportAreaId = useId();
  const encPassId = useId();
  const encOutId = useId();
  const encInId = useId();
  const encUnlockModeId = useId();
  const encUnlockSecretId = useId();

  const notificationAdapter = useMemo(() => createNotificationAdapter(notificationPlatform), [notificationPlatform]);
  const notificationsSupported = notificationPlatform.supported;
  const [notifSettings, setNotifSettings] = useState(() => notificationAdapter.settings());
  const [notifTime, setNotifTime] = useState("15:00");
  const [notifMessage, setNotifMessage] = useState("ひと息つける時間があれば、手元のメモを少しだけ見てみませんか。");
  const [notifStatus, setNotifStatus] = useState("");

  const [exportedText, setExportedText] = useState<string | undefined>(undefined);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  // 棚で消した 1 文は、次に消すまで「元に戻す」で戻せる（1 件だけ戻す・ほかの変更は巻き戻さない・A-6）
  const [shelfDeleted, setShelfDeleted] = useState<DeletedPocketItem | undefined>(undefined);
  // 「ポケットへ戻す」で上限を超えたとき、いちばん古い一文を棚へしまったことを黙らずに知らせる（B-10）
  const [pinNotice, setPinNotice] = useState("");
  const [clearFeedback, setClearFeedback] = useState<{ readonly ok: boolean; readonly message: string } | undefined>(undefined);

  // 別枠の暗号化バックアップ書き出し／復元（平文 JSON と明確に分離）
  const [encPassphrase, setEncPassphrase] = useState("");
  // 暗号化バックアップの中身とキーは、空間を移っても消えないようワークスペースのメモリに置く（B-9）
  const encBundleJson = sessionMemory.backupBundleJson;
  const encRecoveryKey = sessionMemory.backupRecoveryKey;
  const setEncBackup = (bundleJson: string | undefined, recoveryKey: string | undefined): void => {
    onSessionMemoryChange((prev) => ({ ...prev, backupBundleJson: bundleJson, backupRecoveryKey: recoveryKey }));
  };
  // 控えていないキーが残っているときは、戻ってきたときに暗号化バックアップの欄を開いておく
  const encDetailsOpenAtMount = useRef(encRecoveryKey !== undefined);
  const [encImportText, setEncImportText] = useState("");
  const [encUnlockMode, setEncUnlockMode] = useState<"passphrase" | "recoveryKey">("passphrase");
  const [encUnlockSecret, setEncUnlockSecret] = useState("");
  const [encBusy, setEncBusy] = useState(false);
  const [encStatus, setEncStatus] = useState("");
  const [encError, setEncError] = useState("");
  const [encKeyCopy, setEncKeyCopy] = useState<"idle" | "copied" | "failed">("idle");
  // 復号できたバックアップ。いまの記録があるときは、数を見せて確かめてから置き換える（A-6）
  const [pendingBackup, setPendingBackup] = useState<PatientStateSnapshot | undefined>(undefined);

  return (
    <div className="patient-space">
      <section className="patient-section" aria-labelledby={accumulationId}>
        <div className="section-head">
          <h2 id={accumulationId}>これまでの記録</h2>
          <p className="patient-note">{toneCopy.shelfIntro}</p>
          {/* 保存の約束は事実の範囲で（ブラウザは、長く開かないサイトの保存を消すことがある） */}
          <p className="patient-note shelf-storage-note">
            記録は、この端末のブラウザの中だけに保存しています。長いあいだ開かないと、ブラウザが消すことがあります（iPhone の Safari
            では、7 日ほど開かないと消えることがあります）。ホーム画面に追加して使うか、下の「暗号化バックアップ」で控えを残しておくと安心です。
          </p>
          <PersistNote status={persistStatus} onRequest={onRequestPersist} />
        </div>

        <dl className="shelf-stats">
          <div className="shelf-stat">
            <dt>手元に残した If-Then</dt>
            <dd>{state.pocketItems.length} 文</dd>
          </div>
          <div className="shelf-stat">
            <dt>私を支えるもの</dt>
            <dd>{state.personalResources.length} 件</dd>
          </div>
          <div className="shelf-stat">
            <dt>試した条件ミックス</dt>
            <dd>{state.triedMixes.length} 通り</dd>
          </div>
          <div className="shelf-stat">
            <dt>回復セッション（休んだ記録）</dt>
            <dd>{state.recoveryRecords.length} 回</dd>
          </div>
        </dl>

        {state.pocketItems.length > 0 ? (
          <ul className="pocket-list">
            {state.pocketItems.map((item) => (
              <li key={item.id} className="pocket-item">
                <div className="pocket-item__meta">
                  <span className="patient-chip">{item.pinnedInPocket ? "ポケットにピン留め中" : "棚に保管中"}</span>
                  {item.settingTag !== undefined ? <span className="patient-chip">{item.settingTag}</span> : null}
                </div>
                <p className="pocket-item__if">
                  <strong>もし：</strong>
                  {item.ifCondition}
                </p>
                <p className="pocket-item__then">
                  <strong>まず：</strong>
                  {item.thenAction}
                </p>
                <div className="patient-btn-row">
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      const report = togglePocketPinWithReport(state, item.id);
                      onStateChange(report.next);
                      const moved = report.movedToShelf[0];
                      setPinNotice(
                        item.pinnedInPocket
                          ? "棚へしまいました（消えていません）。"
                          : moved === undefined
                            ? "ポケットへ戻しました。"
                            : `ポケットへ戻しました。手元は ${String(RECOMMENDED_POCKET_PIN_LIMIT)} 件までなので、いちばん古い一文「${shortenLine(moved.thenAction)}」を棚へしまいました（消えていません）。`,
                      );
                    }}
                  >
                    {item.pinnedInPocket ? "棚へしまう" : "ポケットへ戻す"}
                  </button>
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      const removed = removePocketItemWithUndo(state, item.id);
                      onStateChange(removed.next);
                      setShelfDeleted(removed.deleted);
                    }}
                  >
                    消す
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="patient-note">保存された If-Then はまだありません。気に入った一文だけ、いつでも残せます。</p>
        )}

        <SaveNotice message={pinNotice} />

        {shelfDeleted !== undefined ? (
          <div className="patient-status patient-status--notice shelf-undo" role="status">
            <span>一文を消しました。</span>
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                onStateChange(restorePocketItem(state, shelfDeleted));
                setShelfDeleted(undefined);
              }}
            >
              元に戻す
            </button>
          </div>
        ) : null}

        {state.recoveryRecords.length > 0 ? (
          <div className="shelf-history-block">
            <h3>休んだ記録（回復セッション）</h3>
            <ul className="shelf-timeline">
              {state.recoveryRecords.slice(0, 8).map((rec) => (
                <li key={rec.id} className="shelf-timeline__item">
                  <span className="shelf-timeline__date">{formatLocalTimestamp(rec.completedAt)}</span>
                  <span className="shelf-timeline__body">{rec.note}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}

        {state.triedMixes.length > 0 ? (
          <div className="shelf-history-block">
            <h3>試した条件ミックスの控え</h3>
            <ul className="shelf-timeline">
              {state.triedMixes.slice(0, 10).map((mix) => (
                <li key={mix.id} className="shelf-timeline__item">
                  <span className="patient-chip">{CONDITION_LABEL_BY_ID.get(mix.conditionId) ?? mix.conditionId}</span>
                  <span className="shelf-timeline__body">{MODULE_TITLE_BY_ID.get(mix.moduleId) ?? mix.moduleId}</span>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>

      <section className="patient-card" aria-labelledby={notifId}>
        <div className="patient-card__head">
          <h3 id={notifId}>{notificationsSupported ? "穏やかなお知らせ（任意・はじめはオフ）" : "穏やかなお知らせ（試作）"}</h3>
          <span className="patient-chip">{notifSettings.enabled ? "オン" : "オフ"}</span>
        </div>
        {!notificationsSupported ? (
          <PrototypeNote>このブラウザでは、決まった時刻にお知らせを出せません。スマホのアプリ版で使えるようにする予定です。</PrototypeNote>
        ) : null}
        <p className="patient-note">
          {notifSettings.enabled && notifSettings.reminder !== undefined
            ? `いまのお知らせ：毎日 ${notifSettings.reminder.time}「${notifSettings.reminder.message}」（見なくても、重ねて送りません）`
            : "いまのお知らせ：オフ（はじめはオフです）。希望するときだけ、時刻と責めない一文を選べます。"}
        </p>

        {!notificationsSupported ? null : notifSettings.enabled ? (
          <button
            type="button"
            className="patient-btn"
            onClick={() => {
              void notificationAdapter.optOut().then((next) => {
                setNotifSettings(next);
                setNotifStatus("通知をオフにして予定を取り消しました。");
              });
            }}
          >
            1 タップで通知をオフにする
          </button>
        ) : (
          <form
            className="patient-form"
            onSubmit={(event) => {
              event.preventDefault();
              void notificationAdapter.optIn({ time: notifTime, message: notifMessage }).then((res) => {
                if (!res.ok) {
                  setNotifStatus(
                    res.error === "invalid_time"
                      ? "時刻を「21:30」のように入れてください。"
                      : res.error === "invalid_message"
                        ? "責めない一文を、1 行・60 字以内で入れてください。"
                        : res.error === "permission_denied"
                          ? "お知らせを設定できませんでした。端末の設定で、お知らせが止められているようです。"
                          : "お知らせを設定できませんでした。いまの端末では使えないようです。",
                  );
                  return;
                }
                setNotifSettings(res.value);
                setNotifStatus("穏やかな通知を 1 件だけ設定しました。いつでも 1 タップで解除できます。");
              });
            }}
          >
            <div className="patient-field">
              <label htmlFor={notifTimeId}>通知したい時刻（24 時間表記）</label>
              <input
                id={notifTimeId}
                type="time"
                value={notifTime}
                onChange={(event) => {
                  setNotifTime(event.target.value);
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={notifMsgId}>責めない短い一文（60 字以内）</label>
              <input
                id={notifMsgId}
                type="text"
                maxLength={60}
                value={notifMessage}
                onChange={(event) => {
                  setNotifMessage(event.target.value);
                }}
              />
            </div>
            <button type="submit" className="patient-btn">
              この内容で通知を希望する
            </button>
          </form>
        )}

        {notifStatus !== "" ? (
          <p className="patient-status patient-status--notice" role="status">
            {notifStatus}
          </p>
        ) : null}
      </section>

      <section className="patient-card" aria-labelledby={privacyId}>
        <div className="patient-card__head">
          <h3 id={privacyId}>この端末の記録（書き出す・暗号化して控える・すべて消す）</h3>
          <span className="patient-chip">この端末の中だけ</span>
        </div>
        <p className="patient-note">
          記録はこの端末の中だけに保存し、医療者版や外部の AI の学習には使いません。書き出すときは、そのまま読める形と、合言葉で守る暗号化した控えの 2 通りから選べます。
        </p>
        <div className="patient-btn-row">
          <button
            type="button"
            className="patient-btn"
            onClick={() => {
              setExportedText(exportPatientStateJson(state));
            }}
          >
            端末の記録を書き出す
          </button>
          <button
            type="button"
            className="patient-btn"
            onClick={() => {
              const md = buildReadableMarkdownExport(state);
              const okDl = triggerFileDownload("resilience-atelier-memo.md", md, "text/markdown;charset=utf-8");
              setClearFeedback({
                ok: true,
                message: okDl
                  ? "読みやすいメモのファイルを、この端末へ保存しました（暗号化していないので、ファイルを開けばだれでも読めます）。"
                  : "この環境ではファイル保存に対応していないため、「端末の記録を書き出す」から控えをコピーしてください。",
              });
            }}
          >
            読みやすいメモとして保存
          </button>
          {confirmClearAll ? (
            <>
              <p className="patient-note clear-all-scope">
                消すもの：この端末の記録（ポケット・棚・私を支えるもの・診察で見せる一行・支援先に控えた自分の連絡先）と、この端末の中にある同期用の暗号化コピー。開いている同期の鍵も閉じます。書き出して保存したファイルは消えません。
              </p>
              <button
                type="button"
                className="patient-btn patient-btn--danger"
                onClick={() => {
                  void onClearAllLocal().then((outcome) => {
                    setConfirmClearAll(false);
                    if (outcome.recordsCleared) {
                      setExportedText(undefined);
                    }
                    setClearFeedback(describeClearAllOutcome(outcome));
                  });
                }}
              >
                本当に端末の記録をすべて消す
              </button>
              <button
                type="button"
                className="patient-btn"
                onClick={() => {
                  setConfirmClearAll(false);
                }}
              >
                やめる
              </button>
            </>
          ) : (
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                setConfirmClearAll(true);
              }}
            >
              端末の記録をすべて消す
            </button>
          )}
        </div>

        {exportedText !== undefined ? (
          <div className="patient-field">
            <label htmlFor={exportAreaId}>書き出した記録（暗号化していない、そのまま読める形）</label>
            <textarea id={exportAreaId} readOnly rows={6} value={exportedText} />
            <div className="patient-btn-row">
              <button
                type="button"
                className="patient-btn"
                onClick={() => {
                  triggerFileDownload("resilience-atelier-backup.json", exportedText, "application/json;charset=utf-8");
                }}
              >
                ファイルとして保存
              </button>
            </div>
          </div>
        ) : null}

        <details className="patient-details" open={encDetailsOpenAtMount.current ? true : undefined}>
          <summary>暗号化バックアップを書き出す・読み込む（15 文字以上の合言葉で守ります）</summary>
          <p className="patient-note">
            クラウド同期を使わずに別端末へ移すための、端末内暗号化ファイルです。15 文字以上の合言葉と 40 字のリカバリキーで保護します。
          </p>
          <form
            className="patient-form"
            onSubmit={(event) => {
              event.preventDefault();
              setEncBusy(true);
              setEncError("");
              setEncStatus("");
              void createEncryptedExportBundle({ passphrase: encPassphrase, payload: state }).then((res) => {
                setEncBusy(false);
                if (!res.ok) {
                  setEncError(
                    res.error === "weak_passphrase"
                      ? "暗号化バックアップの合言葉は、よく使われる語を避けて 15 文字以上にしてください。"
                      : "暗号化バックアップを作れませんでした。このブラウザでは、暗号化の仕組みが使えないことがあります。",
                  );
                  return;
                }
                const serialized = JSON.stringify(res.value.bundle, null, 2);
                setEncBackup(serialized, res.value.recoveryKey);
                setEncKeyCopy("idle");
                setEncPassphrase("");
                setEncStatus("暗号化バックアップを作成しました（中身は合言葉または下の 40 字キーがないと読めません）。");
              });
            }}
          >
            <div className="patient-field">
              <label htmlFor={encPassId}>バックアップ用の合言葉（15 文字以上）</label>
              <input
                id={encPassId}
                type="password"
                autoComplete="new-password"
                value={encPassphrase}
                placeholder="例：静かな朝の散歩と青いマグカップ"
                onChange={(event) => {
                  setEncPassphrase(event.target.value);
                }}
              />
            </div>
            <button type="submit" className="patient-btn patient-btn--primary" disabled={encBusy}>
              {encBusy ? "暗号化しています…" : "暗号化バックアップを作成する"}
            </button>
          </form>

          {encRecoveryKey !== undefined ? (
            <div className="recovery-key-box">
              <p className="recovery-key-box__title">バックアップ用リカバリキー（一度だけ表示）</p>
              <p className="recovery-key-box__value">{encRecoveryKey}</p>
              <div className="patient-btn-row">
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    void copyTextToClipboard(encRecoveryKey).then((copied) => {
                      setEncKeyCopy(copied ? "copied" : "failed");
                      if (copied) {
                        window.setTimeout(() => {
                          setEncKeyCopy((cur) => (cur === "copied" ? "idle" : cur));
                        }, 2200);
                      }
                    });
                  }}
                >
                  {encKeyCopy === "copied" ? <IconCheck /> : <IconCopy />}
                  {encKeyCopy === "copied" ? "コピー済み" : "キーをコピー"}
                </button>
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    setEncBackup(encBundleJson, undefined);
                    setEncKeyCopy("idle");
                  }}
                >
                  控えたので閉じる
                </button>
              </div>
              {encKeyCopy === "failed" ? (
                <p className="patient-error" role="alert">
                  コピーできませんでした。上の 40 字のキーを、紙などにそのまま書き写してください。
                </p>
              ) : null}
            </div>
          ) : null}

          {encBundleJson !== undefined ? (
            <div className="patient-field">
              <label htmlFor={encOutId}>暗号化バックアップのデータ</label>
              <textarea id={encOutId} readOnly rows={4} value={encBundleJson} />
              <div className="patient-btn-row">
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    triggerFileDownload(
                      "resilience-atelier-encrypted-backup.json",
                      encBundleJson,
                      "application/json;charset=utf-8",
                    );
                  }}
                >
                  暗号化ファイルを保存
                </button>
              </div>
            </div>
          ) : null}

          <form
            className="patient-form"
            onSubmit={(event) => {
              event.preventDefault();
              setEncBusy(true);
              setEncError("");
              setEncStatus("");
              setPendingBackup(undefined);
              let parsed: unknown;
              try {
                parsed = JSON.parse(encImportText) as unknown;
              } catch {
                setEncBusy(false);
                setEncError("暗号化バックアップのデータを読み取れませんでした。書き出したときの文字を、はじめから終わりまで、そのまま貼り付けてください。");
                return;
              }
              const secret =
                encUnlockMode === "passphrase"
                  ? ({ kind: "passphrase", passphrase: encUnlockSecret } as const)
                  : ({ kind: "recoveryKey", recoveryKey: encUnlockSecret } as const);
              void openEncryptedExportBundle({
                rawBundle: parsed,
                secret,
                parseSnapshot: parsePatientStateSnapshot,
              }).then((res) => {
                setEncBusy(false);
                if (!res.ok) {
                  setEncError("復号できませんでした。合言葉・リカバリキーまたはデータ内容をお確かめください（手元の記録はそのまま残っています）。");
                  return;
                }
                setEncUnlockSecret("");
                // いまの記録があるときは、黙って置き換えない
                if (hasAnyRecords(state)) {
                  setPendingBackup(res.value);
                  return;
                }
                onStateChange(res.value);
                setEncStatus("暗号化バックアップを端末内で復号し、記録を読み込みました。");
              });
            }}
          >
            <h4>暗号化バックアップを読み込む</h4>
            <div className="patient-field">
              <label htmlFor={encInId}>暗号化バックアップのデータを貼り付け</label>
              <textarea
                id={encInId}
                rows={4}
                value={encImportText}
                onChange={(event) => {
                  setEncImportText(event.target.value);
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={encUnlockModeId}>復号に使うもの</label>
              <select
                id={encUnlockModeId}
                value={encUnlockMode}
                onChange={(event) => {
                  setEncUnlockMode(event.target.value as "passphrase" | "recoveryKey");
                }}
              >
                <option value="passphrase">合言葉</option>
                <option value="recoveryKey">40 字のリカバリキー</option>
              </select>
            </div>
            <div className="patient-field">
              <label htmlFor={encUnlockSecretId}>{encUnlockMode === "passphrase" ? "合言葉" : "リカバリキー"}</label>
              <input
                id={encUnlockSecretId}
                type={encUnlockMode === "passphrase" ? "password" : "text"}
                value={encUnlockSecret}
                onChange={(event) => {
                  setEncUnlockSecret(event.target.value);
                }}
              />
            </div>
            <button type="submit" className="patient-btn" disabled={encBusy || encImportText.trim() === "" || pendingBackup !== undefined}>
              端末内で復号して復元する
            </button>
          </form>

          {pendingBackup !== undefined ? (
            <ReplaceRecordsConfirm
              current={state}
              incoming={pendingBackup}
              sourceLabel="暗号化バックアップ"
              onConfirm={() => {
                onStateChange(pendingBackup);
                setPendingBackup(undefined);
                setEncStatus("暗号化バックアップを端末内で復号し、記録を置き換えました。");
              }}
              onCancel={() => {
                setPendingBackup(undefined);
                setEncStatus("読み込みをやめました。いまの記録はそのままです。");
              }}
            />
          ) : null}

          {encStatus !== "" ? (
            <p className="patient-status patient-status--notice" role="status">
              {encStatus}
            </p>
          ) : null}
          {encError !== "" ? (
            <p className="patient-error" role="alert">
              {encError}
            </p>
          ) : null}
        </details>

        {clearFeedback !== undefined ? (
          clearFeedback.ok ? (
            <p className="patient-status patient-status--notice" role="status">
              {clearFeedback.message}
            </p>
          ) : (
            <p className="patient-error" role="alert">
              {clearFeedback.message}
            </p>
          )
        ) : null}
      </section>

      <EncryptedSyncPanel
        state={state}
        transport={syncTransport}
        onRestoredState={onStateChange}
        memory={sessionMemory}
        onMemoryChange={onSessionMemoryChange}
      />
    </div>
  );
}

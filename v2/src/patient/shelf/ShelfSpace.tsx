/**
 * 空間 3：アトリエの棚（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節 第 2 柱・第 6 節）。
 * - 壊れない蓄積：連続日数・進捗％・鍵アイコン・他者ランキングを一切持たず、
 *   保存済み If-Then・回復セッションの履歴・試した条件ミックスを静かに見返せる。
 * - 穏やかな習慣トリガー通知：初期設定は完全オフ。Web 未対応環境では失敗するフォームを出さず誠実に案内する。
 * - プライバシー管理：平文書き出し（JSON／読みやすいメモ .md ダウンロード）と、
 *   パスフレーズ保護の「暗号化バックアップ書き出し／読み込み」を明確に分けて提供する。
 */
import { useId, useMemo, useState } from "react";
import { createEncryptedExportBundle, openEncryptedExportBundle } from "../../adapters/cryptoAdapter.ts";
import {
  createNotificationAdapter,
  UNSUPPORTED_NOTIFICATION_PLATFORM,
  type NotificationPlatform,
} from "../../adapters/notificationAdapter.ts";
import type { SyncTransport } from "../../adapters/syncAdapter.ts";
import { IconCheck, IconCopy } from "../../shell/icons.tsx";
import type { PatientStateSnapshot, ToneVariantCopy } from "../model/types.ts";
import { PATIENT_MODULES, PATIENT_SCENARIOS, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";
import {
  exportPatientStateJson,
  parsePatientStateSnapshot,
  removePocketItem,
  togglePocketPin,
} from "../store/patientStore.ts";
import { EncryptedSyncPanel } from "./EncryptedSyncPanel.tsx";

export interface ShelfSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly syncTransport: SyncTransport;
  readonly notificationPlatform?: NotificationPlatform;
  readonly onStateChange: (next: PatientStateSnapshot) => void;
  readonly onClearAllLocal: () => Promise<void>;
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
  const [clearFeedback, setClearFeedback] = useState("");

  // 別枠の暗号化バックアップ書き出し／復元（平文 JSON と明確に分離）
  const [encPassphrase, setEncPassphrase] = useState("");
  const [encBundleJson, setEncBundleJson] = useState<string | undefined>(undefined);
  const [encRecoveryKey, setEncRecoveryKey] = useState<string | undefined>(undefined);
  const [encImportText, setEncImportText] = useState("");
  const [encUnlockMode, setEncUnlockMode] = useState<"passphrase" | "recoveryKey">("passphrase");
  const [encUnlockSecret, setEncUnlockSecret] = useState("");
  const [encBusy, setEncBusy] = useState(false);
  const [encStatus, setEncStatus] = useState("");
  const [encError, setEncError] = useState("");
  const [encKeyCopied, setEncKeyCopied] = useState(false);

  return (
    <div className="patient-space">
      <section className="patient-section" aria-labelledby={accumulationId}>
        <div className="section-head">
          <h2 id={accumulationId}>壊れない蓄積（お休みしても消えません）</h2>
          <p className="patient-note">{toneCopy.shelfIntro}</p>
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
                      onStateChange(togglePocketPin(state, item.id));
                    }}
                  >
                    {item.pinnedInPocket ? "棚へしまう" : "ポケットへ戻す"}
                  </button>
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      onStateChange(removePocketItem(state, item.id));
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
          <h3 id={notifId}>穏やかな習慣トリガー通知（任意・初期オフ）</h3>
          <span className="patient-chip">{notifSettings.enabled ? "オン" : "オフ"}</span>
        </div>
        <p className="patient-note">
          {notifSettings.enabled && notifSettings.reminder !== undefined
            ? `現在の通知：毎日 ${notifSettings.reminder.time}「${notifSettings.reminder.message}」（追撃通知なし）`
            : "現在の通知：オフ（初期設定は完全オフ）。希望するときだけ時刻と責めない一文を選べます。"}
        </p>

        {!notificationsSupported ? (
          <p className="patient-note">
            現在の Web ブラウザ環境ではローカル定時通知に対応していないため、オフのまま静かに保っています（将来のモバイルアプリ版で対応予定です）。
          </p>
        ) : notifSettings.enabled ? (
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
                  setNotifStatus(`通知を設定できませんでした（${res.error}）。`);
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
          <h3 id={privacyId}>端末内の記録管理（書き出し・暗号化控え・2 ステップ全削除）</h3>
          <span className="patient-chip">ローカルファースト</span>
        </div>
        <p className="patient-note">
          記録はこの端末の中だけに保存され、医療者版や外部 AI の学習には一切使われません。平文書き出しとパスフレーズ保護の暗号化控えは別枠で選べます。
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
              setClearFeedback(
                okDl
                  ? "読みやすいメモファイル（.md・平文）を端末へ保存しました。"
                  : "この環境ではファイル保存に対応していないため、「端末の記録を書き出す」から控えをコピーしてください。",
              );
            }}
          >
            読みやすいメモ（.md）を保存
          </button>
          {confirmClearAll ? (
            <>
              <button
                type="button"
                className="patient-btn patient-btn--danger"
                onClick={() => {
                  void onClearAllLocal().then(() => {
                    setConfirmClearAll(false);
                    setExportedText(undefined);
                    setClearFeedback("端末内の記録をすべて消しました。");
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
            <label htmlFor={exportAreaId}>書き出した記録（JSON）（平文）</label>
            <textarea id={exportAreaId} readOnly rows={6} value={exportedText} />
            <div className="patient-btn-row">
              <button
                type="button"
                className="patient-btn"
                onClick={() => {
                  triggerFileDownload("resilience-atelier-backup.json", exportedText, "application/json;charset=utf-8");
                }}
              >
                JSON ファイルとして保存
              </button>
            </div>
          </div>
        ) : null}

        <details className="patient-details">
          <summary>暗号化バックアップを書き出す・読み込む（平文とは別・15 文字以上の合言葉）</summary>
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
                      : `暗号化バックアップを作成できませんでした（${res.error}）。`,
                  );
                  return;
                }
                const serialized = JSON.stringify(res.value.bundle, null, 2);
                setEncBundleJson(serialized);
                setEncRecoveryKey(res.value.recoveryKey);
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
                    try {
                      void (navigator.clipboard as Clipboard | undefined)?.writeText(encRecoveryKey);
                    } catch {
                      // ignore
                    }
                    setEncKeyCopied(true);
                    window.setTimeout(() => {
                      setEncKeyCopied(false);
                    }, 2200);
                  }}
                >
                  {encKeyCopied ? <IconCheck /> : <IconCopy />}
                  {encKeyCopied ? "コピー済み" : "キーをコピー"}
                </button>
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    setEncRecoveryKey(undefined);
                  }}
                >
                  控えたので閉じる
                </button>
              </div>
            </div>
          ) : null}

          {encBundleJson !== undefined ? (
            <div className="patient-field">
              <label htmlFor={encOutId}>暗号化バックアップデータ（JSON）</label>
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
              let parsed: unknown;
              try {
                parsed = JSON.parse(encImportText) as unknown;
              } catch {
                setEncBusy(false);
                setEncError("暗号化バックアップの JSON 形式を読み取れませんでした。");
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
                onStateChange(res.value);
                setEncStatus("暗号化バックアップを端末内で復号し、記録を読み込みました。");
              });
            }}
          >
            <h4>暗号化バックアップを読み込む</h4>
            <div className="patient-field">
              <label htmlFor={encInId}>暗号化バックアップ JSON を貼り付け</label>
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
            <button type="submit" className="patient-btn" disabled={encBusy || encImportText.trim() === ""}>
              端末内で復号して復元する
            </button>
          </form>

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

        {clearFeedback !== "" ? (
          <p className="patient-status patient-status--notice" role="status">
            {clearFeedback}
          </p>
        ) : null}
      </section>

      <EncryptedSyncPanel state={state} transport={syncTransport} onRestoredState={onStateChange} />
    </div>
  );
}

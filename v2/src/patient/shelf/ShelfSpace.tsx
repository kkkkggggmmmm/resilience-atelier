/**
 * 空間 3：アトリエの棚（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節 第 2 柱・第 6 節）。
 * - 壊れない蓄積：連続日数・進捗％・鍵アイコン・他者ランキングを一切持たず、自分の工夫と支えが消えずに残る。
 * - 穏やかな習慣トリガー通知：初期設定は完全オフ。時刻と責めない文面を本人が選び、1 タップで解除できる。
 * - プライバシー管理：端末内記録の JSON 書き出し・2 ステップ全削除・任意アカウント E2E 暗号化同期。
 */
import { useId, useMemo, useState } from "react";
import {
  createNotificationAdapter,
  UNSUPPORTED_NOTIFICATION_PLATFORM,
  type NotificationPlatform,
} from "../../adapters/notificationAdapter.ts";
import type { SyncTransport } from "../../adapters/syncAdapter.ts";
import type { PatientStateSnapshot, ToneVariantCopy } from "../model/types.ts";
import { exportPatientStateJson, removePocketItem, togglePocketPin } from "../store/patientStore.ts";
import { EncryptedSyncPanel } from "./EncryptedSyncPanel.tsx";

export interface ShelfSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly syncTransport: SyncTransport;
  readonly notificationPlatform?: NotificationPlatform;
  readonly onStateChange: (next: PatientStateSnapshot) => void;
  readonly onClearAllLocal: () => Promise<void>;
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

  const notificationAdapter = useMemo(() => createNotificationAdapter(notificationPlatform), [notificationPlatform]);
  const [notifSettings, setNotifSettings] = useState(() => notificationAdapter.settings());
  const [notifTime, setNotifTime] = useState("15:00");
  const [notifMessage, setNotifMessage] = useState("ひと息つける時間があれば、手元のメモを少しだけ見てみませんか。");
  const [notifStatus, setNotifStatus] = useState("");

  const [exportedText, setExportedText] = useState<string | undefined>(undefined);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearFeedback, setClearFeedback] = useState("");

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

        {notifSettings.enabled ? (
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
                    res.error === "unsupported"
                      ? "現在の Web ブラウザ環境ではローカル定時通知に対応していないため、オフのまま保っています（将来のモバイル版で対応予定）。"
                      : `通知を設定できませんでした（${res.error}）。`,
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
          <h3 id={privacyId}>端末内の記録管理（書き出し・2 ステップ全削除）</h3>
          <span className="patient-chip">ローカルファースト</span>
        </div>
        <p className="patient-note">
          記録はこの端末の中（IndexedDB）だけに保存され、医療者版や外部 AI の学習には一切使われません。いつでも書き出し・全削除ができます。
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
            <label htmlFor={exportAreaId}>書き出した記録（JSON）</label>
            <textarea id={exportAreaId} readOnly rows={6} value={exportedText} />
          </div>
        ) : null}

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

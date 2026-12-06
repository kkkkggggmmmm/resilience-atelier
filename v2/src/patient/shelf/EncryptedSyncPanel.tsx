/**
 * 任意アカウント・ゼロ知識 E2E 暗号化同期パネル（U01 ＆ spec/SPEC-architecture-and-roadmap.md 第 3 節）。
 * - 同期は既定オフ。ローカル端末内プレビューを「クラウド保存済み」と誤表示しない。
 * - 将来の外部同期（Passkey 本人確認と合言葉・40 字復号鍵の分離）における状態の違い
 *   （ログイン済み／復号ロック中・鍵紛失時の再初期化・保存失敗・別端末競合の手動比較・送信結果不明の再確認・削除確認）
 *   を平易な日本語で明確に示す。
 * - リカバリキー（40 文字）は 1 回限り表示＋1 タップコピー付き、どこにも保存しない。
 */
import { useId, useState } from "react";
import type { SyncTransport } from "../../adapters/syncAdapter.ts";
import { IconCheck, IconCopy } from "../../shell/icons.tsx";
import type { PatientStateSnapshot } from "../model/types.ts";
import {
  deleteCloudVault,
  pullAndDecryptSnapshot,
  pushEncryptedSnapshot,
  resetCloudVaultAndReinit,
  setupEncryptedSync,
  type EncryptedSyncError,
  type SyncSession,
} from "../store/encryptedSync.ts";

export interface EncryptedSyncPanelProps {
  readonly state: PatientStateSnapshot;
  readonly transport: SyncTransport;
  readonly onRestoredState: (restored: PatientStateSnapshot) => void;
}

function errorText(error: EncryptedSyncError): string {
  switch (error) {
    case "weak_passphrase":
      return "合言葉は 8 文字以上で入力してください（空白だけは使えません。将来のクラウド同期では 15 文字以上が必要です）。";
    case "invalid_nickname":
      return "ニックネームは半角英数字・ハイフン・アンダースコアで 3〜32 文字にしてください。";
    case "invalid_recovery_key":
      return "リカバリキーの形式が合わないか、打ち間違いがあります。";
    case "wrong_secret":
      return "合言葉またはリカバリキーが一致しませんでした。手元の記録はそのまま残っています。";
    case "vault_not_found":
      return "そのニックネームの暗号化データが見つかりませんでした。";
    case "not_configured":
      return "本番のクラウド同期サーバーはまだ接続されていません。アカウントなし・端末内保存のまま安心して使えます。";
    case "crypto_unavailable":
      return "このブラウザ環境では暗号化機能（Web Crypto）が使えないため、同期を実行できません。";
    default:
      return `同期処理を完了できませんでした（${error}）。手元の記録は端末内に残っています。`;
  }
}

export function EncryptedSyncPanel({ state, transport, onRestoredState }: EncryptedSyncPanelProps) {
  const headingId = useId();
  const nickId = useId();
  const passId = useId();
  const unlockNickId = useId();
  const unlockModeId = useId();
  const unlockSecretId = useId();

  const [nickname, setNickname] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [session, setSession] = useState<SyncSession | undefined>(undefined);
  const [oneTimeRecoveryKey, setOneTimeRecoveryKey] = useState<string | undefined>(undefined);
  const [keyCopied, setKeyCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [unlockNick, setUnlockNick] = useState("");
  const [unlockMode, setUnlockMode] = useState<"passphrase" | "recoveryKey">("passphrase");
  const [unlockSecret, setUnlockSecret] = useState("");
  const [confirmDeleteVault, setConfirmDeleteVault] = useState(false);

  const isLocalPreview = transport.mode === "local_preview";

  return (
    <section className="patient-card" aria-labelledby={headingId}>
      <div className="patient-card__head">
        <h3 id={headingId}>任意アカウント・E2E 暗号化同期</h3>
        <span className="patient-chip">
          {isLocalPreview
            ? "端末内プレビュー（クラウド未接続・この端末のみ）"
            : "クラウド同期オフ（端末内保存のみ）"}
        </span>
      </div>
      <p className="patient-note">
        アカウント作成は任意で、初期状態では同期オフです。同期を使う場合も、端末の中で暗号化してから送るため、運営者やサーバーからは中身を読めません。
      </p>
      <p className="patient-note">
        {isLocalPreview
          ? "※ 現在はお試し用の端末内プレビューです。外部クラウドへは送信されず、他端末への自動保存も行われません。"
          : "※ 現在クラウド同期サーバーは未接続です。端末内保存と暗号化バックアップ書き出しをそのまま利用できます。"}
      </p>

      <div className="sync-state-strip" role="region" aria-label="同期の現在状態と 2 つの鍵の分離">
        <dl className="sync-state-grid">
          <div className="sync-state-cell">
            <dt>クラウド接続</dt>
            <dd>{isLocalPreview ? "未接続（端末内プレビュー）" : "オフ（端末内保存のみ）"}</dd>
          </div>
          <div className="sync-state-cell">
            <dt>本人確認ログイン（将来の Passkey）</dt>
            <dd>未接続（ログイン不要で利用中）</dd>
          </div>
          <div className="sync-state-cell">
            <dt>中身を開く鍵（合言葉・40 字キー）</dt>
            <dd>{session === undefined ? "ロック中（未設定または閉じています）" : `開いています（${session.nickname}・この起動中のみ）`}</dd>
          </div>
        </dl>
      </div>

      {oneTimeRecoveryKey !== undefined ? (
        <div className="recovery-key-box" role="region" aria-label="1 回限りのリカバリキー">
          <p className="recovery-key-box__title">40 字のリカバリキー（一度だけ表示します・紙やパスワード管理アプリに控えてください）</p>
          <p className="recovery-key-box__value" data-testid="one-time-recovery-key">
            {oneTimeRecoveryKey}
          </p>
          <p className="patient-note">
            このキーと合言葉は端末にもサーバーにも保存しません。紛失した場合は下の「鍵紛失時：同期データを破棄して手元から作り直す」で再作成できます。
          </p>
          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              onClick={() => {
                try {
                  void (navigator.clipboard as Clipboard | undefined)?.writeText(oneTimeRecoveryKey);
                } catch {
                  // ignore
                }
                setKeyCopied(true);
                window.setTimeout(() => {
                  setKeyCopied(false);
                }, 2200);
              }}
            >
              {keyCopied ? <IconCheck /> : <IconCopy />}
              {keyCopied ? "コピー済み" : "リカバリキーをコピー"}
            </button>
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                setOneTimeRecoveryKey(undefined);
              }}
            >
              控えたので表示を閉じる
            </button>
          </div>
        </div>
      ) : null}

      {session === undefined ? (
        <form
          className="patient-form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setErrorMsg("");
            setStatus("");
            void setupEncryptedSync({
              nickname,
              passphrase,
              snapshot: state,
              transport,
            }).then((res) => {
              setBusy(false);
              if (!res.ok) {
                setErrorMsg(errorText(res.error));
                return;
              }
              setSession({
                nickname: res.value.nickname,
                keyring: res.value.keyring,
                dataKey: res.value.dataKey,
                lastSyncedAt: res.value.lastSyncedAt,
              });
              setOneTimeRecoveryKey(res.value.recoveryKey);
              setPassphrase("");
              setStatus(
                isLocalPreview
                  ? `「${res.value.nickname}」の端末内暗号化ボールトを作成しました（ローカルプレビュー保存・クラウド未送信）。`
                  : `「${res.value.nickname}」の暗号化ボールトを作成しました。`,
              );
            });
          }}
        >
          <div className="patient-field">
            <label htmlFor={nickId}>ニックネーム（半角英数字・-・_、3〜32 字）</label>
            <input
              id={nickId}
              type="text"
              value={nickname}
              placeholder="例：komorebi-01"
              onChange={(event) => {
                setNickname(event.target.value);
              }}
            />
          </div>
          <div className="patient-field">
            <label htmlFor={passId}>合言葉（8 文字以上）</label>
            <input
              id={passId}
              type="password"
              autoComplete="new-password"
              value={passphrase}
              onChange={(event) => {
                setPassphrase(event.target.value);
              }}
            />
          </div>
          <button type="submit" className="patient-btn patient-btn--primary" disabled={busy}>
            {busy ? "暗号化しています…" : "暗号化して同期を始める"}
          </button>
        </form>
      ) : (
        <div className="sync-active-box">
          <p className="patient-note">
            復号セッション有効：<strong>{session.nickname}</strong>（この起動中だけメモリ内で鍵を保持・
            {isLocalPreview ? "端末内プレビュー専用" : "クラウド未接続"}）
          </p>
          <div className="patient-btn-row">
            <button
              type="button"
              className="patient-btn patient-btn--primary"
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setErrorMsg("");
                void pushEncryptedSnapshot({
                  nickname: session.nickname,
                  dataKey: session.dataKey,
                  keyring: session.keyring,
                  snapshot: state,
                  transport,
                }).then((res) => {
                  setBusy(false);
                  if (!res.ok) {
                    setErrorMsg(errorText(res.error));
                    return;
                  }
                  setSession((prev) => (prev === undefined ? undefined : { ...prev, lastSyncedAt: res.value.syncedAt }));
                  setStatus(
                    isLocalPreview
                      ? "最新の記録を端末内で暗号化してローカルプレビューへ更新しました（クラウド未送信）。"
                      : "最新の記録を端末内で暗号化して更新しました。",
                  );
                });
              }}
            >
              いまの記録を暗号化して更新する
            </button>
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                setSession(undefined);
                setOneTimeRecoveryKey(undefined);
                setStatus("この起動中の同期鍵を閉じました（端末内の記録は残っています）。");
              }}
            >
              同期セッションを閉じる
            </button>
          </div>
        </div>
      )}

      <details className="patient-details">
        <summary>別の端末から引き継ぐ・鍵紛失時の再初期化・同期データの削除</summary>

        <form
          className="patient-form"
          onSubmit={(event) => {
            event.preventDefault();
            setBusy(true);
            setErrorMsg("");
            setStatus("");
            const secret =
              unlockMode === "passphrase"
                ? ({ kind: "passphrase", passphrase: unlockSecret } as const)
                : ({ kind: "recoveryKey", recoveryKey: unlockSecret } as const);
            void pullAndDecryptSnapshot({ nickname: unlockNick, secret, transport }).then((res) => {
              setBusy(false);
              if (!res.ok) {
                setErrorMsg(errorText(res.error));
                return;
              }
              setSession(res.value.session);
              setUnlockSecret("");
              onRestoredState(res.value.snapshot);
              setStatus(`「${res.value.session.nickname}」の暗号化記録を端末内で復号して読み込みました。`);
            });
          }}
        >
          <h4>暗号化データを復号して読み込む</h4>
          <div className="patient-field">
            <label htmlFor={unlockNickId}>同期ニックネーム</label>
            <input
              id={unlockNickId}
              type="text"
              value={unlockNick}
              onChange={(event) => {
                setUnlockNick(event.target.value);
              }}
            />
          </div>
          <div className="patient-field">
            <label htmlFor={unlockModeId}>開き方</label>
            <select
              id={unlockModeId}
              value={unlockMode}
              onChange={(event) => {
                setUnlockMode(event.target.value as "passphrase" | "recoveryKey");
              }}
            >
              <option value="passphrase">合言葉で開く</option>
              <option value="recoveryKey">40 字のリカバリキーで開く</option>
            </select>
          </div>
          <div className="patient-field">
            <label htmlFor={unlockSecretId}>{unlockMode === "passphrase" ? "合言葉" : "リカバリキー"}</label>
            <input
              id={unlockSecretId}
              type={unlockMode === "passphrase" ? "password" : "text"}
              value={unlockSecret}
              onChange={(event) => {
                setUnlockSecret(event.target.value);
              }}
            />
          </div>
          <div className="patient-btn-row">
            <button type="submit" className="patient-btn" disabled={busy}>
              復号して引き継ぐ
            </button>
            <button
              type="button"
              className="patient-btn"
              disabled={busy || unlockMode !== "passphrase"}
              onClick={() => {
                setBusy(true);
                setErrorMsg("");
                void resetCloudVaultAndReinit({
                  nickname: unlockNick,
                  newPassphrase: unlockSecret,
                  localSnapshot: state,
                  transport,
                }).then((res) => {
                  setBusy(false);
                  if (!res.ok) {
                    setErrorMsg(errorText(res.error));
                    return;
                  }
                  setSession({
                    nickname: res.value.nickname,
                    keyring: res.value.keyring,
                    dataKey: res.value.dataKey,
                    lastSyncedAt: res.value.lastSyncedAt,
                  });
                  setOneTimeRecoveryKey(res.value.recoveryKey);
                  setUnlockSecret("");
                  setStatus("古い同期データを破棄し、この端末の記録から新しい鍵束で作り直しました。");
                });
              }}
            >
              鍵紛失時：同期データを破棄して手元から作り直す
            </button>
          </div>
        </form>

        <div className="sync-danger-zone" role="region" aria-label="同期データの完全削除（通常設定と分離）">
          <h4>同期データの削除（通常設定とは別の確認が必要です）</h4>
          <p className="patient-note">
            同期データを消しても、この端末に保存されている記録は消えません。将来のクラウド接続時は直前の再認証（5 分以内）のうえで全端末のセッションを失効させます。
          </p>
          <div className="patient-btn-row">
            {confirmDeleteVault ? (
              <>
                <button
                  type="button"
                  className="patient-btn patient-btn--danger"
                  onClick={() => {
                    const target = session?.nickname ?? unlockNick;
                    void deleteCloudVault(target, transport).then((res) => {
                      setConfirmDeleteVault(false);
                      if (!res.ok) {
                        setErrorMsg(errorText(res.error));
                        return;
                      }
                      setSession(undefined);
                      setStatus(`「${target}」の暗号化同期データを削除しました（端末内の記録は残っています）。`);
                    });
                  }}
                >
                  本当に同期データを削除する
                </button>
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    setConfirmDeleteVault(false);
                  }}
                >
                  やめる
                </button>
              </>
            ) : (
              <button
                type="button"
                className="patient-btn"
                disabled={(session?.nickname ?? unlockNick.trim()) === ""}
                onClick={() => {
                  setConfirmDeleteVault(true);
                }}
              >
                同期データを削除する
              </button>
            )}
          </div>
        </div>
      </details>

      <details className="patient-details">
        <summary>将来のクラウド同期で守られる安全のしくみ（競合・通信断・鍵紛失・暗号方式）</summary>
        <dl className="sync-safety-guide">
          <div>
            <dt>ログインと「中身を開く鍵」は別々</dt>
            <dd>
              Passkey（本人確認ログイン）と、記録を復号する合言葉・40 字リカバリキーは別々に管理します。ログインしただけでは中身は開かず、端末内で復号します。
            </dd>
          </div>
          <div>
            <dt>別の端末と内容がぶつかったとき（競合）</dt>
            <dd>
              あとから保存した側で自動上書きしません。両方の記録を手元に残したまま見比べて、残したいほうを選んで保存します。
            </dd>
          </div>
          <div>
            <dt>保存の途中で通信が切れたとき（送信結果不明）</dt>
            <dd>
              手元の記録と新しく作った 40 字キーは消さずに保ち、再認証のあとでサーバーの最新状態と突き合わせてから続きを決めます。
            </dd>
          </div>
          <div>
            <dt>鍵や合言葉をなくしたとき</dt>
            <dd>
              運営者でも復号はできません。手元に記録が残っていれば、再認証のうえで古い同期データを破棄し、新しい鍵束で作り直せます。
            </dd>
          </div>
          <div>
            <dt>暗号の方式（技術メモ）</dt>
            <dd>
              端末内の標準 Web Crypto API（PBKDF2-SHA256 60 万回 ＋ AES-GCM-256・AAD 拘束）を使用します。
            </dd>
          </div>
        </dl>
      </details>

      {status !== "" ? (
        <p className="patient-status patient-status--notice" role="status">
          {status}
        </p>
      ) : null}
      {errorMsg !== "" ? (
        <p className="patient-error" role="alert">
          {errorMsg}
        </p>
      ) : null}
    </section>
  );
}

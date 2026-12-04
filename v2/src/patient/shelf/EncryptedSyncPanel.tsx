/**
 * 任意アカウント・ゼロ知識 E2E 暗号化同期パネル（spec/SPEC-architecture-and-roadmap.md 第 3 節）。
 * - 端末内で PBKDF2-SHA256（60 万回）＋ AES-GCM-256 暗号化してから同期トランスポートへ渡す。
 * - リカバリキー（40 文字）は同期開始時に 1 回だけ表示し、どこにも保存しない。
 * - 鍵紛失時はクラウド側ボールトを破棄して手元データから新しい合言葉で再初期化できる。
 * - 本番クラウド（Supabase 等）の接続は Ask first 前のため、開発版ではローカル暗号化ボールトまたは未接続状態を明示する。
 */
import { useId, useState } from "react";
import type { SyncTransport } from "../../adapters/syncAdapter.ts";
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
      return "合言葉は 8 文字以上で入力してください（空白だけは使えません）。";
    case "invalid_nickname":
      return "ニックネームは半角英数字・ハイフン・アンダースコアで 3〜32 文字にしてください。";
    case "invalid_recovery_key":
      return "リカバリキーの形式が合わないか、打ち間違いがあります。";
    case "wrong_secret":
      return "合言葉またはリカバリキーが一致しませんでした。";
    case "vault_not_found":
      return "そのニックネームの暗号化データが見つかりませんでした。";
    case "not_configured":
      return "本番のクラウド同期サーバーはまだ接続されていません（Ask first）。端末内保存はそのまま使えます。";
    case "crypto_unavailable":
      return "このブラウザ環境では Web Crypto API が使えないため、暗号化同期を実行できません。";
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
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const [unlockNick, setUnlockNick] = useState("");
  const [unlockMode, setUnlockMode] = useState<"passphrase" | "recoveryKey">("passphrase");
  const [unlockSecret, setUnlockSecret] = useState("");
  const [confirmDeleteVault, setConfirmDeleteVault] = useState(false);

  return (
    <section className="patient-card" aria-labelledby={headingId}>
      <div className="patient-card__head">
        <h3 id={headingId}>任意アカウント・E2E 暗号化同期</h3>
        <span className="patient-chip">
          {transport.mode === "remote"
            ? "クラウド接続中"
            : transport.mode === "local_preview"
              ? "開発版ローカル暗号化ボールト（本番クラウドは Ask first）"
              : "クラウド未接続（Ask first）"}
        </span>
      </div>
      <p className="patient-note">
        アカウント作成は任意です。同期を使う場合も、端末内で PBKDF2-SHA256＋AES-GCM-256 で暗号化してから保存するため、運営者・サーバーからは中身を読めません。
      </p>

      {oneTimeRecoveryKey !== undefined ? (
        <div className="recovery-key-box" role="region" aria-label="1 回限りのリカバリキー">
          <p className="recovery-key-box__title">リカバリキー（一度だけ表示します・紙やパスワード管理アプリに控えてください）</p>
          <p className="recovery-key-box__value" data-testid="one-time-recovery-key">
            {oneTimeRecoveryKey}
          </p>
          <p className="patient-note">
            このキーと合言葉は端末にもサーバーにも保存しません。紛失した場合は下の「クラウドを破棄して手元から作り直す」で再初期化できます。
          </p>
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
              setStatus(`「${res.value.nickname}」の暗号化ボールトを作成し、現在の記録を暗号化保存しました。`);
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
            同期セッション有効：<strong>{session.nickname}</strong>（この起動中のみ取り出し不可の鍵を保持）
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
                  setStatus("最新の記録を端末内で暗号化して同期しました。");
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

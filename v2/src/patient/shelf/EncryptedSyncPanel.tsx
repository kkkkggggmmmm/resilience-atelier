/**
 * 任意アカウント・ゼロ知識 E2E 暗号化同期パネル（U01 ＆ spec/SPEC-architecture-and-roadmap.md 第 3 節）。
 * - 同期は既定オフ。ローカル端末内プレビューを「クラウド保存済み」と誤表示しない。
 * - 将来の外部同期（Passkey 本人確認と合言葉・40 字復号鍵の分離）における状態の違い
 *   （ログイン済み／復号ロック中・鍵紛失時の再初期化・保存失敗・別端末競合の手動比較・送信結果不明の再確認・削除確認）
 *   を平易な日本語で明確に示す。
 * - リカバリキー（40 文字）は 1 回限り表示＋1 タップコピー付き、どこにも保存しない。
 *   キーと開いた同期は、この起動中だけワークスペースのメモリに置く（空間を移っても消えない・B-9）。
 */
import { useId, useState, type Dispatch, type SetStateAction } from "react";
import { isUsablePassphrase } from "../../adapters/cryptoAdapter.ts";
import { isValidSyncNickname, type SyncTransport } from "../../adapters/syncAdapter.ts";
import { copyTextToClipboard } from "../../shell/clipboard.ts";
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
import { describeNotSaved, isNotSavedMessage, type SaveOutcome } from "../store/saveOutcome.ts";
import { ConfirmCard } from "../ConfirmCard.tsx";
import { PrototypeNote } from "../PrototypeNote.tsx";
import { PASSPHRASE_LENGTH_HINT, PASSPHRASE_RULE_MESSAGE } from "./passphraseCopy.ts";
import { countRecords, describeRecordCounts, hasAnyRecords, ReplaceRecordsConfirm } from "./ReplaceRecordsConfirm.tsx";
import type { ShelfSessionMemory } from "./sessionMemory.ts";

export interface EncryptedSyncPanelProps {
  readonly state: PatientStateSnapshot;
  readonly transport: SyncTransport;
  /** 読み込んだ記録で置き換える。返す約束（Promise）は、端末への書き込みが終わってから結果を渡す */
  readonly onRestoredState: (restored: PatientStateSnapshot) => Promise<SaveOutcome>;
  /** この起動中だけのメモリ（開いた同期と一度だけのリカバリキー）。ワークスペースが持つ。 */
  readonly memory: ShelfSessionMemory;
  readonly onMemoryChange: Dispatch<SetStateAction<ShelfSessionMemory>>;
}

function errorText(error: EncryptedSyncError): string {
  switch (error) {
    case "weak_passphrase":
      return PASSPHRASE_RULE_MESSAGE;
    case "invalid_nickname":
      return "ニックネームは半角英数字・ハイフン・アンダースコアで 3〜32 文字にしてください。";
    case "invalid_recovery_key":
      return "リカバリキーの形式が合わないか、打ち間違いがあります。";
    case "wrong_secret":
      return "合言葉またはリカバリキーが一致しませんでした。手元の記録はそのまま残っています。";
    case "vault_not_found":
      return "そのニックネームの暗号化データが見つかりませんでした。";
    case "vault_exists":
      return "そのニックネームの同期データは、すでにあります。";
    case "not_configured":
      return "本番のクラウド同期サーバーはまだ接続されていません。アカウントなし・端末内保存のまま安心して使えます。";
    case "crypto_unavailable":
      return "このブラウザでは暗号化の仕組みが使えないため、同期を実行できません。";
    default:
      return "同期を終えられませんでした。手元の記録は、この端末に残っています。";
  }
}

export function EncryptedSyncPanel({ state, transport, onRestoredState, memory, onMemoryChange }: EncryptedSyncPanelProps) {
  const headingId = useId();
  const nickId = useId();
  const passId = useId();
  const unlockNickId = useId();
  const unlockModeId = useId();
  const unlockSecretId = useId();

  const [nickname, setNickname] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const session = memory.syncSession;
  const oneTimeRecoveryKey = memory.syncRecoveryKey;
  const setSession = (next: SetStateAction<SyncSession | undefined>): void => {
    onMemoryChange((prev) => ({ ...prev, syncSession: typeof next === "function" ? next(prev.syncSession) : next }));
  };
  const setOneTimeRecoveryKey = (next: string | undefined): void => {
    onMemoryChange((prev) => ({ ...prev, syncRecoveryKey: next }));
  };
  const [keyCopy, setKeyCopy] = useState<"idle" | "copied" | "failed">("idle");
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  // 始めるフォームで断られた理由は、押したボタンのすぐ下に出す（欄のいちばん下だと、スマホでは画面の外になりやすい）
  const [setupError, setSetupError] = useState("");

  const [unlockNick, setUnlockNick] = useState("");
  const [unlockMode, setUnlockMode] = useState<"passphrase" | "recoveryKey">("passphrase");
  const [unlockSecret, setUnlockSecret] = useState("");
  const [confirmDeleteVault, setConfirmDeleteVault] = useState(false);
  // 黙って消える・置き換わる道に、確かめを付ける（A-6）
  // - overwriteNick：同じニックネームの同期データがあるとき、上書きする前に確かめる
  // - pendingPull：復号できた記録。いまの記録があれば、数を見せて確かめてから置き換える（それまで同期の鍵も開かない）
  // - confirmReset / resetTyped：鍵紛失時の作り直しは、消すもののニックネームを入れてもらう 2 段階
  const [overwriteNick, setOverwriteNick] = useState<string | undefined>(undefined);
  const [pendingPull, setPendingPull] = useState<{ readonly session: SyncSession; readonly snapshot: PatientStateSnapshot } | undefined>(
    undefined,
  );
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetTyped, setResetTyped] = useState("");
  const resetConfirmId = useId();

  const isLocalPreview = transport.mode === "local_preview";

  const runSetup = (replaceExisting: boolean): void => {
    setBusy(true);
    setErrorMsg("");
    setSetupError("");
    setStatus("");
    void setupEncryptedSync({
      nickname,
      passphrase,
      snapshot: state,
      transport,
      replaceExisting,
    }).then((res) => {
      setBusy(false);
      if (!res.ok) {
        if (res.error === "vault_exists") {
          // 前の同期データを黙って上書きしない。消してよいかを先に確かめる
          setOverwriteNick(nickname.trim());
          return;
        }
        setSetupError(errorText(res.error));
        return;
      }
      setOverwriteNick(undefined);
      setSession({
        nickname: res.value.nickname,
        keyring: res.value.keyring,
        dataKey: res.value.dataKey,
        lastSyncedAt: res.value.lastSyncedAt,
      });
      setOneTimeRecoveryKey(res.value.recoveryKey);
      setPassphrase("");
      const replacedNote = replaceExisting ? "前の同期データは消しました。" : "";
      setStatus(
        isLocalPreview
          ? `「${res.value.nickname}」の端末内暗号化ボールトを作成しました（ローカルプレビュー保存・クラウド未送信）。${replacedNote}`
          : `「${res.value.nickname}」の暗号化ボールトを作成しました。${replacedNote}`,
      );
    });
  };

  const applyPulled = (pulled: { readonly session: SyncSession; readonly snapshot: PatientStateSnapshot }): void => {
    setPendingPull(undefined);
    setSession(pulled.session);
    // 「読み込みました」は、端末への書き込みが終わってから出す
    void onRestoredState(pulled.snapshot).then((outcome) => {
      setStatus(outcome === "saved" ? `「${pulled.session.nickname}」の暗号化記録を端末内で復号して読み込みました。` : describeNotSaved(outcome));
    });
  };

  // 鍵紛失時の作り直しは、ニックネームと、鍵束を作れる新しい合言葉がそろってから押せる
  const resetNick = unlockNick.trim();
  const resetReady = unlockMode === "passphrase" && isValidSyncNickname(resetNick) && isUsablePassphrase(unlockSecret);

  return (
    <section className="patient-card" aria-labelledby={headingId}>
      <div className="patient-card__head">
        <h3 id={headingId}>{isLocalPreview ? "暗号化した同期（試作）" : "暗号化した同期（任意）"}</h3>
        <span className="patient-chip">
          {isLocalPreview ? "この端末の中だけで試せます" : "クラウド同期オフ（この端末に保存）"}
        </span>
      </div>
      {isLocalPreview ? (
        <PrototypeNote>
          いまは、この端末の中で同期の手順を試せるだけです。記録は端末の外へ出ないので、機種変更や別の端末への引き継ぎには使えません。別の端末へ移すときは、上の「暗号化バックアップ」を使ってください。
        </PrototypeNote>
      ) : null}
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
            <dt>本人確認のログイン（将来、指紋や顔などで）</dt>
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
                void copyTextToClipboard(oneTimeRecoveryKey).then((copied) => {
                  setKeyCopy(copied ? "copied" : "failed");
                  if (copied) {
                    window.setTimeout(() => {
                      setKeyCopy((cur) => (cur === "copied" ? "idle" : cur));
                    }, 2200);
                  }
                });
              }}
            >
              {keyCopy === "copied" ? <IconCheck /> : <IconCopy />}
              {keyCopy === "copied" ? "コピー済み" : "リカバリキーをコピー"}
            </button>
            <button
              type="button"
              className="patient-btn"
              onClick={() => {
                setOneTimeRecoveryKey(undefined);
                setKeyCopy("idle");
              }}
            >
              控えたので表示を閉じる
            </button>
          </div>
          {keyCopy === "failed" ? (
            <p className="patient-error" role="alert">
              コピーできませんでした。上の 40 字のキーを、紙などにそのまま書き写してください。
            </p>
          ) : null}
        </div>
      ) : null}

      {session === undefined ? (
        <>
          <form
            className="patient-form"
            onSubmit={(event) => {
              event.preventDefault();
              runSetup(false);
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
                  setOverwriteNick(undefined);
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={passId}>合言葉（{PASSPHRASE_LENGTH_HINT}）</label>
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
            <button type="submit" className="patient-btn patient-btn--primary" disabled={busy || overwriteNick !== undefined}>
              {busy ? "暗号化しています…" : "暗号化して同期を始める"}
            </button>
            {setupError !== "" ? (
              <p className="patient-error" role="alert">
                {setupError}
              </p>
            ) : null}
          </form>
          {overwriteNick !== undefined ? (
            <ConfirmCard
              title={`「${overwriteNick}」の同期データが、${isLocalPreview ? "この端末の中に" : ""}すでにあります`}
              confirmLabel="前の同期データを消して、新しく始める"
              cancelLabel="やめる"
              confirmDisabled={busy}
              onConfirm={() => {
                runSetup(true);
              }}
              onCancel={() => {
                setOverwriteNick(undefined);
                setStatus("始めるのをやめました。前の同期データはそのままです。");
              }}
            >
              <p className="patient-note">
                新しく始めると、前の同期データは消え、前の合言葉とリカバリキーでは開けなくなります。前の記録を引き継ぎたいときは、「やめる」を押して、下の「別の端末から引き継ぐ」から開いてください。
              </p>
            </ConfirmCard>
          ) : null}
        </>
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
            setSetupError("");
            setStatus("");
            const secret =
              unlockMode === "passphrase"
                ? ({ kind: "passphrase", passphrase: unlockSecret } as const)
                : ({ kind: "recoveryKey", recoveryKey: unlockSecret } as const);
            setPendingPull(undefined);
            setConfirmReset(false);
            void pullAndDecryptSnapshot({ nickname: unlockNick, secret, transport }).then((res) => {
              setBusy(false);
              if (!res.ok) {
                setErrorMsg(errorText(res.error));
                return;
              }
              setUnlockSecret("");
              // いまの記録があるときは、黙って置き換えない。数を見せて確かめる（それまで同期の鍵も開かない）
              if (hasAnyRecords(state)) {
                setPendingPull(res.value);
                return;
              }
              applyPulled(res.value);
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
                setConfirmReset(false);
                setResetTyped("");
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
                setConfirmReset(false);
                setResetTyped("");
              }}
            />
          </div>
          <div className="patient-btn-row">
            <button type="submit" className="patient-btn" disabled={busy || pendingPull !== undefined}>
              復号して引き継ぐ
            </button>
            <button
              type="button"
              className="patient-btn"
              disabled={busy || !resetReady || confirmReset}
              onClick={() => {
                setErrorMsg("");
                setSetupError("");
                setStatus("");
                setResetTyped("");
                setConfirmReset(true);
              }}
            >
              鍵紛失時：同期データを破棄して手元から作り直す
            </button>
          </div>
          {!resetReady ? (
            <p className="patient-note">
              鍵をなくして作り直すときは、開き方を「合言葉で開く」にして、ニックネームと「新しい合言葉」（{PASSPHRASE_LENGTH_HINT}。よく使われる語を含むものは使えません）を入れてください。
            </p>
          ) : null}
        </form>

        {pendingPull !== undefined ? (
          <ReplaceRecordsConfirm
            current={state}
            incoming={pendingPull.snapshot}
            sourceLabel={`「${pendingPull.session.nickname}」の同期データ`}
            onConfirm={() => {
              applyPulled(pendingPull);
            }}
            onCancel={() => {
              setPendingPull(undefined);
              setStatus("引き継ぎをやめました。いまの記録はそのままです（同期の鍵も開いていません）。");
            }}
          />
        ) : null}

        {confirmReset && resetReady ? (
          <ConfirmCard
            title={`「${resetNick}」の同期データを破棄して、作り直しますか`}
            confirmLabel="破棄して作り直す"
            cancelLabel="やめる"
            confirmDisabled={busy || resetTyped.trim() !== resetNick}
            onConfirm={() => {
              setBusy(true);
              setErrorMsg("");
              void resetCloudVaultAndReinit({
                nickname: resetNick,
                newPassphrase: unlockSecret,
                localSnapshot: state,
                transport,
              }).then((res) => {
                setBusy(false);
                setConfirmReset(false);
                setResetTyped("");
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
                setStatus("古い同期データを破棄し、この端末の記録から新しい鍵で作り直しました。");
              });
            }}
            onCancel={() => {
              setConfirmReset(false);
              setResetTyped("");
              setStatus("作り直しをやめました。同期データはそのままです。");
            }}
          >
            <p className="patient-note">
              消すもの：「{resetNick}」の同期データ（{isLocalPreview ? "この端末の中の暗号化コピー" : "暗号化コピー"}
              ）。いまの合言葉とリカバリキーでは、もう開けなくなります。
            </p>
            <p className="patient-note">
              作り直す中身：この端末の記録（{describeRecordCounts(countRecords(state))}）。入れた新しい合言葉と、新しい 40 字のキーで守ります。
            </p>
            <div className="patient-field">
              <label htmlFor={resetConfirmId}>確かめのため、ニックネーム「{resetNick}」をもう一度入れてください</label>
              <input
                id={resetConfirmId}
                type="text"
                autoComplete="off"
                value={resetTyped}
                onChange={(event) => {
                  setResetTyped(event.target.value);
                }}
              />
            </div>
          </ConfirmCard>
        ) : null}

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
        <summary>将来のクラウド同期で守られる安全のしくみ（ぶつかったとき・通信が切れたとき・鍵をなくしたとき・暗号の方式）</summary>
        <dl className="sync-safety-guide">
          <div>
            <dt>ログインと「中身を開く鍵」は別々</dt>
            <dd>
              本人確認のログイン（指紋や顔など）と、記録の暗号を解く合言葉・40 字のリカバリキーは、別々に管理します。ログインしただけでは中身は開かず、暗号を解くのはこの端末の中だけです。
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
              運営する側でも、暗号を解くことはできません。手元に記録が残っていれば、本人確認をやり直したうえで古い同期データを破棄し、新しい鍵で作り直せます。
            </dd>
          </div>
          <div>
            <dt>暗号の方式</dt>
            <dd>
              ブラウザに備わった標準の暗号の仕組みを、この端末の中で使います。合言葉から鍵を作る計算を何十万回もくり返し、当てずっぽうでは開けにくくしています。
            </dd>
          </div>
        </dl>
      </details>

      {status !== "" ? (
        <p className={`patient-status patient-status--notice${isNotSavedMessage(status) ? " patient-status--problem" : ""}`} role="status">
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

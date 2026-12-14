/**
 * 棚に出す「この記録を、ブラウザがどう扱っているか」（A-8）。
 * - 決めるのはブラウザ。書いてよいのは、各ブラウザの公式説明で確かめた範囲だけ（2026-12-13 確認：web.dev「Persistent storage」、
 *   WebKit「Updates to Storage Policy」、MDN「Storage quotas and eviction criteria」）。
 *   - 引き受けてもらえたら、空き容量が少なくなってもブラウザは消さない。ただし、ブラウザの設定でサイトのデータを消すと消える。
 *   - Safari の「7 日使わないと消える」仕組みから守られるかは、公式説明に書かれていないので約束しない。
 *   - Chrome は家に置いた（インストールした）サイト、Safari はホーム画面に追加したアプリを、引き受けやすい。
 * - まだ頼んでいないとき・引き受けてもらえなかったときは、押して頼めるボタンを出す。
 * - 頼む途中（ブラウザがたずねる画面を出していることがある）は、ボタンを押せなくして二重に頼まない。
 */
import type { PersistState } from "../../adapters/persistAdapter.ts";

export interface PersistStatus {
  /** undefined は、まだ確かめている途中 */
  readonly state: PersistState | undefined;
  /** この起動中に、一度でも頼んだか */
  readonly asked: boolean;
  /** いま頼んでいる途中か */
  readonly asking: boolean;
}

export const INITIAL_PERSIST_STATUS: PersistStatus = { state: undefined, asked: false, asking: false };

export function describePersistStatus(status: PersistStatus): string | undefined {
  switch (status.state) {
    case undefined:
      return undefined;
    case "persisted":
      return "このブラウザは、記録を「消さずに残す」扱いにしています（空き容量が少なくなっても、ブラウザは消しません）。ただし、ブラウザの設定でこのサイトのデータを消すと、記録も消えます。";
    case "not_persisted":
      return status.asked
        ? "ブラウザは、いまは引き受けませんでした（決めるのはブラウザです）。ホーム画面に追加してから頼み直すと、通ることがあります。控えは下の「暗号化バックアップ」で残せます。"
        : "いまは、残すかどうかをブラウザに任せています（空き容量が少ないときなどに、ブラウザが消すことがあります）。";
    case "unsupported":
      return "このブラウザでは、「消さないで」と頼むことができませんでした。控えは下の「暗号化バックアップ」で残せます。";
  }
}

export interface PersistNoteProps {
  readonly status: PersistStatus;
  readonly onRequest: () => void;
}

export function PersistNote({ status, onRequest }: PersistNoteProps) {
  const text = describePersistStatus(status);
  if (text === undefined) {
    return null;
  }
  return (
    <div className="shelf-persist">
      <p className="patient-note" role="status">
        {text}
      </p>
      {status.state === "not_persisted" ? (
        <button type="button" className="patient-btn" disabled={status.asking} onClick={onRequest}>
          {status.asking ? "ブラウザに頼んでいます…" : status.asked ? "もう一度、消さないよう頼む" : "消さないよう、ブラウザに頼む"}
        </button>
      ) : null}
    </div>
  );
}

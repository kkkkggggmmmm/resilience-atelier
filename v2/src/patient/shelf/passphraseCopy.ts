/**
 * 合言葉の決まりを伝える言葉。同期（試作）・暗号化した控え・作り直しで同じ言葉を使う（C-4）。
 * 決まりそのものは cryptoAdapter.ts の isUsablePassphrase（= isStrongRemotePassphrase）にある。
 */
import { MIN_PASSPHRASE_LENGTH } from "../../adapters/cryptoAdapter.ts";

/** 入力欄の名前に添える長さ（例：合言葉（15 文字以上）） */
export const PASSPHRASE_LENGTH_HINT = `${String(MIN_PASSPHRASE_LENGTH)} 文字以上`;

/** 新しく決める合言葉が決まりに合わないときの知らせ */
export const PASSPHRASE_RULE_MESSAGE = `合言葉は ${String(MIN_PASSPHRASE_LENGTH)} 文字以上にしてください。よく使われる語（password・123456 など）やアプリの名前を含むもの、同じ文字のくり返しが多いものは使えません。`;

/**
 * この起動中だけメモリに置く、棚の「一度だけのもの」（端末にもサーバーにも保存しない）。
 * - 同期の開いた状態（復号の鍵）と、同期を始めたときに一度だけ出す 40 字のリカバリキー
 * - 暗号化バックアップの中身（暗号化済み）と、その 40 字のリカバリキー
 * 空間（ポケット・スタジオ・棚）を移っても消えないよう、ワークスペースが持つ。
 * 本人が「控えた」と押すか、同期を閉じるか、「すべて消す」までは残す。
 */
import type { SyncSession } from "../store/encryptedSync.ts";

export interface ShelfSessionMemory {
  readonly syncSession: SyncSession | undefined;
  readonly syncRecoveryKey: string | undefined;
  readonly backupBundleJson: string | undefined;
  readonly backupRecoveryKey: string | undefined;
}

export const EMPTY_SHELF_SESSION_MEMORY: ShelfSessionMemory = Object.freeze({
  syncSession: undefined,
  syncRecoveryKey: undefined,
  backupBundleJson: undefined,
  backupRecoveryKey: undefined,
});

/**
 * Web（PWA）と将来の Capacitor（iOS / Android）間でプラットフォーム依存アダプタを一括差し替えするための統合レジストリ
 * （spec/SPEC-architecture-and-roadmap.md 第 2.1 節）。
 * - 当事者版・シェル専用。医療者版（src/clinician/）からは一切読み込まない。
 */
import {
  createNotificationAdapter,
  UNSUPPORTED_NOTIFICATION_PLATFORM,
  type NotificationAdapter,
  type NotificationPlatform,
} from "./notificationAdapter.ts";
import { createPersistAdapter, type PersistAdapter } from "./persistAdapter.ts";
import { createIndexedDbStorage, type StorageAdapter } from "./storageAdapter.ts";
import { createLocalVaultSyncTransport, type SyncTransport } from "./syncAdapter.ts";

export type PlatformRuntime = "web_pwa" | "capacitor_native";

export interface PlatformAdapters {
  readonly runtime: PlatformRuntime;
  readonly storage: StorageAdapter;
  readonly notifications: NotificationAdapter;
  readonly sync: SyncTransport;
  /** 「この端末の記録を消さないで」とブラウザに頼む手続き（A-8） */
  readonly persistence: PersistAdapter;
}

export function createWebPlatformAdapters(): PlatformAdapters {
  const storage = createIndexedDbStorage({ namespace: "patient-studio" });
  const vaultStorage = createIndexedDbStorage({ namespace: "patient-sync-preview" });
  return {
    runtime: "web_pwa",
    storage,
    notifications: createNotificationAdapter(UNSUPPORTED_NOTIFICATION_PLATFORM),
    sync: createLocalVaultSyncTransport(vaultStorage),
    persistence: createPersistAdapter(),
  };
}

export interface CustomPlatformOverrides {
  readonly runtime?: PlatformRuntime;
  readonly storage?: StorageAdapter;
  readonly notificationPlatform?: NotificationPlatform;
  readonly sync?: SyncTransport;
  readonly persistence?: PersistAdapter;
}

/** 将来の Capacitor ネイティブ実装やテスト用スタブを差し替えるためのファクトリ。 */
export function createCustomPlatformAdapters(overrides: CustomPlatformOverrides): PlatformAdapters {
  const base = createWebPlatformAdapters();
  return {
    runtime: overrides.runtime ?? base.runtime,
    storage: overrides.storage ?? base.storage,
    notifications:
      overrides.notificationPlatform === undefined ? base.notifications : createNotificationAdapter(overrides.notificationPlatform),
    sync: overrides.sync ?? base.sync,
    persistence: overrides.persistence ?? base.persistence,
  };
}

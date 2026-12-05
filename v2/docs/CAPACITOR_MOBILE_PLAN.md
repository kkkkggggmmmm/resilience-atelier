# Capacitor モバイル展開計画（iOS / Android — Phase 5 準備設計）

- **位置づけ**: Web（PWA）ファーストで運用実績と医学・読者検証を積んだうえで、iOS App Store / Google Play 展開へ進むための設計ガイドです。**ネイティブビルド・有償開発者アカウント登録・ストア申請はすべて Ask first（`NOT_RUN`）** です。
- **設定ファイル**: [v2/capacitor.config.json](../capacitor.config.json)（`webDir: "dist"`・`server.androidScheme: "https"`）
- **統合アダプタ口**: [v2/src/adapters/platformRegistry.ts](../src/adapters/platformRegistry.ts)

---

## 1. アダプタ差し替え一覧（UI／ドメイン層は無変更）

ブラウザ依存 API はすべて `v2/src/adapters/` へ隔離されているため、Capacitor 移行時は `platformRegistry.ts` のファクトリ差し替えのみで移行できます。

| 役割 | 現在の Web PWA 実装 | Capacitor ネイティブ実装候補（将来・Ask first） | 注意点・制約 |
|---|---|---|---|
| **端末内保存** | `storageAdapter.ts`（IndexedDB） | `@capacitor/preferences` または暗号化 SQLite プラグイン | iOS の ITP による 7 日未訪問時ストレージ削除を回避できる。失敗時は必ず `StorageResult` で画面へ伝える。 |
| **E2E 暗号化** | `cryptoAdapter.ts`（Web Crypto API） | WebView 内の Web Crypto API をそのまま利用 | **必須条件**：`capacitor.config.json` で `androidScheme: "https"` を維持すること（`http://` では `crypto.subtle` が無効化される）。 |
| **オプトイン通知** | `notificationAdapter.ts`（Web 既定 `UNSUPPORTED`） | `@capacitor/local-notifications` 実装の `NotificationPlatform` | 初期設定は必ず完全オフ。1 件のみ予約・追いかけ通知禁止・1 タップ `cancelAll()` を維持。 |
| **外部リンク・電話** | `externalLinkAdapter.ts`（`tel:` / `https:` / `window.print`） | `@capacitor/browser`（外部相談ページ）・OS 電話発信（`119`/`110`/`#7119`） | `#7119` 等の短縮ダイヤルは OS 仕様で発信不可になる機種があるため、手入力案内を残す。印刷不可時は紙控え案内へフォールバック。 |
| **任意暗号化同期** | `syncAdapter.ts`（開発版ローカルボールト／未接続スタブ） | 本番 Neon Serverless Postgres 同期 API クライアント（Ask first） | やり取りは `Keyring` と `EncryptedEnvelope` のみ。平文・合言葉・40 字リカバリキーは一切送信しない。 |
| **オフライン・PWA** | `pwaAdapter.ts`（ビルド生成 `sw.js`） | ネイティブバンドル同梱（`webDir: "dist"`） | ネイティブアプリ内では SW 登録をスキップし、ローカル同梱アセットを直接配信する。 |

---

## 2. 医療者版 ⇔ 当事者版の境界維持

- Capacitor 移行後も、`v2/src/clinician/**` は `platformRegistry.ts`・`storageAdapter.ts`・`cryptoAdapter.ts`・`syncAdapter.ts`・`patient/` を一切参照しません（ESLint ＋ `tests/shared/boundary.test.ts` で自動保証）。

---

## 3. ストア申請前の必須確認項目（Ask first / `NOT_RUN`）

- [ ] App Store / Google Play のヘルスケア・メンタルヘルスアプリ審査ガイドライン（SaMD 非該当・緊急連絡先表示・プライバシーラベル）の法務確認
- [ ] Apple Developer Program / Google Play Console アカウント・バンドル ID（仮値 `jp.resilienceatelier.v2` の確定）・署名鍵管理方針の承認
- [ ] 暗号化輸出規制申告（App Store `ITSAppUsesNonExemptEncryption` — 標準 TLS＋ユーザー E2E 暗号化の該当確認）
- [ ] 実機（iOS / Android）での VoiceOver・TalkBack・オフライン・文字 200%・E2E 鍵復帰テストの完了

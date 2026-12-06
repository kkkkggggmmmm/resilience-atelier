# Phase 5 準備 Task List — PWA オフライン・チャンク分割・Capacitor 構成・招待制β運用手順

- **Plan**: [tasks/plan-phase5.md](./plan-phase5.md)
- **Branch**: `v2/phase5`（PR #6 マージ後の `main` `086abf3` から分岐）
- **Out of Scope（Phase 5 準備では実行しない）**: ストア申請・有償開発者アカウント作成、本番クラウド／外部 LLM／ホスティングの本番接続・公開（Ask first）、姉妹アプリ `launchUrl` 有効化、医学レビュー・読者観察・実機確認の完了扱い。

---

### Task 31: Vite 8 チャンク分割最適化 ＆ ゼロ依存 PWA Service Worker 生成プラグイン
- [x] `v2/scripts/pwaPlugin.ts`：ビルド後の `v2/dist/` から静的ファイル一覧（`.map` と `sw.js` 除外）を収集し、内容ハッシュ付きキャッシュ名・同一オリジン `GET` 限定（`/api/` 除外）・`ignoreVary: true` 対応の `v2/dist/sw.js` を生成する Vite プラグイン
- [x] `v2/vite.config.ts`：`build.rolldownOptions.output.codeSplitting.groups` で `vendor-react`・`clinician-data`・`clinician-app`・`patient-app` へ分割し、`pwaOfflinePlugin()` を組み込む
- **Acceptance**: `npm run build` が 500 kB 超過警告なしで完了（JS 5 本・最大 218.77 kB / 213.6 KiB、gzip 最大 68.25 kB）し、`v2/dist/sw.js` が全 13 静的アセットをプリキャッシュ一覧に含む。
- **Verification**: `npm run build` PASS

### Task 32: PWA アダプタ・穏やかなオフライン案内 ＆ Capacitor 統合アダプタ・設定（TDD）
- [x] `v2/src/adapters/pwaAdapter.ts`：Service Worker 登録（本番ビルド限定、`serviceWorker` 非対応環境でも安全）とオンライン／オフライン検知（`isOffline`・`watchOnlineStatus`）
- [x] `v2/src/adapters/platformRegistry.ts`：Web PWA 既定アダプタ群（`storage`・`notifications`・`sync`）と Capacitor 等への差し替え口を提供
- [x] `v2/capacitor.config.json`：`webDir: "dist"`・`server.androidScheme: "https"`（Web Crypto API 動作要件）・`cleartext: false`
- [x] `v2/src/main.tsx`・`v2/src/App.tsx`・`v2/src/styles/patient.css`：本番時 SW 登録と、オフライン時の穏やかな案内（`role="status"`・印刷時非表示・生 hex 0 件）を追加
- [x] `v2/tests/adapters/pwa-and-platform.test.tsx`（TDD・5 tests PASS）
- **Acceptance**: オフライン検知と SW 登録・エラー耐性・`capacitor.config.json` 整合が単体テストで通り、医療者版への境界違反がない。
- **Verification**: `npx vitest run tests/adapters/pwa-and-platform.test.tsx tests/shared/boundary.test.ts` PASS

### Task 33: 本番成果物監査 CLI（`verify:dist`）＆ CI・境界テスト強化（TDD）
- [x] `v2/scripts/verify-dist.ts`：`v2/dist/` を自動検査（①`.map` 0 件、②全 JS チャンク 500 kB 未満、③`sw.js` と `manifest.webmanifest` の存在＋全プリキャッシュ対象ファイルの実在、④機密トークン文字列および禁止旧配色 `#1d5244`・`#f6f3eb` の非混入）
- [x] `v2/package.json`：`verify:dist` スクリプトを追加
- [x] `.github/workflows/v2-ci.yml`：`Production build` の直後に `npm --prefix v2 run verify:dist` を追加
- [x] `v2/eslint.config.js`・`v2/tests/shared/boundary.test.ts`：`src/clinician/**` が `syncAdapter` や `platformRegistry` を読み込めないことも検証
- [x] `v2/tests/verify-dist.test.ts`（TDD・`ignoreVary: true` 回帰テスト含む 3 tests PASS）
- **Acceptance**: `npm run build && npm run verify:dist` が 0 違反（静的ファイル 13 件・JS 5 本最大 213.6 kB・SW プリキャッシュ 13 件）で通過し、ソースマップ混入・チャンク肥大・プリキャッシュ欠損を確実に検知する。
- **Verification**: `npm run build && npm run verify:dist && npx vitest run tests/verify-dist.test.ts tests/shared/boundary.test.ts` PASS

### Task 34: 招待制β・実機 QA・姉妹アプリ開放・Capacitor 展開運用ドキュメント整備
- [x] `v2/docs/BETA_AND_LAUNCH_RUNBOOK_V1.md`：医療者版＋当事者版の統合 4 層検証ゲート総覧（全人間ゲート `NOT_RUN`）、実機・VoiceOver/TalkBack・オフライン・E2E 鍵復帰 QA チェックリスト、姉妹アプリ（`MI practice`・`Sleep アトリエ`）開放ゲート、Ask-First 意思決定一覧
- [x] `v2/docs/CAPACITOR_MOBILE_PLAN.md`：Web PWA → Capacitor（iOS / Android）移行時のアダプタ差し替え表・Web Crypto `https` 要件・ローカル通知移行・ストア審査配慮メモ（すべて Ask first）
- **Acceptance**: 未実施の人間ゲートを完了扱いせず、秘密情報や非公開評価資材を一切含まない。
- **Verification**: 目視確認＋`git diff main -- public/ vercel.json README.md` が空

### Task 35: 実ブラウザ完全オフライン PWA E2E ＆ 視覚確認
- [x] `v2/e2e/phase5-pwa-offline.spec.ts`：本番ビルド（`vite preview`）で SW 登録完了 → ポケット＆`PersonalResource` 保存 → `context.setOffline(true)` で完全オフライン化 → リロード → オフライン案内・保存記録・支援先 119/110・医療者版 `C-06` の全到達と 320px/200% 横はみ出し 0 を検証
- [x] `v2/playwright.config.ts`：`phase5` spec を実行対象に追加
- [x] 実ブラウザ（Chromium）でオフライン状態スクリーンショット（390px ライト・ポケット / 390px ダーク・支援先）撮影・目視確認
- **Verification**: `npm run test:e2e`（12/12 PASS）

### Checkpoint 11: Phase 5 準備技術完了
- [x] `npm run typecheck`・`npm run lint`（0 警告）・`npm run validate:all`（ontology + content + patient 違反 0 件）・`CI=true npm run test`（28 files / 463 tests PASS）・`npm run build`（500 kB 警告 0 件）・`npm run verify:dist`（違反 0 件）・`npm run test:e2e`（12/12 PASS）がすべて PASS
- [x] `git diff main -- public/ vercel.json README.md` が空
- [x] 抑制コメント・テストスキップ（`@ts-ignore`・`@ts-nocheck`・`eslint-disable`・`.skip(`・`.only(`）が 0 件、生 hex（`patient.css`）0 件
- [x] 人間ゲート（医療者版・当事者版独立医学レビュー／形成的読者観察／iOS Safari・Android Chrome・Firefox・VoiceOver・TalkBack 実機確認／医療法務・SaMD 確認／本番クラウド・外部 LLM・ホスティング・ストア申請 Ask first）をすべて `NOT_RUN` として記録し報告する

---

### Checkpoint 12（2026-12-05 統合版 — 同期基盤 S01→G01 ＋ UX 5 スプリント×5 ハーネス ＋ SPEC v1.1 整合）

- **基準正本 SHA**: `1f51cd1ce422b3d5aafaa3f0a3ac6dc875a5e142`（PR #8 統合後 `main`）→ ユーザー承認に基づき `main` へ統合・プッシュ（実クラウド接続・外部 AI 接続・公開・人間/実機/法務ゲートは引き続き `NOT_RUN`）
- [x] **S01 ＋ SPEC v1.1 整合**: ユーザー承認（推奨組合せ `A / A改 / A / A改`）に基づき、[spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md) を v1.1 へ改訂し、[v2/docs/PRODUCTION_INFRA_DESIGN_DRAFT.md](../v2/docs/PRODUCTION_INFRA_DESIGN_DRAFT.md) と整合（Neon Serverless Postgres ＋ 非所有者 `NOBYPASSRLS`/全 8 テーブル `FORCE RLS` ＋ Passkey 認証/復号鍵分離 ＋ 任意同期の別 Origin 分離候補・既存同一 Origin ローカル版非破壊維持・同期既定無効・外部 LLM 初期未接続）
- [x] **W01**: `v2/src/adapters/remoteSyncAdapter.ts`・`cryptoAdapter.ts`（v2 AAD・強合言葉・v1→v2 端末内移行・ポータブル暗号化バックアップ）・`v2/src/patient/store/remoteSyncStateMachine.ts`・`v2/sync-api/*`・`v2/tests/sync/remote-sync-w01.test.ts`（9/9 PASS）
- [x] **W02**: `v2/db/migrations/0001_secure_remote_sync.sql`（全 8 テーブル `ENABLE + FORCE RLS`・複合テナント FK・`mutation_receipts` 複合 FK・`SECURITY DEFINER`＋GUC 復元付き `lookup_active_session_by_token_hash`）・`0002_recovery_control_plane.sql`・実ローカル PostgreSQL 16.15 検証 `npm run verify:w02:pg`（11/11 PASS：非所有者 `NOBYPASSRLS`・`pg_dump` 合成復元での tombstone 復活＆世代巻戻し検知含む）
- [x] **R01 ＋ H5 敵対的監査**: 独立フレッシュコンテキスト監査で再現された全 P0（4 件）・全 P1（初回 7 件＋H5 再監査 4 件）・P2（3 件）を修正し回帰テスト追加（IP 基準認証前レート制限＋認証後 subject 単位制限・v1 合言葉強化・診察室シート再マウント/編集時の誤再起動防止・`role="dialog"`＋印刷隔離 `.clinic-show--exam-room`・クリック音なし Web Audio フェード停止）
- [x] **U01 ＋ UX Sprint U1〜U5**: 双方向ハッシュルーティング・昼（藍の紙）／夜（藍の闇）手動切替・支援先ローカル受付目安＆戻る導線・診察室全画面隔離シート・If-Then 1タップコピー/拡大/インライン編集/5秒 Undo・55 全ペア個別 Condition Mix・非ネタバレ 3 コマ絵コンテ・視覚呼吸リング＆既定無音オプトイン Web Audio ペーサー・医療者 5 層俯瞰マトリクス＆`F01〜F14` 事実照合ドロワー・全 8 SVG 全スライダー/全ステップ連動・`React.lazy` 医療者チャンク遅延読込（当事者初期起動で医療者 JS 0 B・gzip 149 kB）
- [x] **実測自動検証（PASS）**:
  - `npm run typecheck`（0 error）・`npm run lint`（0 warning）・`npm run validate:all`（0 violation）
  - `CI=true npm run test`（30 files / 487 tests PASS、Harness H3 13 tests・W01 9 tests 含む）
  - `npm run verify:w02:pg`（11/11 PASS on PostgreSQL 16.15）
  - `npm run verify:acceptance`（製品受入 6 自動ゲート群 ALL PASS・外部 42 件台帳 `BLOCKED`・人間/実機/実クラウド 7 ゲート `NOT_RUN` を明示出力）
  - `npm run build && npm run verify:dist`（0 violation・15 static assets・7 JS chunks・SW precache 15 件）
  - Harness H1 `npm run audit:ux`（6/6 PASS：`clinicianChunkLoaded=false`・gzip `149 kB`・header `105px`・`firstActionY=671px`・`overflow=0px`・`sub14=0`・`TIER_3 scrollY=0px`）
  - Harness H2 `npm run audit:a11y`（ALL PASS：44px 18/18・昼最小コントラスト `6.02:1`・夜最小 `8.06:1`・CDP 色覚多様性 3 種撮影＋H4 視覚点検済）
  - `npm run test:e2e`（12/12 PASS；コンテナ Chrome 158 の一時的 NetworkService 再起動 3 件は retry #1 で自動回復）
  - 保護対象差分：`git diff 1f51cd1ce422b3d5aafaa3f0a3ac6dc875a5e142 -- public/ vercel.json README.md v2/gateway/` が 0 バイト、抑制コメント・`patient.css` 生 hex すべて 0 件
- [ ] **BLOCKED（外部添付未受領）**: `ACCEPTANCE_CASES.json`（製品正式受入 42 件台帳）および `reference/vault-model.mjs`（参照モデル 18 件）が作業環境（`/home/antigravity/upload/`）に未添付のため、42 件個別ケース ID の 1:1 突合は `BLOCKED`（仮番号捏造なし・添付受領後に `ACCEPTANCE_CASES_PATH=... npm run verify:acceptance` で突合可能）
- [ ] **NOT_RUN（人間・実機・実クラウド承認ゲート — 変更不可・磨き込み継続中）**: 独立医学レビュー・状態別形成的読者観察・実機 QA（iOS Safari / Android Chrome / Firefox / VoiceOver / TalkBack）・法務/SaMD 確認・実 Passkey WebAuthn 認証器署名検証・別 Origin 同期ドメインの本番構成・実 Neon/Cloudflare/Vercel/外部 LLM 作成/課金/接続・実 PITR バックアップ復旧試験・姉妹アプリ `launchUrl` 開放


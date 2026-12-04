# Implementation Plan: Phase 5 準備 — PWA オフライン・チャンク分割・Capacitor 構成・招待制β運用手順

- **Source specs**:
  - [spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md)（Approved v1.0 第 2・4・5・6・7・8 節）
  - [spec/SPEC-patient-skill-studio.md](../spec/SPEC-patient-skill-studio.md)（Approved v1.0 第 6・7・8 節）
  - [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md)（Approved v1.0 第 5 節）
- **Branch**: `v2/phase5`（PR #6 マージ後の `main` `086abf3` から分岐）
- **Protected files（絶対不変）**: `public/`・`vercel.json`・`README.md`（`git diff main -- public/ vercel.json README.md` は常に空）
- **Color rule（`AGENTS.md`）**: 承認済み「藍の紙」（`v2/src/styles/base.css`）を無変更で維持し、新規スタイルもすべて既存 CSS トークンのみを使用する。
- **Ask-First / Out of Scope（Phase 5 準備では実行しない）**:
  - iOS App Store / Google Play へのストア申請・ネイティブ `ios/` `android/` バイナリ生成・有償開発者アカウント作成（Ask first）
  - 本番ホスティング公開・`vercel.json` 変更・本番 Supabase／外部 LLM／音楽生成 API の契約・API キー設定（Ask first）
  - 姉妹アプリ（`MI practice`・`Sleep アトリエ`）の `launchUrl` 有効化（未稼働のまま参照ラベルを維持）
  - 医学レビュー・形成的読者観察・実機確認・法務確認の完了扱い（すべて `NOT_RUN` として誠実に管理）

---

## Architecture Decisions

1. **ゼロ依存のビルド時 PWA オフライン Service Worker（`v2/scripts/pwaPlugin.ts`）**:
   - 外部 Workbox 依存を増やさず、Vite ビルド完了時に `v2/dist/` 内の静的成果物（`index.html`・`manifest.webmanifest`・`icons/*`・`assets/*`）を走査し、内容ハッシュ付きキャッシュ名（`atelier-v2-<sha256-10>`）を持つ `v2/dist/sw.js` を生成する。
   - `sw.js` は同一オリジンの `GET` のみを対象とし、`POST`（AI 中継）や `/api/` や他オリジンは一切キャッシュしない。オフライン時も `index.html` と全分割チャンクが即座に返り、支援先（119/110）・If-Then ポケット・`PersonalResource`・医療者版 10 症例が完全オフラインで到達できる。
2. **Vite 8（Rolldown）チャンク分割による 500 kB 超過警告の解消**:
   - `v2/vite.config.ts` の `build.rolldownOptions.output.codeSplitting.groups` で `vendor-react`・`clinician-data`・`clinician-app`・`patient-app`・`index` へ分割する。
   - 同期的な 1 タップ切替（当事者 ⇔ 医療者）の無遅延体験と既存同期テスト（`shell.test.tsx`）を維持しつつ、すべての JS チャンクを 500 kB 未満に抑え、ブラウザ／SW の差分キャッシュ効率も向上させる。
3. **ブラウザ・ネイティブ API の完全アダプタ分離と Capacitor 展開設定**:
   - `v2/src/adapters/pwaAdapter.ts` に Service Worker 登録とオンライン／オフライン検知を隔離し、オフライン時は穏やかな 1 行案内を表示する。
   - `v2/src/adapters/platformRegistry.ts` で Web PWA 用アダプタ群（`storage`・`notifications`・`sync`・`pwa`）を一括差し替え可能にし、`v2/capacitor.config.json`（`webDir: "dist"`, `androidScheme: "https"` 等）を用意する。
   - `boundary.test.ts` で医療者版 `src/clinician/**` が引き続き `platformRegistry`・`storageAdapter`・`cryptoAdapter`・`syncAdapter`・`patient/` に一切到達しないことを保証する。
4. **本番ビルド成果物の自動監査（`npm run verify:dist`）**:
   - `v2/scripts/verify-dist.ts` がビルド後の `v2/dist/` を検査し、①ソースマップ（`.map`）0 件、②全 JS チャンク 500 kB 未満、③`sw.js` プリキャッシュ一覧と実ファイルの 100% 一致、④機密トークン文字列や旧テンプレート配色（`#1d5244`・`#f6f3eb`）の非混入を自動保証し、GitHub Actions CI（`.github/workflows/v2-ci.yml`）へ組み込む。

---

## Task Breakdown & Order

- **Task 31**: Vite 8 チャンク分割 ＆ ゼロ依存 PWA Service Worker 生成プラグイン（`v2/scripts/pwaPlugin.ts`・`v2/vite.config.ts`）
- **Task 32**: PWA ランタイム登録・オフライン表示 ＆ Capacitor 統合アダプタ・設定（`v2/src/adapters/pwaAdapter.ts`・`v2/src/adapters/platformRegistry.ts`・`v2/capacitor.config.json`・`v2/src/App.tsx`・`v2/src/main.tsx`・`v2/src/styles/patient.css`）（TDD）
- **Task 33**: 本番成果物監査 CLI `verify:dist` ＆ CI 統合（`v2/scripts/verify-dist.ts`・`v2/package.json`・`.github/workflows/v2-ci.yml`・`v2/tests/shared/boundary.test.ts`）（TDD）
- **Task 34**: 統合リリース運用手順書・実機 QA チェックリスト・Capacitor 移行設計書（`v2/docs/BETA_AND_LAUNCH_RUNBOOK_V1.md`・`v2/docs/CAPACITOR_MOBILE_PLAN.md`）
- **Task 35**: 実ブラウザ完全オフライン PWA E2E（`v2/e2e/phase5-pwa-offline.spec.ts`・`v2/playwright.config.ts`）＆ スクリーンショット目視確認
- **Checkpoint 11**: 全技術ゲート（`typecheck`・`lint`・`validate:all`・`CI=true npm run test`・`build`・`verify:dist`・`test:e2e`）PASS・公開資産無変更・人間ゲート `NOT_RUN` 記録

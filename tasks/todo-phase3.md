# Phase 3 Task List — 医療者版 V1b（`C-06`〜`C-10` 追加 ＆ 招待制β準備）

- **Plan**: [tasks/plan-phase3.md](./plan-phase3.md)
- **Branch**: `v2/phase3`（PR #4 マージ後の `main` から分岐）
- **Phase 3 Out of Scope（ここでは作らない）**: 本物の LLM 接続・API キー・課金・`gateway/` 公開・一般公開（Ask first）、実患者情報入力、当事者版の本機能（Phase 4）、症例学習履歴の保存。

---

## Phase 3A: V1b Evidence Ledger & Cases

### Task 17: 根拠台帳の V1b 拡充（16 件追加・公開書誌照合）
- [x] `v2/data/clinician/evidence/sources.json` に V1b 用の 16 件を追加（計 48 件：NICE NG145・NG239・NG202・CG115・NG87・CG142・PH50、PubMed 系統的レビュー/総説/理論 8 件、厚生労働省 合理的配慮指針 1 件）
- [x] すべての追加出典に `checkedOn: "2026-12-04"` と、確認した範囲・医学レビューで精読すべき範囲を明記した `checkScope` を記入
- **Acceptance**: `parseSourceFile` と `validate:content` でスキーマ違反 0 件。全 URL が `https://` かつ公開ページ照合済み。
- **Verification**: `npm run validate:content`（根拠台帳 48 件・違反 0 件 PASS）

### Task 18: V1b 代表 5 症例データ（`C-06`〜`C-10`）作成
- [x] `v2/data/clinician/cases/C-06.json`（器質性・身体因性疾患、`safetyFirst: true`、第一優先 `baseline_clinical` + `mod-consult-physical-check` `TIER_3`）
- [x] `v2/data/clinician/cases/C-07.json`（依存症・嗜癖、離脱リスク/身体合併症評価を基準軸に、5 層・`anim-avoidance-loop`・`mi-practice`）
- [x] `v2/data/clinician/cases/C-08.json`（発達障害、発達歴・併存鑑別を基準軸に、5 層・`anim-friction-energy`・`anim-med-vs-function`・合理的配慮）
- [x] `v2/data/clinician/cases/C-09.json`（生活機能・回復期、現行合唱・図書館場面接続、5 層・`anim-friction-energy`・`anim-avoidance-loop`）
- [x] `v2/data/clinician/cases/C-10.json`（独立安全境界例、`safetyFirst: true`、第一優先 `baseline_clinical` + `mod-safety-support` `TIER_3`、認知・進化・栄養への矮小化禁止）
- **Acceptance**: 全 5 症例とも完全合成（`synthetic: true`）、`batch: "V1b"`、`reviewStatus: NOT_RUN`、ブリーフ 5 区分・レンズ全 5 層・必須 5 項目・`L3`/`L4` 競合仮説・固定ディベート 2 論点（各 3 視点以上、`validateConferenceOutput` 全通過）・介入マップを備え、臨床ガード（C7・C8）違反 0 件。
- **Verification**: `npm run validate:content`（10 症例・違反 0 件 PASS）

### Task 19: `contentCheck` と `validate:content` の V1 全 10 症例契約化（TDD）
- [x] `v2/src/clinician/model/contentCheck.ts` に `V1B_CASE_IDS`・`V1_CASE_IDS`（10 症例）を追加し、既定 `requiredCaseIds` を `V1_CASE_IDS` へ引き上げ
- [x] `batch` 整合チェック（`C-01`〜`C-05` は `V1a`、`C-06`〜`C-10` は `V1b`）を追加
- [x] `v2/tests/clinician/content-check.test.ts`・`v2/tests/clinician/validate-content-cli.test.ts` を更新（10 症例必須、`C-06`/`C-10` の安全最優先検証、`batch` 不一致検知）
- **Acceptance**: `validate:all` が V1 全 10 症例・根拠台帳 48 件・図解 5 本を検査して違反 0 件、10/10 症例を `NOT_RUN` として表示する。
- **Verification**: `npx vitest run tests/clinician`（7 files / 104 tests PASS）、`npm run validate:all`（違反 0 件 PASS）

### Checkpoint 7: V1 10 Cases Content Contract & Data
- [x] `npm run typecheck`・`npm run lint`・`npm run validate:all`・`npx vitest run tests/clinician` がすべて通る（2026-12-04 確認済み）
- [x] `git diff main -- public/ vercel.json README.md` が空

---

## Phase 3B: 10-Case UI, Gateway Cache, Beta Docs & E2E

### Task 20: 医療者版 UI 全 10 症例対応・フィルタ・`gateway/` 定型論点キャッシュ（TDD）
- [x] `v2/src/clinician/clinicianData.ts`：全 10 症例（`V1_CASES`・`V1A_CASES`・`V1B_CASES`）を読み込み
- [x] `v2/src/clinician/views/ClinicianWorkspace.tsx`：全 10 症例を学習可能にし、絞り込みフィルタ（すべて 10／V1a 5／V1b 5／安全・基準軸最優先 3）と `<CaseStudyView key={activeCase.id} ... />` を実装
- [x] `v2/src/clinician/animations/MechanismDiagram.tsx`：再生終了時の `setPlaying(false)` を純粋アップデータ外へ整理
- [x] `v2/gateway/types.ts`・`v2/gateway/worker.ts`：検証ゲート通過済み応答のみを保持する定型論点キャッシュ（TTL 付きインメモリ実装＋差し替え可能インターフェース、メトリクス `cacheHit` 付き）を追加
- [x] `v2/tests/clinician/views.test.tsx`・`v2/tests/clinician/conference/conference.test.ts`・`v2/tests/gateway/gateway.test.ts` にテストを追加（TDD：全 10 症例 `fixedDebate` の `validateConferenceOutput` 通過不変条件を含む）
- **Acceptance**: 10 症例すべて開いて 5 段階フローを完了でき、`C-06`・`C-10` で安全最優先バッジと `TIER_3` 介入マップが表示される。`gateway/` キャッシュは正常応答のみ再利用し、ゲート不通過・エラーはキャッシュしない。境界テスト（`boundary.test.ts`）が引き続き全 PASS。
- **Verification**: `CI=true npm run test`（20 files / 427 tests PASS）

### Task 21: 招待制β・独立医学レビュー・法務確認準備ドキュメント
- [x] `v2/docs/MEDICAL_REVIEW_CHECKLIST_V1.md`：全 10 症例・図解 5 本・根拠台帳 48 件の独立精神科専門医レビュー観点表（`C-03`・`C-06`・`C-10` の安全優先と薬理記載の重点項目を明示）
- [x] `v2/docs/RELEASE_READINESS_CLINICIAN_V1.md`：4 層検証ゲート（技術 PASS／医学レビュー `NOT_RUN`／形成的観察 `NOT_RUN`／実機・法務・LLM Ask-first `NOT_RUN`）と、利用規約・プライバシーポリシー・SaMD 非該当整理の草案アウトライン
- **Acceptance**: 検証未実施の項目を完了済みと書かず、非公開評価資材や秘密情報を一切含まない。
- **Verification**: 内容目視確認＋`git diff main -- public/ vercel.json README.md` が空

### Task 22: Playwright E2E 拡充 ＆ Phase 3 総合検証
- [x] `v2/e2e/phase3-v1b.spec.ts` を追加（全 10 症例一覧・フィルタ、`C-06`・`C-10` 安全最優先 5 段階フロー＆`TIER_3` 確認、`C-07` `MI practice`・`C-09` 図解確認、320px/文字 200% 横はみ出し 0、キーボード操作）
- [x] 実ブラウザ（Chromium）スクリーンショット撮影・目視確認（10 症例カタログ 1280px・安全最優先フィルタ 1280px・`C-06` 390px ライト・`C-10` 390px ダークの 4 枚を目視確認し崩れ・欠損なし）
- **Verification**: `npm run test:e2e`（8/8 tests PASS：Phase 2 5 本＋Phase 3 3 本）

### Checkpoint 8: Phase 3 技術完了
- [x] `npm run typecheck`・`npm run lint`（0 警告）・`npm run validate:all`（15 モジュール／10 症例／48 出典／5 図解、違反 0 件）・`CI=true npm run test`（20 files / 427 tests）・`npm run build`・`npm run test:e2e`（8/8 tests）がすべて PASS
- [x] `git diff main -- public/ vercel.json README.md` が空
- [x] 抑制コメント・テストスキップ（`@ts-ignore`・`@ts-nocheck`・`eslint-disable`・`.skip(`・`.only(`）が 0 件
- [x] 人間ゲート（全 10 症例独立医学レビュー 10/10 `NOT_RUN`・形成的観察 10/10 `NOT_RUN`・iOS/Android/Firefox/音声読み上げ実機確認 `NOT_RUN`・医療法務/SaMD 確認 `NOT_RUN`・外部 LLM 接続/公開 Ask first `NOT_RUN`）をすべて `NOT_RUN` として記録済み

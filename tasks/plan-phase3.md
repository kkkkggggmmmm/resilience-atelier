# Implementation Plan: レジリエンス・アトリエ v2.0 — Phase 3（医療者版 V1b 拡充 ＆ 招待制β準備）

- **Source specs（すべて Approved v1.0）**:
  - [spec/SPEC-clinician-formulation-os.md](../spec/SPEC-clinician-formulation-os.md)（第 2〜7 節、特に第 5.1 節 V1b・第 6.1 節 栄養範囲・第 7 節 V1 完了条件）
  - [spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md)（第 4 節 キャッシュ/レート制限・第 5 節 法務/SaMD・第 6 節 Phase 3 行）
  - [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md)（第 4.2 節 安全最優先症例 `C-03`・`C-06`・`C-10` と `TIER_3` 制約）
- **Target branch**: `v2/phase3`（`main` から分岐、PR #4 マージ後）
- **Task list**: [tasks/todo-phase3.md](./todo-phase3.md)
- **前提（Phase 1・2 から継続）**: `git diff main -- public/ vercel.json README.md` は常に空。新規実装は `v2/` 配下と `tasks/` のみ。`@ts-ignore`・`eslint-disable`・テストのスキップ・臨床ガード緩和・`reviewStatus` 偽装を行わない。本物の外部 LLM 接続・課金アカウント作成・`gateway/` 公開・一般公開は行わない（Ask first）。当事者版の本機能実装（Phase 4）には踏み込まない。

---

## 1. Overview

Phase 3 では、医療者版「学際的『見立て』の OS」の **V1 全 10 症例カタログを完成**させ、招待制βおよび独立医学レビュー・法務確認へ進める技術・運用準備を整える。

1. **根拠台帳の V1b 拡充（Task 17）**: `C-06`〜`C-10`（器質性・依存症・発達障害・生活機能回復期・独立安全境界例）に必要なガイドライン・系統的レビュー・法制度・理論文献 16 件を公開ページ（NICE・PubMed・厚生労働省）で照合し、`v2/data/clinician/evidence/sources.json` へ追加する（計 48 件）。
2. **V1b 代表 5 症例データ（Task 18）**: `C-06`（器質性・身体因性疾患、安全・基準軸最優先）・`C-07`（依存症・嗜癖）・`C-08`（発達障害）・`C-09`（生活機能・回復期、現行合唱・図書館場面接続）・`C-10`（独立安全境界例、安全・基準軸最優先）の完全合成 JSON を作成する。すべて `reviewStatus: NOT_RUN`。
3. **V1 全 10 症例契約への引き上げ（Task 19）**: `contentCheck.ts` の既定必須症例を `V1_CASE_IDS`（`C-01`〜`C-10`）へ引き上げ、`batch` 整合チェック（`C-01`〜`C-05` は `V1a`、`C-06`〜`C-10` は `V1b`）を追加し、`C-06`・`C-10` の安全最優先・`TIER_3` 接続を自動検証する。
4. **医療者版 UI 全 10 症例対応 ＆ 中継キャッシュ（Task 20）**: `clinicianData.ts`・`ClinicianWorkspace.tsx` で全 10 症例を学習可能にし、10 症例の見通しを保つフィルタ（すべて／V1a／V1b／安全・基準軸最優先）と症例切替時の状態分離（`key={activeCase.id}`）を追加する。また `gateway/worker.ts` に定型論点キャッシュ（仕様 §4）を組み込み、コスト圧縮と重複呼び出し抑止をテストで担保する。
5. **招待制β・人間ゲート準備ドキュメント（Task 21）**: 独立精神科専門医レビュー用の V1 全 10 症例チェックリスト、および正式先行リリースに向けた 4 層ゲート・利用規約/PP/SaMD 非該当整理の草案を `v2/docs/` に整備する（いずれも未確認・草案であることを明記）。
6. **Playwright E2E 拡充 ＆ 総合検証（Task 22）**: V1b（特に `C-06`・`C-10` の安全最優先フローと `TIER_3` 優先、10 症例フィルタ、`C-07`/`C-09` の図解・姉妹アプリ、320px/文字 200% 横はみ出し 0）を実ブラウザで検証し、スクリーンショットを目視確認する。

---

## 2. Dependency Graph

```text
Task 17: 根拠台帳 V1b 拡充（16 件追加・公開ページ照合）
   │
   └──► Task 18: V1b 代表 5 症例 JSON（C-06〜C-10）作成
           │
           └──► Task 19: contentCheck / validate:content を V1 全 10 症例契約へ引き上げ（TDD）
                   │
                   └──► [Checkpoint 7: V1 10 Cases Content Contract & Data]
                           │
                           ├──► Task 20: 医療者版 UI 全 10 症例対応・フィルタ・gateway 定型論点キャッシュ（TDD）
                           │
                           ├──► Task 21: 医学レビューチェックリスト ＆ 招待制β・法務整理草案（v2/docs/）
                           │
                           └──► Task 22: Playwright E2E 拡充・実ブラウザ目視確認・総合検証
                                   │
                                   └──► [Checkpoint 8: Phase 3 技術完了（人間ゲートは NOT_RUN）]
```

---

## 3. Architecture Decisions

1. **安全最優先 3 症例（`C-03`・`C-06`・`C-10`）の機械強制**
   - `SAFETY_FIRST_CASE_IDS`（Phase 1 で確定済み）に従い、`C-06`（身体因・器質性）と `C-10`（継続的威圧・ハラスメント）は `safetyFirst: true` とし、介入マップの第一優先（`priority: 1`）を `baseline_clinical` かつ `TIER_3_CONSULT_SAFETY_ONLY` モジュール（`C-06`: `mod-consult-physical-check`、`C-10`: `mod-safety-support`）に固定する。
   - `C-06`・`C-10` の両症例でも第 1〜5 層のレンズ枠はすべて揃えたうえで、心理・進化・栄養・認知の解釈で身体除外や安全確保を上書きしてはならない境界を `doNotOverclaim` と `forbiddenLeaps` に明記する。
2. **臨床ガードの一貫適用（薬は種類名まで・用量/一般名/処方指示/診断断定なし）**
   - Phase 2 で確定した `clinicalGuard.ts` を一切緩めず、`C-06`〜`C-10`（甲状腺・鉄/ビタミン B12・アルコール離脱・ADHD 薬理・トラウマ対応を含む）もすべて同じ規則で検証する。特に `C-06` の検査値表現や `C-08` の ADHD 治療薬記載で一般名・用量が混入しないよう徹底する。
3. **10 症例カタログの認知負荷管理**
   - 症例数が 5 → 10 へ倍増するため、`ClinicianWorkspace` に小さな絞り込みバー（`すべて（10）`・`V1a（5）`・`V1b（5）`・`安全・基準軸最優先（3）`）を追加し、320px・文字 200% でも折り返して横はみ出し 0 を維持する。既存の配色トークン（「藍の紙」）は変更しない。
4. **定型論点キャッシュの境界（`gateway/worker.ts`）**
   - 医療者カンファレンスの入力は `(caseId, topicId)` の有限な組だけなので、検証ゲートを通過した応答をオプションの `cache`（既定は TTL 付きインメモリキャッシュ、差し替え可能インターフェース）に保持し、同一論点の重複 LLM 呼び出しを抑止する。ゲート不通過・エラー応答はキャッシュしない。リクエスト本文のログ出力は引き続き禁止。

---

## 4. 人間ゲート（Phase 3 Exit Gate のうち自動検証では完了できない工程）

| ゲート | 状態 | 備考 |
|---|---|---|
| 独立精神科専門医による V1 全 10 症例・図解 5 本・根拠台帳 48 件の医学レビュー | `NOT_RUN` | チェックリストを `v2/docs/MEDICAL_REVIEW_CHECKLIST_V1.md` に整備。特に `C-03`・`C-06`・`C-10` の安全優先、`C-04`・`C-05`・`C-07`・`C-08` の薬理・鑑別範囲を重点確認。 |
| 専攻医〜若手専門医による形成的読者観察（招待制β） | `NOT_RUN` | 観察記録は非公開評価資材のためリポジトリに入れない。 |
| 実機検証（iOS Safari / Android Chrome / Firefox / VoiceOver / TalkBack） | `NOT_RUN` | 本ブランチの自動検証は Headless Chromium（Playwright）のみ。 |
| 法務・薬機法（SaMD 非該当）・利用規約・プライバシーポリシーの専門家確認 | `NOT_RUN` | 草案アウトラインを `v2/docs/RELEASE_READINESS_CLINICIAN_V1.md` に整理。 |
| 外部 LLM ベンダー・課金・`gateway/` 公開・正式デプロイ先の確定 | `NOT_RUN`（Ask first） | 既定ビルドはオフライン固定表示、`gateway/` は未接続 503 のまま。 |

---

## 5. Risks and Mitigations

| リスク | 影響度 | 軽減策 |
|---|---|---|
| `C-06`・`C-08` で一般名・用量・診断断定が紛れ込む | High | `validate:content`（`C7`・`C8`）で全文字列を機械検査し、臨床ガードは一切緩めない。 |
| 10 症例追加でカタログの情報量が増え、安全最優先症例や `NOT_RUN` 表示が埋もれる | Medium | フィルタ（安全・基準軸最優先 3 症例を含む）と V1a/V1b バッチ表示を設け、390px/320px/200% を実ブラウザと目視で確認する。 |
| V1b 出典の書誌誤りやリンク切れ | Medium | 追加する全 16 件の URL・書誌を公開ページ（NICE・PubMed・厚生労働省）で照合し、確認範囲を `checkScope` に明記する。 |
| `gateway/` キャッシュがゲート不通過出力を返す | High | `validateConferenceOutput` 通過後の `ValidatedDebate` のみをキャッシュし、不通過・エラー時は絶対にキャッシュしないテストを書く。 |

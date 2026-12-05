# 招待制β・独立医学レビュー 配布パッケージ総合ガイド（v2.0）

- **対象版**: レジリエンス・アトリエ v2.0（医療者版 V1 全 10 症例 ＋ 当事者版 V1 α 全 15 モジュール・3 空間）
- **現在の検証状態**: 第 1 層（自動技術検証・PWA オフライン E2E・`verify:dist`）のみ PASS。**第 2 層（独立医学レビュー）・第 3 層（形成的読者観察）・第 4 層（実機・法務・公開）はすべて `NOT_RUN`**。
- **最重要ルール（非公開保管）**: 本フォルダ内のファイルはすべて **空テンプレート** です。記入済みの評価票・レビューアの個人識別情報・読者観察メモ・録画／録音は **絶対に本リポジトリへコミットせず、リポジトリ外のアクセス制限された環境で保管** してください。

---

## 1. 同梱ファイルと配布先

| ファイル | 主な配布先 | 用途 |
|---|---|---|
| [CLINICIAN_REVIEW_SHEET_TEMPLATE.md](./CLINICIAN_REVIEW_SHEET_TEMPLATE.md) | 独立精神科専門医 | 医療者版 V1（全 10 症例・動的図解 5 本・根拠台帳 48 件）の独立医学レビュー評価票（空） |
| [PATIENT_REVIEW_AND_OBSERVATION_GUIDE.md](./PATIENT_REVIEW_AND_OBSERVATION_GUIDE.md) | 独立精神科専門医／観察ファシリテーター | 当事者版 V1 α（全 15 モジュール・3 仕組み図・4 場面・3 サウンド・5 条件ミックス）の医学レビュー評価票 ＆ 医療者群・状態別当事者群の形成的観察ガイド（空） |
| [DEVICE_QA_LOG_TEMPLATE.md](./DEVICE_QA_LOG_TEMPLATE.md) | 招待制βテスター・QA 担当 | iOS Safari / Android Chrome / Firefox / VoiceOver・TalkBack / 完全オフライン / Neon E2E 鍵復帰の実機 QA 記録表（空） |
| [../MEDICAL_REVIEW_CHECKLIST_V1.md](../MEDICAL_REVIEW_CHECKLIST_V1.md) | 独立精神科専門医 | 医療者版 10 症例・5 図解の重点監査ポイント詳細 |
| [../BETA_AND_LAUNCH_RUNBOOK_V1.md](../BETA_AND_LAUNCH_RUNBOOK_V1.md) | 開発・運用責任者 | 統合 4 層ゲート総覧・姉妹アプリ開放ゲート・Ask-First 一覧 |
| [../PRODUCTION_INFRA_DESIGN_DRAFT.md](../PRODUCTION_INFRA_DESIGN_DRAFT.md) | 開発・運用責任者 | Neon Postgres・配信構成・AI 中継ゲートウェイの設計相談ドラフト（Ask first） |

---

## 2. レビューア／βテスター向け 起動手順（現時点：ローカル本番ビルド確認）

本番・招待制βホスティング URL の確定（Ask first）前でも、以下の手順で本番同等ビルド（Service Worker オフライン対応・チャンク分割済み・外部 AI 未接続の固定ビュー）をローカル起動して確認できます。

```bash
cd v2
npm ci
npm run build
npm run verify:dist
npm run preview -- --host 127.0.0.1 --port 4173
```

ブラウザで `http://127.0.0.1:4173/` を開いて確認します（実機スマートフォンから同一 Wi-Fi で試す場合や、招待制β URL を使う場合は、承認済みの HTTPS プレビュー環境を利用してください。Web Crypto E2E 暗号化および Service Worker は `localhost` / `127.0.0.1` または `https://` でのみ動作します）。

### 配布前の自動健全性確認コマンド（開発者用）
```bash
cd v2
npm run typecheck && npm run lint && npm run validate:all && npm run test && npm run build && npm run verify:dist
```

---

## 3. 確認完了後のステータス更新契約（コード反映手順）

独立レビューや形成的観察が完了し、指摘事項の修正・再確認を終えたあと **のみ**、データファイル内の `reviewStatus` を更新します。技術 PASS だけで `APPROVED` や `OBSERVED` へ変更してはいけません。

1. **医療者版 症例（`v2/data/clinician/cases/C-01.json`〜`C-10.json`）・動的図解（`v2/data/clinician/animations/animations.json`）**
   - `reviewStatus.medicalReview`: `"NOT_RUN"` → `"IN_REVIEW"` → `"APPROVED"`
   - `"APPROVED"` へ変更する場合は `validate:content` ルール `C10` により **`medicalReviewRecord: { "reviewedOn": "YYYY-MM-DD", "reviewerRole": "独立精神科専門医（例）" }`** の併記が必須です（個人名は入れず役割のみ記録）。
   - 形成的読者観察完了時：`reviewStatus.readerCheck` を `"OBSERVED"` とし、**`readerCheckRecord: { "observedOn": "YYYY-MM-DD", "participants": "専攻医・若手専門医 N 名" }`** を併記します。
2. **共通モジュール（`v2/data/shared/modules.json`）・当事者版メディア（`v2/data/patient/media/profiles.json`）**
   - 独立医学レビュー完了後に `reviewStatus.medicalReview` を `"APPROVED"` へ、状態別・形成的観察完了後に `reviewStatus.readerCheck` を `"OBSERVED"` へ更新します（詳細な日付・指摘履歴はリポジトリ外の非公開台帳と紐付けて管理します）。
3. **更新後の必須再検査**
   - すべての更新後に `npm run validate:all && npm run test` を実行し、違反 0 件を確認します。

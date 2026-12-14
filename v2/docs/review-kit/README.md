# 招待制β・独立医学レビュー 配布パッケージ総合ガイド（v2.0）

- **対象版**: レジリエンス・アトリエ v2.0（医療者版 V1 全 10 症例 ＋ 当事者版 V1 α 全 15 モジュール・3 空間）
- **現在の検証状態**: 第 1 層（自動技術検証・PWA オフライン E2E・`verify:dist`）のみ PASS。**第 2 層（独立医学レビュー）・第 3 層（形成的読者観察）・第 4 層（実機・法務・公開）はすべて `NOT_RUN`**。
- **画面との対応**: この資料は、2026-12-13 の全体レビューの手直し（段 0〜3・仕上げ）と、2026-12-14 の保存の知らせの直しを入れた画面に合わせています。手直しを入れる前のビルドでは、画面の言葉や確認項目が合わないものがあります。資料の中の `A-2` `B-13` などは、その全体レビューの指摘の番号です。
- **最重要ルール（非公開保管）**: 本フォルダ内のファイルはすべて **空テンプレート** です。記入済みの評価票・レビューアの個人識別情報・読者観察メモ・録画／録音は **絶対に本リポジトリへコミットせず、リポジトリ外のアクセス制限された環境で保管** してください。

---

## 1. 同梱ファイルと配布先

| ファイル | 主な配布先 | 用途 |
|---|---|---|
| [CLINICIAN_REVIEW_SHEET_TEMPLATE.md](./CLINICIAN_REVIEW_SHEET_TEMPLATE.md) | 独立精神科専門医 | 医療者版 V1（全 10 症例・動的図解 5 本・根拠台帳 48 件）の独立医学レビュー評価票（空）。開発側が決めずに残した 2 点（鑑別の札「事実から挙がる」・`C-10` の煙探知器の図）を 3 章にまとめています |
| [PATIENT_REVIEW_AND_OBSERVATION_GUIDE.md](./PATIENT_REVIEW_AND_OBSERVATION_GUIDE.md) | 独立精神科専門医／観察ファシリテーター | 当事者版 V1 α（全 15 モジュール・3 仕組み図・4 場面・3 サウンド・5 条件ミックス）の医学レビュー評価票 ＆ 医療者群・状態別当事者群の形成的観察ガイド（空）。開発側が決めずに残した所（危機の言葉の一覧・言い換えの控えめさ・赤い枠の文・自分の連絡先の位置）を 1-3 にまとめています |
| [DEVICE_QA_LOG_TEMPLATE.md](./DEVICE_QA_LOG_TEMPLATE.md) | 招待制βテスター・QA 担当 | iOS Safari / Android Chrome / Firefox / VoiceOver・TalkBack / 完全オフライン / Neon E2E 鍵復帰の実機 QA 記録表（空）。iPhone の Safari で 8 日あける確認（`Q-09`）を含みます |
| [SUPPORT_HOURS_CHECK_SHEET_TEMPLATE.md](./SUPPORT_HOURS_CHECK_SHEET_TEMPLATE.md) | 開発・運用責任者（または委ねた確認担当） | 支援先の窓口 11 件と 119・110 の番号・受付時間・出典を、公式の情報で確かめる表（空）。**相談の電話そのものにはかけません**。3 か月ごとと公開の前に使います |
| [../MEDICAL_REVIEW_CHECKLIST_V1.md](../MEDICAL_REVIEW_CHECKLIST_V1.md) | 独立精神科専門医 | 医療者版 10 症例・5 図解の重点監査ポイント詳細 |
| [../BETA_AND_LAUNCH_RUNBOOK_V1.md](../BETA_AND_LAUNCH_RUNBOOK_V1.md) | 開発・運用責任者 | 統合 4 層ゲート総覧・姉妹アプリ開放ゲート・Ask-First 一覧 |
| [../PRODUCTION_INFRA_DESIGN_DRAFT.md](../PRODUCTION_INFRA_DESIGN_DRAFT.md) | 開発・運用責任者 | Neon Postgres・配信構成・AI 中継ゲートウェイの設計相談ドラフト（Ask first） |

### 1-2. 2026-12-13・14 の手直しで、レビューする人が知っておくとよい変化

- **支援先**: `#いのちSOS` の受付時間を運営団体の 9:00〜22:30 に合わせました。「いま受付中」の札は端末の時計から出した目安で、時間外のときは 24 時間の窓口を隣に出します。当事者側から開いたときだけ、119・110 のすぐ下に「自分の連絡先」（3 件まで・端末の中だけ）があります（この位置は 2026-12-14 に Owner が決めました）。背の低い画面では、スクロールすると右下に小さな「支援先」が出ます。
- **試作の知らせ**: まだ本物でない 4 つの機能（暗号化した同期・Web 版の通知・AI につないでいない言い換え・独立アプリ）は、枠の最初の 1 行が「試作です。まだ使えません。」です。
- **危機の言葉**: 言い換えの欄で拾う言い回しを広げ、言い換えの結果の下にはいつも支援先の 1 行を出します。最終の一覧は医学レビューで決めます（当事者版ガイドの 1-3）。
- **記録を守る**: 記録が置き換わる・消える操作には、件数を見せる確認か「元に戻す」が付きました。「端末の記録をすべて消す」は、同期用の暗号化コピーと「自分の連絡先」も消します。新しく始める合言葉は 15 文字以上です。
- **保存の知らせ**（2026-12-14）: 「控えました ✓」「ポケットへ残しました。」などは、端末への書き込みが終わってから出ます。書けなかったときは、押した場所の近くに「保存できませんでした」が赤い枠で出ます（同じ文をページの上にもう 1 つ出すことはしません）。開いた直後、記録を読み終える前に押した操作は「もう一度お願いします」と出ます。
- **止まらない画面**: 読み込みに失敗しても真っ白にならず、119・110・よりそいホットラインの番号が残ります。ないアドレスを開くと、知らせを出して表示できる画面へ移ります。新しい版は「更新する」を押したときだけ切り替わります。
- **医療者版**: 鑑別の札「事実から挙がる」と `C-10` の煙探知器の図は、医学レビューで決める点として残しています。1 文字キーの近道は、症例画面で切れます。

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
# 実ブラウザの通しテスト（e2e）と、画面の見やすさ・使いやすさの自動点検
CI=1 npm run test:e2e -- --trace off
npm run audit:ux && npm run audit:a11y
```

`npm run audit:a11y` は作業用のフォルダ `v2/.tmp-ux-audit/` を残します。リポジトリには入れないでください。支援先の受付時間を直したときは、`npx vitest run tests/support-lines.test.ts` も通します（[SUPPORT_HOURS_CHECK_SHEET_TEMPLATE.md](./SUPPORT_HOURS_CHECK_SHEET_TEMPLATE.md)）。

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

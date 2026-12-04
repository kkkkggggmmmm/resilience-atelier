# Phase 4 Task List — 当事者版 V1 α（`patient-skill-studio`）

- **Plan**: [tasks/plan-phase4.md](./plan-phase4.md)
- **Branch**: `v2/phase4`（PR #5 マージ後の `main` `b9bac39` から分岐）
- **Out of Scope（Phase 4 では実行しない）**: 本番 Supabase／クラウド課金・デプロイ、外部 LLM／音楽／動画の本番 API 接続と課金（Ask first）、実患者データ・非公開評価資材の投入、医学レビュー／読者観察の完了扱い。

---

## Phase 4A: Patient Data, Safety Engine, Store & `validate:patient`

### Task 23: 当事者データ契約・3 トーン辞書・全 15 モジュールメディアプロファイル・ミックス/言い換えシード
- [x] `v2/src/patient/model/types.ts`：`StudioGear`・`CopyTone`・`MediaSlot`・`IfThenPocketItem`・`ModuleMediaProfile`・`ConditionCard`・`PatientStateSnapshot`・`RecoverySessionRecord` 等の厳格型定義
- [x] `v2/data/patient/tones/tones.json`：3 トーン（`calm` / `smart` / `friendly`）のスタジオ文言＋安全/リカバリー固定文体（`calm` ロック）
- [x] `v2/data/patient/media/profiles.json`：全 15 `SharedModule` の適材適所マッチング（`TIER_3` 4 件は `matchedSlots: []` 強制、動画スロットは字幕・台本・3 コマ静止画代替必須、音楽スロットは無音テキスト＆外部注意代替必須、仕組みアニメは当事者平易ステップ定義付き）
- [x] `v2/data/patient/mix/scenarios.json`：`TIER_1`/`TIER_2` 向けの条件カード＆監修済み固定分岐カード（強み／残る負担／別解／持ち帰り一文）と定型言い換え候補
- **Acceptance**: 15 モジュールすべてが 1 対 1 で `ModuleMediaProfile` を持ち、`TIER_3` の `matchedSlots` は全件空配列。
- **Verification**: `npm run typecheck` PASS

### Task 24: 危機語検知・統制言い換えガード・条件ミックス・おかえり判定 ＆ `validate:patient` CLI（TDD）
- [x] `v2/src/patient/ai/crisisGuard.ts`：危機語検知（`detectCrisisSignals`、`mustTrigger`/`mustNotTrigger` 自己検査付き）＋ `TIER_3` 遮断＋ `buildExternalPayload({ kind: "patient_rephrase", ... })` 連携＋固定候補フォールバック
- [x] `v2/src/patient/studio/welcomeBack.ts`：休眠期間判定（既定 7 日以上で責めない「おかえりなさい」3 択）＋漸進的オーダーメイドのローカル提案ルール
- [x] `v2/src/patient/mix/conditionMix.ts`：`TIER_1`/`TIER_2` 限定の条件ミックス評価（`TIER_3` は型＋実行時で拒否、採点なし）
- [x] `v2/src/patient/model/patientCheck.ts` ＆ `v2/scripts/validate-patient.ts`：ルール P1〜P6 の自動検査 CLI（`npm run validate:patient` を追加し `validate:all` へ統合）
- [x] `v2/tests/patient/patient-engine.test.ts`・`v2/tests/patient/validate-patient-cli.test.ts`（TDD）
- **Acceptance**: `validate:patient` が P1〜P6 違反 0 件（15 プロファイル／`TIER_3` 隔離 4 件／仕組み図解 3 本／条件 5 件）で通過し、危機語・`TIER_3` メディア混入・禁止コピー/ストリーク表現・代替欠落を確実に失敗させる。
- **Verification**: `npx vitest run tests/patient`、`npm run validate:all` PASS

### Task 25: ローカルファースト保存ストア ＆ ゼロ知識 E2E 暗号化同期エンジン（TDD）
- [x] `v2/src/adapters/syncAdapter.ts`：差し替え可能な暗号化同期トランスポート契約（`Keyring`＋`EncryptedEnvelope` のみ送受信、平文拒否、未接続スタブ＋メモリ/ローカル検証ボールト実装）
- [x] `v2/src/patient/store/patientStore.ts`：`storageAdapter.ts`（IndexedDB）で If-Then ポケット（最大 3 ピン推奨・残りは棚へ）・`PersonalResource`・診察で見せる一行・回復記録・トーン/通知設定を永続化（保存不可時は黙って捨てず失敗理由を返す、2 ステップ全削除＆書き出し対応）
- [x] `v2/src/patient/store/encryptedSync.ts`：`cryptoAdapter.ts`（`createKeyring`・`unlockKeyring`・`encryptJson`・`decryptJson`）と `syncAdapter.ts` を統合（合言葉設定→1 回限りリカバリキー返却→端末内暗号化アップロード→別端末復号→鍵紛失時のクラウド破棄＆ローカル再初期化）
- [x] `v2/tests/patient/store-and-sync.test.ts`（TDD：`fake-indexeddb` + 実 Web Crypto API）
- **Acceptance**: ログインなしでローカル永続化・書き出し・全削除が完結し、任意 E2E 同期では平文が一切トランスポートへ渡らず、合言葉・リカバリキー・改ざん検知・クラウド破棄再初期化がすべて通る。
- **Verification**: `npx vitest run tests/patient/store-and-sync.test.ts` PASS

### Checkpoint 9: Phase 4A Engine & Validator
- [x] `npm run typecheck`・`npm run lint`（0 警告）・`npm run validate:all`・`CI=true npx vitest run tests/patient tests/shared tests/adapters`（10 files / 241 tests）がすべて PASS
- [x] `git diff main -- public/ vercel.json README.md` が空

---

## Phase 4B: Patient Skill Studio UI, Docs & E2E

### Task 26: 空間 1「今すぐポケット」＆おかえり設計 UI（TDD）
- [x] `v2/src/patient/pocket/PocketSpace.tsx`：If-Then ポケット（最大 3 ピン・編集・棚へ移す・削除＋初回即用定型一文）、`PersonalResource` 登録・削除（`origin: "personal_resource"` の視覚区別と外部非送信明記）、支援先 1 タップ導線
- [x] `v2/src/patient/pocket/ClinicLineCard.tsx`：診察で見せる一行（事前確認／編集 → 単一行の大きな表示モード →「見せ終わる」ボタン・印刷ボタン・削除ボタンとの明確分離）
- [x] `v2/src/patient/studio/WelcomeBackBanner.tsx`：休眠復帰時の責めない「おかえりなさい」3 択（以前の一文を開く／30 秒だけ見る／今日は休む）
- [x] `v2/tests/patient/pocket-views.test.tsx`（TDD）
- **Acceptance**: 無入力 1 タップで今すぐ使える一文・診察一行・支援先へ到達でき、削除と「見せ終わる」が混同しない。
- **Verification**: `npx vitest run tests/patient/pocket-views.test.tsx` PASS

### Task 27: 空間 2「今日のスタジオ」・4 メディアスロット・条件ミックス・`TIER_3` 厳格隔離 UI（TDD）
- [x] `v2/src/patient/media/PatientDiagramCard.tsx`・`v2/src/patient/media/PatientMediaDeck.tsx`：4 スロット適材適所表示（当事者平易インタラクティブ SVG＋`prefers-reduced-motion` 静止ステップ図、監修場面の停止点・同期字幕・台本・3 コマ静止画代替、デフォルト無音・任意再生の呼吸ペーシング／移行サウンド＋無音テキスト＆外部注意案、明示送信確認＋手動編集＋危機語即停止付きの統制言い換えパネル）
- [x] `v2/src/patient/mix/ConditionMixPanel.tsx`：`TIER_1`/`TIER_2` 限定の条件ミックス遊び（正誤採点なし、強み／残る負担／別解／ポケットへ持ち帰り）
- [x] `v2/src/patient/studio/ModuleDetailView.tsx`：`TIER_1`/`TIER_2` 学習ループ（`TIER_2` は冒頭に `whenNotToUse`・`alternatives` 固定表示）と、`TIER_3` 専用相談準備ビュー（練習・ゲーム・ミックス・AI・動画・音楽を完全排除＋通常相談と緊急 119/110 の分離）
- [x] `v2/src/patient/studio/StudioSpace.tsx`：3 ギア切替（練習／整える／リカバリー、選ばず直行可）＋リカバリーの「今日は休む（回復セッション完了）」＋5 棚＆8 テーマ選択
- [x] `v2/tests/patient/studio-views.test.tsx`（TDD）
- **Acceptance**: `TIER_3` で練習・ミックス・AI・動画・音楽が一切表示されず、危機語入力で AI が即停止して支援先導線が出る。
- **Verification**: `npx vitest run tests/patient/studio-views.test.tsx` PASS

### Task 28: 空間 3「アトリエの棚」・通知/同期/データ管理 UI ＆ シェル統合
- [x] `v2/src/patient/shelf/ShelfSpace.tsx`・`v2/src/patient/shelf/EncryptedSyncPanel.tsx`：壊れない蓄積（ストリーク/％/鍵/ランキング一切なし）、オプトイン習慣通知（`notificationAdapter.ts`、初期完全オフ、1 タップ解除）、端末データ書き出し・2 ステップ全削除、任意 E2E 暗号化同期 UI（合言葉・1 回限りリカバリキー・暗号化保存・クラウド破棄＆再初期化・Ask-First 未接続明記）
- [x] `v2/src/patient/PatientWorkspace.tsx`・`v2/src/styles/patient.css`・`v2/src/shell/HomeScreens.tsx`・`v2/src/App.tsx`・`v2/src/main.tsx`：当事者版 V1 α をシェルへ統合（「藍の紙」トークン厳守・生 hex 0 件・320px/200% はみ出し 0・印刷対応）
- [x] `v2/tests/patient/workspace.test.tsx`（TDD）
- **Acceptance**: 3 空間がスムーズに往復でき、医療者版への切替時も個人データが一切漏れない。
- **Verification**: `npx vitest run tests/patient` PASS

### Task 29: 当事者版準備ドキュメント ＆ 既存シェル・境界テスト更新
- [x] `v2/docs/RELEASE_READINESS_PATIENT_V1.md`：4 層ゲート現在地（技術 PASS／医学レビュー P3 含む `NOT_RUN`／状態別当事者の形成的読者観察［トーン A/B/C 検証含む］`NOT_RUN`／実機・VoiceOver/TalkBack・法務/SaMD・外部 AI/クラウド同期 Ask-First `NOT_RUN`）と撤回・縮小条件
- [x] `v2/tests/shell.test.tsx`：`PatientHome` のステータスチップ検証を `V1 α` に整合（既存の 5 棚・119/110・支援先・切替検証はすべて維持）
- [x] `v2/tests/shared/boundary.test.ts`：医療者→当事者境界の維持に加え、当事者版コードが `clinician/` を参照しないことも自動検証
- **Acceptance**: 全単体・境界テストが `CI=true` で PASS。
- **Verification**: `CI=true npm run test`（26 files / 453 tests PASS）

### Task 30: Phase 4 Playwright E2E ＆ 実ブラウザ視覚監査
- [x] `v2/e2e/phase4-patient.spec.ts`：初回 30 秒 Aha＆If-Then ポケット保存・リロード保持、`PersonalResource` 登録、診察で見せる一行（単一行モード→見せ終わる／削除分離）、`TIER_3` 厳格隔離、危機語入力時の AI 即停止＋支援先導線、無音デフォルト＆`prefers-reduced-motion` 静止ステップ図、任意 E2E 暗号化同期の鍵作成→40 字リカバリキー表示→2 ステップ全削除→リカバリキー復号、390px ＆ 320px（文字 200%）横はみ出し 0
- [x] `v2/playwright.config.ts`：`phase4` spec を実行対象に追加
- [x] 実ブラウザ（Chromium）スクリーンショット 5 枚を撮影・目視確認（Space 1 ポケット 1280px・Space 2 `TIER_2` 条件ミックス 1280px・`TIER_3` 相談準備 390px・診察一行ダーク 390px・Space 3 棚＆同期 390px）、折り返しチップ余白を微調整
- **Verification**: `npm run test:e2e`（11/11 tests PASS：Phase 2 5 本＋Phase 3 3 本＋Phase 4 3 本）

### Checkpoint 10: Phase 4 技術完了
- [x] `npm run typecheck`・`npm run lint`（0 警告）・`npm run validate:all`（ontology + content + patient 違反 0 件）・`CI=true npm run test`（26 files / 453 tests）・`npm run build`・`npm run test:e2e`（11/11 tests）がすべて PASS
- [x] `git diff main -- public/ vercel.json README.md` が空
- [x] 抑制コメント・テストスキップ（`@ts-ignore`・`@ts-nocheck`・`eslint-disable`・`.skip(`・`.only(`）が 0 件、生 hex 0 件
- [x] 人間ゲート（当事者版独立医学レビュー P3 含む `NOT_RUN`・状態別形成的読者観察［トーン A/B/C 検証］`NOT_RUN`・実機/音声読み上げ `NOT_RUN`・医療法務/SaMD `NOT_RUN`・外部 AI/Supabase クラウド接続 Ask first `NOT_RUN`）をすべて `NOT_RUN` として記録済み

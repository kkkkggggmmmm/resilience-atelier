# Phase 2 Task List — 医療者版 V1a（α）

- **Plan**: [tasks/plan-phase2.md](./plan-phase2.md)
- **Branch**: `v2/phase2`（`v2/phase1` から分岐）
- **Phase 2 Out of Scope（ここでは作らない）**: V1b の 5 症例（`C-06`〜`C-10`。Phase 3）、本物の LLM への接続・API キー・課金・中継サーバーの公開（Ask first）、実患者情報の入力、当事者版の本機能（Phase 4）、症例の保存・学習履歴。
- **2026-12-03 人間の選択**: ブランチは `v2/phase2` を新設／中継サーバーのコードまで作る（公開・本物の AI 接続はしない）／薬は種類名まで・量は書かない／`@playwright/test` 1.63.0 を開発用に追加。

---

## Phase 2A: Content Contract & Validator

### Task 9: 症例データ契約（型・形チェッカー・読み込み）
- [x] `src/shared/schema.ts`：小さな形チェッカー（文字列・数値・真偽・選択肢・配列・オブジェクト・省略可、知らない項目の報告、パス付きの問題一覧）
- [x] `src/clinician/model/caseTypes.ts`：症例（事実・基準軸・レンズ・固定ディベート・介入マップ・セルフチェック）、根拠台帳、図解定義、カンファレンスの視点の型
- [x] `src/clinician/model/parseContent.ts`：症例・根拠台帳・図解定義の JSON を型付きで読む（例外を投げず、問題を返す）
- **Acceptance**: 正しい例が読め、欠落・型違い・知らない項目・不正な ID がそれぞれパス付きで報告される。
- **Verification**: `npx vitest run tests/clinician/schema.test.ts tests/clinician/content-check.test.ts`（読み込みの問題 — 知らない項目・ファイル名と ID の不一致・ID の重複 — は content-check の SCHEMA のテストで確かめる）

### Task 10: 内容の自動検証ルールと臨床ガード
- [x] `src/clinician/model/clinicalGuard.ts`：用量・薬の一般名・処方の指示・診断の断定を検出（NFKC 正規化、否定・留保が続く一致は除外）
- [x] `src/clinician/model/contentCheck.ts`：C1 必須 5 項目／C2 事実の参照整合／C3 根拠台帳の参照と L1 の出典種別／C4 L3・L4 の競合仮説／C5 基準軸の優先（安全最優先症例の介入マップ）／C6 参照先（モジュール・姉妹アプリ・図解・視点）／C7 処方に関する記述の禁止／C8 診断の断定の禁止／C9 図解定義／C10 レビュー状態の記録／COVERAGE（V1a 5 症例・各症例 5 層・図解 5 本）
- **Acceptance**: ルールごとに「違反すると失敗し、直すと通る」テストがある。臨床ガードは必ず検出する例文と、検出してはいけない例文（否定文・「診断を確定する前に」等）の両方を持つ。
- **Verification**: `npx vitest run tests/clinician`

### Task 11: `validate:content` CLI とフィクスチャ
- [x] `scripts/validate-content.ts`（終了コード 0: 違反なし／1: 違反あり。読めない・JSON として壊れたファイルも違反として 1／2: 使い方の誤り。`--data-dir`・`--shared-dir` で差し替え可）
- [x] `tests/fixtures/content/violations/` に違反だらけの症例一式を置き、全ルールが検出されることを確かめる
- [x] `package.json`：`validate:content` を追加し、`validate:all` を `validate:ontology` + `validate:content` にする
- **Acceptance**: 正本データで 0 件、フィクスチャで全ルールが検出される。医学レビュー・読者観察の状態を症例ごとに表示する。
- **Verification**: `npm run validate:all`、`npx vitest run tests/clinician/validate-content-cli.test.ts`

---

## Phase 2B: V1a Content & Views

### Task 12: 根拠台帳・V1a 5 症例・図解定義（データ）
- [x] `data/clinician/evidence/sources.json`：書誌情報を公開ページで照合した出典のみ（確認日と確認範囲を記録）
- [x] `data/clinician/cases/C-01.json`〜`C-05.json`：事実リスト、基準軸、5 層すべてのレンズ、固定ディベート（2 論点以上）、介入マップ、セルフチェックの選択肢。`reviewStatus` は `NOT_RUN`
- [x] `data/clinician/animations/animations.json`：図解 5 本の操作値・段階・静止図の説明・模式図の注記
- **Acceptance**: `validate:content` が 0 件。`C-03` は介入マップの第一優先が基準軸と TIER_3（相談・安全のみ）から始まる。
- **医学レビュー観点（人間ゲート用メモ）**: 基準軸の鑑別と安全評価の漏れ／精神病水準のうつ病で心理・進化・栄養の解釈が標準治療の検討を上書きしていないか／双極症・統合失調症の薬理記載が種類名の範囲で正確か／証拠水準バッジの妥当性／L4 の解釈枠が診断根拠のように読めないか
- **Verification**: `npm run validate:content`

### Checkpoint 4: Content Contract & V1a Data（2026-12-03 完了）
- 当初は Task 11 の直後に置いたが、`validate:all` が正本データ（Task 12）を必要とするため、Task 12 の後へ移した。
- [x] `npm run typecheck`・`npm run lint`・`npm run test`・`npm run validate:all` が通る（テスト 16 ファイル・386 件。`validate:content` は 5 症例・根拠台帳 32 件・図解 5 本で違反 0 件）
- [x] `git diff main -- public/ vercel.json README.md` が空
- 人間ゲート: 5 症例と図解 5 本の医学レビュー・読者観察は、すべて未実施（`NOT_RUN`）のまま。

### Task 13: 症例の学習フロー画面（2026-12-03 完了）
- [x] 症例一覧（V1a 5 症例。V1b は準備中として名前だけ、`src/clinician/views/ClinicianWorkspace.tsx`）
- [x] 1 症例ブリーフ（事実 ID 付き）→ 2 任意セルフチェック（スキップ可・採点なし）→ 3 マルチレンズ（基準軸を先頭に固定・広幅では左列固定、5 層のタブ、2 層並列比較、証拠水準バッジは色＋枠線形状＋L1〜L4 記号で区別）→ 4 カンファレンス → 5 介入マップ（4 列。狭い画面では縦に積む）
- [x] 医療者領域標識と「当事者用の画面へ戻る」を、症例画面でも常に出す（`src/shell/HomeScreens.tsx` から `footer` 注入により `src/clinician/**` と `src/shell/**` の境界も維持）
- **Acceptance**: キーボードだけで全段を行き来できる（タブは矢印キー・Home・End）。段の切替で見出しへフォーカスが移る。レビュー状態「医学レビュー未実施」が症例ごとに見える。
- **Verification**: `npx vitest run tests/clinician/views.test.tsx`（4/4 PASS）

### Task 14: 動的図解 5 本（2026-12-03 完了）
- [x] `anim-avoidance-loop`・`anim-friction-energy`・`anim-smoke-detector`・`anim-med-vs-function`・`anim-defense-projection`（`src/clinician/animations/diagrams.tsx`・`MechanismDiagram.tsx`）
- [x] 操作値（スライダー）で図が変わり、数値の意味を文章でも読み上げる。「再生」で段階表示、停止できる（自動再生なし）
- [x] 動きを減らす設定・印刷では静止ステップ図（再生ボタンを出さず、静止ステップ一覧と操作値スライダーを維持）
- **Acceptance**: 5 本すべてに描画部品があり、操作値の変更が図と説明文の両方に反映される。動きを減らす設定で自動再生の部品が出ない。
- **Verification**: `npx vitest run tests/clinician/animations.test.tsx`（7/7 PASS）

### Checkpoint 5: V1a Content & Views（2026-12-03 完了）
- [x] 全コマンドが通る。実ブラウザ（Headless Chrome / Playwright）で 390px・320px・文字 200% の全段（症例一覧・ブリーフ・セルフチェック・マルチレンズ・図解・カンファレンス・介入マップ・支援先）で横はみ出し 0（`scrollWidth <= innerWidth`）を確認。あわせて Phase 1 レビューの優先修正（ダークモード印刷の白地黒字リセット、PWA アイコン・メタデータの「藍の紙」統一、アダプタ hardening、動的 `document.title`、`#` 短縮番号の手動発信注記、`.github/workflows/v2-ci.yml`）を適用済み。

---

## Phase 2C: Conference Gate & Integration

### Task 15: 多視点カンファレンス（2026-12-03 完了）
- [x] `src/clinician/conference/gate.ts`：出力のスキーマ（余計な項目拒否）・3 視点以上・未定義 `factId`（配列＋文中引用）・症例にない数値・用量・薬名・診断の断定・処方の指示・視点名を検査し、1 つでも当たれば破棄
- [x] `src/adapters/conferenceTransport.ts`：8 秒で打ち切る通信（時間切れ・通信断・レート制限 429・HTTP エラー・JSON でない応答を区別、`https:` または loopback のみ許可）
- [x] `src/clinician/conference/client.ts`：接続先なし／ゲート不通過／時間切れ／通信断 → 固定ディベートへ、理由を添えて切り替え（送信ペイロードは `buildExternalPayload({ kind: "clinician_conference", caseId, topic })` のみ）
- [x] `gateway/`：Cloudflare Workers 形式の中継サーバー（`gateway/worker.ts`・`context.ts`・`types.ts`。要求の検査、症例 JSON からの参照文脈づくり、AI 呼び出しの差し替え部品、二重出力ゲート、回数制限、本文を記録しない匿名計測。既定 export は未設定 503）。代役 AI で試験
- [x] 画面（`src/clinician/views/ConferencePanel.tsx`）：論点を選ぶ（自由記述なし）、固定ディベート（視点・発言・参照事実・証拠水準・反証の問い・対立点）
- **Acceptance**: 捏造パターン（未定義 factId・症例にない検査値・用量・薬名・断定・処方指示・スキーマ違反・余計な項目）を 100% 遮断。時間切れ・通信断でも固定表示に切り替わる。
- **Verification**: `npx vitest run tests/clinician/conference tests/gateway`（conference 15/15 PASS・gateway 5/5 PASS）

### Task 16: E2E と Phase 2 統合検証（2026-12-03 完了）
- [x] `@playwright/test` 1.63.0（開発用）と `npm run test:e2e`（`playwright.config.ts`・`e2e/phase2.spec.ts`・`e2e/conference-fallback.spec.ts`）
- [x] 390px・320px・文字 200%・119/110 の 1 行維持・キーボード（5 層タブ矢印＋見出しフォーカス）・動きを減らす設定・ダークモード印刷・印刷用の静止図・通信なし・捏造応答・通信断・8 秒時間切れ
- **Verification**: `npm run test:e2e`（5/5 PASS）

### Checkpoint 6: Phase 2 技術完了（2026-12-03 完了）
- [x] `npm run typecheck`・`npm run lint`（警告 0 件）・`npm run validate:all`（オントロジー 15 モジュール／5 症例・根拠台帳 32 件・図解 5 本、違反 0 件）・`npm run test`（20 ファイル・421 件 PASS、境界テスト 18/18 PASS）・`npm run test:e2e`（5 件 PASS）・`npm run build`（`dist/` 生成成功）がすべて通る
- [x] `git diff main -- public/ vercel.json README.md` が空
- [x] 人間ゲート（独立精神科専門医による医学レビュー・専攻医〜若手専門医の形成的読者観察・外部 LLM ベンダー/課金/中継公開の確定・Safari/Firefox/実機/スクリーンリーダー確認）はすべて `NOT_RUN` として記録（偽装なし）

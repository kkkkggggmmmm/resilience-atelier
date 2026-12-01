# Task List: レジリエンス・アトリエ v2.0 — Phase 1（共通基盤＆オントロジー）

- **Plan**: [tasks/plan.md](./plan.md)
- **Specs**: [spec/capability-map.md](../spec/capability-map.md) / [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md) / [spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md)
- **Branch**: `v2/phase1`（`main` ブランチおよび `public/`・`vercel.json`・`README.md` は絶対に変更しない）
- **Phase 1 Out of Scope（ここでは作らない）**: Phase 2 の医療者 10 症例フルコンテンツ・動的 SVG 図解・LLM プロキシ API、Phase 4 の当事者スタジオ本機能・Supabase 実接続・動画/音楽生成。

---

## Phase 1A: Foundation & Ontology Contract

### Task 1: `v2/` ワークスペース骨格の初期化

**Description:**  
リポジトリ配下に独立した `v2/` ディレクトリを作成し、TypeScript（`strict: true`）・Vite・React・Vitest・ESLint・最小 PWA マニフェストの骨格を構築する。既存の公開職場見本（`public/`・`vercel.json`・`README.md`）には一切触れない。

**Acceptance criteria:**
- [x] `v2/package.json` に `typecheck`、`test`、`build`、`lint` スクリプトが定義され、`cd v2 && npm install` 後にすべてエラーなく実行できる
- [x] `v2/tsconfig.json` で `strict: true`、`noUncheckedIndexedAccess: true`、`noImplicitOverride: true` が有効である
- [x] `v2/vite.config.ts` がビルド出力先を `v2/dist` に固定し、PWA 用 `manifest.webmanifest` が配置されている
- [x] `git diff main -- public/ vercel.json README.md` の出力が完全に空である

**Verification:**
- [x] `npm --prefix v2 run typecheck && npm --prefix v2 run build` が終了コード 0 で通る
- [x] `git diff main -- public/ vercel.json README.md` が空であることを確認

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/workspace.test.ts`：設定ファイル作成前は 5 件中 4 件が失敗 → 作成後 5/5 PASS。
- `npm --prefix v2 run typecheck && npm --prefix v2 run build`：終了コード 0。`v2/dist/index.html`・`manifest.webmanifest`・`icons/`・`assets/` を生成（ソースマップなし）。
- `npm --prefix v2 run lint`（警告も 0 件必須）・`npm --prefix v2 run test`：終了コード 0。
- `git diff main -- public/ vercel.json README.md`：出力 0 バイト。
- 補足：型検査は 3 系統（`tsconfig.json`＝ブラウザ用 `src/`、`tsconfig.test.json`＝テスト、`tsconfig.node.json`＝スクリプトと設定）に分け、`src/` では Node.js 専用の型を使えないようにした。npm 10.9.9 は新規の依存解決中に内部エラー（`Cannot read properties of null (reading 'edgesOut')`）で止まるため、`package-lock.json` は npm 11.6.2 で生成した。npm 10 でもこの lockfile からの `npm ci`／`npm install` は正常に完了し、lockfile も書き換わらないことを確認済み。

**Dependencies:** None

**Files likely touched:**
- `v2/package.json`
- `v2/tsconfig.json`
- `v2/vite.config.ts`
- `v2/index.html`
- `v2/public/manifest.webmanifest`

**Estimated scope:** S（5 files）

---

### Task 2: 医療者版・共通オントロジーのドメイン型契約実装

**Description:**  
[spec/SPEC-clinician-formulation-os.md](../spec/SPEC-clinician-formulation-os.md) 第 6.3 節と [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md) 第 2〜4 節に基づき、医療者見立てモデルと共通オントロジーの厳格な TypeScript 型契約を実装する。監修済み `SharedModule` と本人専用 `PersonalResource` を判別可能な別型として定義する。

**Acceptance criteria:**
- [x] `v2/src/clinician/model/types.ts` に `EvidenceLevel`（`L1`〜`L4`）、`FormulationLayer`（`baseline_clinical`＋`L1`〜`L5`）、`LensCard`、`InterventionMapRow`、`SyntheticCaseSummary` 型が定義されている
- [x] `v2/src/shared/ontology.ts` に `PatientShelf`（5 領域）、`RiskTier`（`TIER_1`〜`TIER_3`）、`LegacyLifeTheme`（8 テーマ）、`SisterAppLink`、`SharedModule`、`PersonalResource`（`origin: "personal_resource"`・`clinicianSpec` を持たない）が定義されている
- [x] `TIER_3_CONSULT_SAFETY_ONLY` のモジュールは型レベルでも（可能なら判別共用体または厳格型で）`allowSelfPractice: false` を表現し、実行時バリデータと整合している

**Verification:**
- [x] `npm --prefix v2 run typecheck` がエラー 0 で通る
- [x] 最小の型アサーションテストで `PersonalResource` に `clinicianSpec` を渡せないことを確認

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/shared/types.test.ts`：型ファイル作成前は読み込みエラーで失敗し、型検査も `Cannot find module` と未使用の `@ts-expect-error` 4 件で終了コード 2 → 作成後、型検査は終了コード 0、テストは 2 ファイル 13/13 PASS。
- `SharedModule` は `riskTier` で見分ける判別共用体（`SelfSkillModule` | `ConsultSafetyModule`）。TIER_3 の `allowSelfPractice` は型 `false` に固定。`PersonalResource` は `clinicianSpec?: never`・`evidenceLevel?: never`・`score?: never` で混入を型で禁止。実行時の同等チェックは Task 3 のバリデータ（ルール 1・6）で行う。
- `@ts-expect-error`（テスト内の型エラー検証のみ）を一時的に外して確認したところ、4 か所はそれぞれ「`true` は `false` に代入不可」「`clinicianSpec` の型が不整合」「`evidenceLevel` の型が不整合」「`riskTier` は `PersonalResource` にない」という、意図どおりの理由で拒否されていた。
- 仕様への追加（要確認）：4 教材の逆引き互換のため、`SharedModule` に任意項目 `legacyMaterialIds?`（`facts`・`fit`・`cost`・`medication`）を加えた。`legacyCardIds` は仕様の `string[]` を 12 カード ID の型に絞った。姉妹アプリのレジストリ型（`SisterAppRegistry`）と、ディープリンクで許すクエリ（`from=atelier`・`topic`）の定数も同ファイルに置いた。

**Dependencies:** Task 1

**Files likely touched:**
- `v2/src/clinician/model/types.ts`
- `v2/src/shared/ontology.ts`
- `v2/tests/shared/types.test.ts`

**Estimated scope:** S（3 files）

---

### Task 3: オントロジー自動検証エンジン（6 大違反検知ルール）の TDD 実装

**Description:**  
[spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md) 第 6.3 節の 6 つの自動違反検知ルールをテスト駆動（失敗テスト先行 → 実装 → グリーン）で構築する。違反時はどのモジュール ID・どのルールに違反したかが人間と CI で即座に特定できる構造化エラー配列を返す。

**Acceptance criteria:**
- [x] ルール 1〜6 すべてを検証する関数群（`validateModules`, `validateSisterAppLink`, `validateInterventionMapRefs`, `validatePersonalResourceBoundary` 等）が `v2/src/shared/validators.ts` に実装されている：
  1. `TIER_3_CONSULT_SAFETY_ONLY` かつ `patientCopy.allowSelfPractice === true` → Error
  2. `TIER_2_CONDITIONAL_SKILL` かつ `whenNotToUse` または `alternatives` が空 → Error
  3. `clinicianSpec.evidenceLevel` が `L3`/`L4` かつ `patientCopy` に禁止断定表現辞書の一致語が含まれる → Error
  4. `sisterApps[].launchUrl` または `topicSlug` に許可リスト外のクエリ・個人パラメータ（`uid`, `token`, `note`, `card` 等）や不正プロトコルが含まれる → Error
  5. 医療者介入マップが未登録の `moduleId`／`appId` を参照、または重篤症例（`C-03`, `C-06`, `C-10`）の第一優先モジュールが `TIER_3` 以外 → Error
  6. `PersonalResource` に `clinicianSpec` 混入、または外部送信ペイロードビルダーへ渡された場合 → Error
- [x] 各ルールについて「違反データで確実に Error を返すテスト」と「正常データでエラー 0 件になるテスト」が `v2/tests/shared/ontology.test.ts` に揃っている

**Verification:**
- [x] `npm --prefix v2 run test -- tests/shared/ontology.test.ts` が全件 PASS
- [x] `npm --prefix v2 run typecheck` がエラー 0 で通る

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/shared/ontology.test.ts` は実装前に読み込みエラーで失敗 → 実装後 66/66 PASS。途中で、否定文「必ず治るとは限りません」を誤検出する不具合をテストが捕まえた（否定の目印に「とは限り」が抜けていた）ため修正。
- 構造化エラー：`{ rule, target, path, message }`（例：`R1_TIER3_SELF_PRACTICE` / `mod-med-consult` / `patientCopy.allowSelfPractice`）。ルール名の平易な説明は `ONTOLOGY_RULES`（`v2/src/shared/issues.ts`）。
- 実装の分担：`validators.ts`（ルール 1〜6 と `validateModules`）、`forbiddenPhrases.ts`（禁止表現の照合。NFKC 正規化・空白除去、直後の否定・留保・問いかけ「〜てよいかどうか」は許可例外、「〜かもしれない」は例外にしない）、`externalPayload.ts`（外部送信の唯一の入口。PersonalResource・許可外の項目・複数行の文を拒否）。
- 禁止表現辞書は読み込み時に自己検査する（正規表現として読めない／空文字に一致／「必ず検出する例文」を取りこぼす＝緩めすぎ／「検出してはいけない例文」を拾う＝広げすぎ、のいずれでも失敗）。辞書を黙って緩める変更を機械的に止めるため。
- 仕様の読み方として補ったもの（要確認）：ルール 1 は「TIER_3 から当事者向け・両方向けの姉妹アプリへつなぐこと」も練習への接続として禁止（医療者向け `mi-practice` は可）。ルール 3 は辞書の説明どおり L3/L4 に加えて TIER_3 の当事者コピーにも適用。ルール 4 の許可クエリは仕様第 5 節の例に合わせ `from=atelier` と `topic` の 2 つ。ルール 5 はモジュール側の姉妹アプリ参照（登録・テーマ・表示内容・未稼働時の URL 禁止）も検査。

**Dependencies:** Task 2

**Files likely touched:**
- `v2/src/shared/validators.ts`
- `v2/tests/shared/ontology.test.ts`

**Estimated scope:** M（2 files・ロジック密度高）

---

## Checkpoint 1: Core Types & Validators
- [x] `npm --prefix v2 run typecheck` PASS
- [x] `npm --prefix v2 run test` PASS（6 大違反検知ルールすべてが異常系・正常系ともに検証済み）
- [x] `git diff main -- public/ vercel.json README.md` が空
- [x] 実装内容に `@ts-ignore` やテストスキップがないことを確認

**Checkpoint 1 実測（2026-12-01）:** typecheck 終了コード 0／test 3 ファイル 79/79 PASS／lint 終了コード 0／保護ファイル差分 0 バイト／`v2/`（`node_modules`・`dist` を除く）に `@ts-ignore`・`@ts-nocheck`・`eslint-disable`・`.skip(`・`.only(` は 0 件。`@ts-expect-error` はテスト内の型エラー検証（`tests/shared/types.test.ts`）だけ。

---

## Phase 1B: Seed Data & Validation CLI

### Task 4: 初期シードデータの整備（既存資産互換 ＋ `TIER_3` 規範モジュール）

**Description:**  
現行 0.4.0 の 12 行動カード（`pause`, `one-question`, `describe`, `ask-wish`, `make-rest`, `short-visit`, `sound-seat`, `ask-line`, `company`, `compare`, `reschedule`, `support`）および 4 教材（`facts`, `fit`, `cost`, `medication`）、8 生活テーマの逆引き互換を保持しつつ、医療者版 V1 10 症例（特に `TIER_3` の精神病水準うつ・双極/統合失調症相談・器質性身体鑑別相談・安全境界支援）から参照できる初期 `SharedModule` 群、姉妹アプリレジストリ、禁止断定表現辞書を JSON で整備する。

**Acceptance criteria:**
- [x] `v2/data/shared/forbidden-phrases.json` に `L3`/`L4`・`TIER_3` 向け禁止断定表現（例：「必ず治る」「原因はセロトニン不足」「薬をやめてよい」「自己診断できる」等）が整理されている
- [x] `v2/data/shared/sister-apps.json` に `mi-practice`（医療者向け）と `sleep-atelier`（当事者／医療者参照）が `launchUrl: undefined`（未稼働時はリンク無効・参照ラベルのみ表示）および明確な `boundaryNotice` 付きで登録されている
- [x] `v2/data/shared/modules.json` が全 5 つの `PatientShelf`、全 8 つの `LegacyLifeTheme`、現行 12 カード ID 全件の逆引きを網羅し、`TIER_1`・`TIER_2`・`TIER_3`（精神病水準うつ相談、器質性疾患受診相談、安全境界・緊急支援、薬と暮らしの相談）をすべて含む
- [x] 全モジュールの `reviewStatus.medicalReview` が `"NOT_RUN"`、`readerCheck` が `"NOT_RUN"` として正直に記録されている（未実施を承認済みにしない）

**Verification:**
- [x] JSON パースエラーがなく、次タスクの `validate:ontology` で全件エラー 0 で通過する（Task 5 で CLI を作ったあとに実行：`npm --prefix v2 run validate:ontology` 終了コード 0・違反 0 件）

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/shared/parse.test.ts`（JSON の形のチェック）と `v2/tests/shared/seed-data.test.ts`（シードデータの互換・安全の約束）は、実装前に読み込みエラーで失敗 → 実装後 27/27・16/16 PASS。全体 124/124 PASS、typecheck・lint とも終了コード 0、保護対象の差分 0 バイト。
- `v2/src/shared/parse.ts`：3 つの JSON を型付きデータへ読み込む。必須項目・選択肢・ID の形・綴り間違いの項目名を SCHEMA の問題として返し、形が崩れたモジュールは結果から外す（例外は投げない）。
- `modules.json`：15 モジュール（TIER_1 ×9、TIER_2 ×2＝`mod-ask-wish`・`mod-short-visit`、TIER_3 ×4＝`mod-safety-support`・`mod-consult-severe-depression`・`mod-consult-physical-check`・`mod-med-consult`）。5 棚・8 テーマ・12 カード（各カードはちょうど 1 モジュールに対応）・4 教材をすべて網羅。症例 C-01〜C-10 の参照先として使えること（C-03・C-06・C-10 の第一優先が TIER_3）も参照テストで確認。
- `sister-apps.json`：`mi-practice`（医療者向け。テーマ `ambivalence-dialogue`・`medication-ambivalence`）と `sleep-atelier`（両方向け。テーマ `sleep-rhythm`）。どちらも未稼働のため `launchUrl` なし。境界案内は「別の独立アプリを開きます。入力内容や個人記録は引き継がれません。」。
- `forbidden-phrases.json`：16 項目・6 分類（効果の保証／病因の断定／服薬判断／自己診断／安全の保証／受診・相談の先送り）。分類「受診・相談の先送り（`care_avoidance`）」は今回追加。
- 作成中に辞書の自己検査と追加の探索が見つけた不具合と対処（いずれも検出を強める・精度を上げる方向で、辞書の緩和ではない）：①「〜から」（理由づけ）を問いかけと誤認して断定を見逃していた → 問いかけの判定から「から」を除外し、テストを追加。②「減らして」「増やして」の活用が抜けていた → パターンを修正。③「脳内物質のバランスが原因」を見逃していた → パターンを広げ、必ず検出する例文に追加。④「〜だと決めつけないでください」（否定）を断定と誤認しないよう、否定の目印に「と決めつけな」を追加し、テストを追加。
- 追加の確認：実データの写しに 9 種類の違反（TIER_3 のセルフ練習・当事者向けアプリへの接続、TIER_2 の空の注意書き・代案なし、L3 の効果断定、TIER_3 の服薬助言、URL への個人パラメータ、未登録テーマ、PersonalResource の混入）を注入し、すべて想定どおりのルールで検出された。当事者向けの全 131 文に禁止表現がないことを、ルール 3 の対象外（L2）も含めてテストで固定した。
- 要確認：①現行 0.4.0 の 12 カード・4 教材の本文はこのリポジトリにない（`main` の `public/` は現在の公開版で、履歴にも 0.4.0 の本文がない）ため、各カードの意味は ID と仕様第 2.1 節の対応表から推定し、当事者コピーは新しく書いた草案。教材とモジュールの組み合わせも同表に沿った推定。②証拠水準は根拠台帳との照合前の暫定値で、`sourceIds` は全件空（Task 5 の CLI で件数を表示する）。③TIER_3 の証拠水準 `L1` は「医療につなぐ」という臨床上の推奨の水準を指す。④当事者コピーの代案に 119・110 を書いたが、通常相談と緊急連絡を別見出しに分ける画面上の要件は Task 8・Phase 4 の範囲。⑤レジストリ自体の境界案内とテーマ識別子の形の検査（ルール 4 のレジストリ側）は Task 5 の CLI で行う。

**Dependencies:** Task 3

**Files likely touched:**
- `v2/data/shared/forbidden-phrases.json`
- `v2/data/shared/sister-apps.json`
- `v2/data/shared/modules.json`

**Estimated scope:** M（3 files）

---

### Task 5: `validate:ontology` CLI スクリプト実装とフィクスチャ検証

**Description:**  
`v2/data/shared/` の実データを読み込み、`v2/src/shared/validators.ts` で一括検証する CLI スクリプトを作成し、`v2/package.json` の `npm run validate:ontology`（および `validate:all` の土台）へ配線する。

**Acceptance criteria:**
- [x] `npm --prefix v2 run validate:ontology` が `v2/data/shared/modules.json`・`sister-apps.json`・`forbidden-phrases.json` を検証し、正常時は検証件数サマリーを表示して終了コード 0 で終了する
- [x] 既存 12 カード ID 全件と 8 生活テーマ全件がシードデータにカバーされていることも CLI 内で検査する
- [x] 意図的な違反フィクスチャを与えた場合、終了コード 1（non-zero）で失敗し、違反ルール名と対象 `moduleId` を標準エラー出力へ明示することを自動テストで確認済み

**Verification:**
- [x] `npm --prefix v2 run validate:ontology` が終了コード 0 で通る
- [x] `npm --prefix v2 run test -- tests/shared/validate-cli.test.ts` が PASS

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/shared/validate-cli.test.ts` は実装前に読み込みエラーで失敗 → 検査部分の実装後 15/23（CLI 本体がない 8 件は失敗のまま）→ CLI 実装後 23/23 PASS。全体 147/147 PASS。
- `npm --prefix v2 run validate:ontology`：終了コード 0。表示は「モジュール 15 件（TIER_1 9・TIER_2 2・TIER_3 4）／当事者の棚 5/5／生活テーマ 8/8／現行カード 12/12／現行教材 4/4／姉妹アプリ 2 件（固定テーマ 3 件）／禁止表現辞書 16 項目・6 分類」と、お知らせ（医学レビュー未実施 15/15・読者確認未実施 15/15・`sourceIds` が空 15/15）、「違反 0 件」。
- 違反フィクスチャ `v2/tests/fixtures/ontology/violations/`（完全な合成データ）では終了コード 1。標準エラー出力に 1 件 1 行で「ルール名・対象 ID・項目」を表示（例：`✗ R1_TIER3_SELF_PRACTICE  mod-r1-self-practice  patientCopy.allowSelfPractice`）。ルール 1〜6・形・網羅のすべてが想定した対象で出ることをテストで確認。壊れた JSON・ファイルの欠落・カードの逆引き切れ・辞書の自己検査失敗も、それぞれ終了コード 1 で止まる。知らないオプションは終了コード 2。
- 実装の分担：`v2/src/shared/ontologyCheck.ts`（検査のまとめ役 `checkOntology`・網羅の検査 `checkCoverage`）、`v2/src/shared/validators.ts` に追加した `validateSisterAppRegistry`（ルール 4 をレジストリの登録内容そのものにも適用：境界案内・テーマ識別子の形・基準 URL は https でクエリ・`#`・認証情報なし）、`v2/scripts/validate-ontology.ts`（ファイルの読み込みと表示だけ）。ルール 6 は形の検査より前に、読み込んだままのデータ全体を調べる（知らない項目に隠れた PersonalResource も見つけるため）。
- `package.json` に `validate:ontology`（`node scripts/validate-ontology.ts`。Node 22.18 以上の型除去機能で TypeScript をそのまま実行）と、仕様第 6.2 節の `test:ontology`（`vitest run tests/shared`）を追加。
- 要確認：ルール 5 の症例側（介入マップの参照先）は、症例データが Phase 2 で入るまで CLI の検査対象がない（関数とテストは Task 3・4 で用意済み）。CLI はその旨を毎回表示する。

**Dependencies:** Task 4

**Files likely touched:**
- `v2/scripts/validate-ontology.ts`
- `v2/package.json`
- `v2/tests/shared/validate-cli.test.ts`

**Estimated scope:** S（3 files）

---

## Checkpoint 2: Seed Data & Validation CLI
- [x] `npm --prefix v2 run validate:ontology` がシードデータ全件をエラー 0 で通過
- [x] 既存 12 カード ID・8 生活テーマ・`TIER_1`〜`TIER_3`・`mi-practice`/`sleep-atelier` の整合が確認済み
- [x] すべての `reviewStatus` が未実施（`NOT_RUN`）のまま誠実に保持されている

**Checkpoint 2 実測（2026-12-01）:** typecheck 終了コード 0／lint 終了コード 0／test 6 ファイル 147/147 PASS／validate:ontology 終了コード 0・違反 0 件（カード 12/12・生活テーマ 8/8・棚 5/5・教材 4/4・TIER_1 9／TIER_2 2／TIER_3 4・姉妹アプリ `mi-practice`・`sleep-atelier` 登録済み、医学レビュー・読者確認とも NOT_RUN 15/15）／build 終了コード 0／保護ファイル差分 0 バイト／`@ts-ignore`・`@ts-nocheck`・`eslint-disable`・`.skip(`・`.only(` は 0 件。

---

## Phase 1C: Adapters, Boundary Enforcement & Minimal PWA Shell

### Task 6: Capacitor 対応 `adapters/` 基盤と Web Crypto E2E 暗号化アダプタ実装

**Description:**  
[spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md) 第 2.1 節・第 3 節に従い、ブラウザ依存 API を隔離する 5 つのアダプタ（`storageAdapter`, `cryptoAdapter`, `mediaAdapter`, `externalLinkAdapter`, `notificationAdapter`）を実装する。特に `cryptoAdapter` は Web Crypto API（PBKDF2-SHA256 ＋ AES-GCM-256）によるクライアント側 E2E 暗号化のラウンドトリップと改ざん・誤鍵検知を実装し、`notificationAdapter` はデフォルト完全オフを強制する。

**Acceptance criteria:**
- [x] `v2/src/adapters/cryptoAdapter.ts` がランダム salt／IV 付きで任意 JSON を暗号化・復号でき、誤ったパスフレーズ／リカバリキーや暗号文改ざん時に確実に例外または `Err` を返す
- [x] `v2/src/adapters/storageAdapter.ts` がローカル保存・取得・個別削除・全削除を提供し、保存不可環境でもクラッシュせず `unavailable` 結果を返す
- [x] `v2/src/adapters/externalLinkAdapter.ts` が `tel:` 番号サニタイズと姉妹アプリ疎結合ディープリンク（`topicSlug` 以外の一切のクエリ付与禁止）を強制する
- [x] `v2/src/adapters/notificationAdapter.ts` は初期状態 `enabled: false`（デフォルトオフ）であり、明示オプトインなしに通知をスケジュールしない
- [x] `v2/src/adapters/mediaAdapter.ts` が `prefers-reduced-motion` の検知とデフォルト無音再生の制御契約を提供する

**Verification:**
- [x] `npm --prefix v2 run test -- tests/adapters/adapters.test.ts` が暗号化・誤鍵・改ざん・URL 汚染遮断・通知デフォルトオフ含め全件 PASS

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/adapters/adapters.test.ts` は実装前に読み込みエラーで失敗 → 実装後 61/61 PASS（全体 208/208）。lint の指摘 4 件（文字数の数え方など）は、規則を止めずにコードを直して解消。
- `cryptoAdapter`（Web Crypto だけを使用）：乱数の「データ鍵」（AES-GCM-256）を、合言葉から導いた鍵とリカバリキーから導いた鍵の 2 通りで暗号化して「鍵束」に保存（導出は PBKDF2-SHA256・60 万回・salt 16 バイト）。暗号文の形は `{ format: "atelier-e2e", version: 1, context, iv, ciphertext }`、鍵束は `{ format: "atelier-keyring", version: 1, passphrase, recovery }` で固定。用途ラベル（例 `patient/personal-resources`）を追加認証データに結びつけ、別用途へのすり替えも検知。誤った合言葉・リカバリキー、暗号文・IV・鍵束の改ざん、別人の鍵、壊れた形、https でないページ（Web Crypto なし）は、すべて例外ではなく Err で返る。
- リカバリキーは紙に控えやすい 40 文字（5 文字 × 8 組。読み間違えやすい I・L・O・U を使わない）で、秘密 176 ビット＋打ち間違い検出 24 ビット。小文字・空白・全角・O と 0 の取り違えは許し、打ち間違いは「キーが違う」と区別して知らせる。追加確認：乱数のリカバリキー 20 本がすべて往復で一致、約 50 万文字の大きなデータも往復、末尾を 1 文字削った暗号文も検知。
- `storageAdapter`：保存領域ごとに IndexedDB のデータベースを分け、保存・取得・一覧・1 件削除・全削除を提供。保存できない環境は "unavailable"、容量不足は "quota_exceeded"、保存できない値は "failed" を返し、例外を投げない（`fake-indexeddb` で検証）。
- `externalLinkAdapter`：電話番号は全角・ハイフン・かっこを許して数字（3〜15 桁）だけの `tel:` にし、`*`・`,`・`;`・文字は拒否。姉妹アプリへのリンクは、未稼働なら作らず（参照ラベルだけ）、登録済みテーマのときだけ `from=atelier&topic=…` を付け、出来上がりをルール 4 の検査にもう一度かける。別サイトは `noopener noreferrer`・`referrerPolicy: no-referrer` で開く。印刷の依頼も用意。
- `notificationAdapter`：初期状態は `{ enabled: false }`。本人が時刻と一文を選んで明示的にオンにし、許可が得られたときだけ 1 件予定する。1 回の操作でオフにして予定も取り消す。Phase 1 の Web 版は確実に予定を作るしくみがないため「非対応」で、オンにならない。
- `mediaAdapter`：「動きを減らす」設定を検知（分からない環境では減らす側）・変化を追跡。再生計画は常に自動再生なし・音は本人がオンにするまで無音・動画は字幕を最初から表示・動きを減らす設定ではアニメの代わりに静止図。
- 文字数は人が見て 1 文字と感じる単位（書記素）で数える `v2/src/shared/text.ts` を追加（合言葉の長さ・通知文の長さに使用）。
- 要確認：①リカバリキーの形（40 文字・176 ビット＋検出 24 ビット）と、合言葉の全角・半角を同一視する正規化（NFKC）は設計判断。②暗号文が結びつくのは用途ラベルまで。同じ用途の中で記録どうしを入れ替えられないようにするには、ラベルに記録 ID を含める（例 `patient/personal-resources/pr-123`。形は許可済み）運用を Phase 4 の同期で決める。③電話番号に日本の短縮ダイヤル（`#7119` など。`tel:%237119`）を許した（仕様の例は 119・110 のみ）。④Phase 1 の端末内保存は暗号化していない（仕様はクラウド同期の前に暗号化する設計）。⑤`Intl.Segmenter` が必要（Chrome 87・Safari 14.1・Firefox 125 以降）。⑥PBKDF2 60 万回はこの環境で約 0.1 秒、古いスマートフォンでは 1 秒前後かかりうる。

**Dependencies:** Task 2

**Files likely touched:**
- `v2/src/adapters/cryptoAdapter.ts`
- `v2/src/adapters/storageAdapter.ts`
- `v2/src/adapters/externalLinkAdapter.ts`
- `v2/src/adapters/notificationAdapter.ts`
- `v2/src/adapters/mediaAdapter.ts`

**Estimated scope:** M（5 files ＋ テストは `v2/tests/adapters/adapters.test.ts`）

---

### Task 7: 医療者版 ⇔ 当事者版のデータ完全非接続ルール強制（ESLint ＋ 構造テスト）

**Description:**  
医療者版（`v2/src/clinician/**`）から当事者版（`v2/src/patient/**`）および当事者用ローカルストレージ・暗号化同期・`PersonalResource` ストアへの依存を、ESLint ルールと自動構造テストの二重で機械的に禁止する。

**Acceptance criteria:**
- [x] `v2/eslint.config.js` に `v2/src/clinician/**` からの `**/patient/**`・`**/storageAdapter*`・`**/cryptoAdapter*` import をエラーにする `no-restricted-imports` 相当のルールが設定されている
- [x] `v2/tests/shared/boundary.test.ts` が `v2/src/clinician/` 配下の全 `.ts`/`.tsx` ファイルを走査し、禁止 import および `localStorage`/`indexedDB` への直接アクセスが 0 件であることを検査する（違反サンプルを検出できることも検証）

**Verification:**
- [x] `npm --prefix v2 run lint` がエラー 0 で通る
- [x] `npm --prefix v2 run test -- tests/shared/boundary.test.ts` が PASS

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/shared/boundary.test.ts` は、ESLint のルールを足す前に「ルールが違反を報告する」検査だけが失敗（構造テストはその時点で通過）→ ルール追加後 18/18 PASS。`npm --prefix v2 run lint` 終了コード 0。全体 226/226 PASS。
- ESLint（`v2/eslint.config.js`、`src/clinician/**` だけに適用）：`patient` を含むパス・`storageAdapter*`・`cryptoAdapter*` の読み込み（型だけの読み込み・`export … from` を含む）、`shared/ontology` からの `PersonalResource`・`PersonalResourceKind` の読み込み、`localStorage`・`sessionStorage`・`indexedDB` の直接利用（`window.`・`globalThis.`・`self.` 経由を含む）をエラーにする。同じ読み込みが医療者版の外では許されることもテストで確認。
- 構造テスト：`src/clinician/` の全ファイルを TypeScript の構文解析器で読み（コメントは対象外）、静的 import・`export … from`・`import()`・`require()`・型の中の `import("…")` を拾う。さらに読み込み先の共有コードもたどり、間接的に当事者版・端末内保存・暗号化同期・ブラウザの保存領域へ届く経路も、経路の名前つきで報告する。11 種類の違反サンプルと、共有コード経由の 2 例をすべて検出し、コメントや許可された読み込みは誤検出しないことも確認。
- 要確認：①`PersonalResource` 型の読み込み禁止は、受け入れ条件（ファイル単位の禁止）に加えた追加。②逆向き（当事者版 → 医療者版）の禁止は、`src/patient/` がまだないため未設定（Phase 4 で当事者版を作るときに追加する）。③ESLint の規則が見るのは直接の読み込みだけで、共有コード経由の間接的な経路は構造テストだけが見張る。

**Dependencies:** Task 1, Task 6

**Files likely touched:**
- `v2/eslint.config.js`
- `v2/tests/shared/boundary.test.ts`

**Estimated scope:** S（2 files）

---

### Task 8: 最小 PWA シェル起動確認（支援先 119/110 折り返し防止含む）と Phase 1 統合検証

**Description:**  
Phase 1 の土台がブラウザ上で実動することを証明する最小の垂直スライス UI シェルを `v2/src/` に構築する。含めるのは①現行 0.4.0 の「紙と森」の視覚基盤、②ヘッダーの当事者／医療者 1 タップ切替、③医療者画面上部の穏やかな領域標識（「医療者・支援者向けの検討教材です。当事者用の画面へ戻る」）、④全画面から 1 操作で開ける `支援先` 画面（`119`・`110` が狭幅 `320px`/`390px` でも絶対に 2 行折り返ししない `white-space: nowrap; flex: none` 適用済み）、⑤オントロジー読み込み確認用の最小プレースホルダのみ（Phase 2/4 の機能は作らない）。

**Acceptance criteria:**
- [x] `v2/` のアプリが `npm --prefix v2 run build` でエラーなくビルドでき、`v2/dist/index.html` が生成される
- [x] 当事者／医療者の 1 タップ切替、医療者モード時の領域標識と戻りボタン、全画面からの `支援先` 1 操作遷移がレンダリングテストまたはスモークテストで検証されている
- [x] 支援先画面の緊急番号スタイルに `white-space: nowrap; flex-shrink: 0` が適用され、狭幅でも `110`/`119` が分断されないことが CSS ルール・テストで確認されている
- [x] `v2/package.json` に `validate:all`（現時点は `validate:ontology` を呼び出す）が整備され、`typecheck` / `lint` / `validate:all` / `test` / `build` がすべて連続して PASS する

**Verification:**
- [x] `npm --prefix v2 run typecheck && npm --prefix v2 run lint && npm --prefix v2 run validate:all && npm --prefix v2 run test && npm --prefix v2 run build` が全件 PASS
- [x] `git diff main -- public/ vercel.json README.md` が完全に空であることを確認

**検証結果メモ（2026-12-01 実測）:**
- 先行テスト `v2/tests/shell.test.tsx`（画面の描画を jsdom で確認）は実装前に 11 件すべて失敗 → 実装後 12/12 PASS（「支援先がヘッダーの最初」の 1 件を追加）。CSS の規則は `v2/tests/shell-styles.test.ts`（7 件）で確認（Vitest の jsdom 環境では CSS ファイルの中身が空になるため分けた）。連続実行（typecheck → lint → validate:all → test → build）は終了コード 0、test は 10 ファイル 245/245 PASS、`v2/dist/index.html` 生成、保護ファイル差分 0 バイト。
- 作ったもの：`src/App.tsx`（ヘッダーの「支援先」と表示する版の 1 タップ切替、医療者向けホームの上部の領域標識「医療者・支援者向けの検討教材です。」と「当事者用の画面へ戻る」）、`src/shell/SupportScreen.tsx`（「いますぐ危ないとき」119・110 と「いつもの相談」を別見出し、印刷・戻る）、`src/shell/HomeScreens.tsx`（両ホームのプレースホルダ）、`src/shell/OntologyStatus.tsx`（3 つのデータファイルをブラウザでも同じ検査にかけ、件数と違反 0 件・医学レビュー未実施を表示）、`src/styles/base.css`（「紙と森」の色。現行の公開版と同じ値）、`src/shared/ontology.ts` の棚の名前（`PATIENT_SHELF_LABELS`、仕様第 2.1 節の仮称）、`package.json` の `validate:all`。2 つの版は表示を切り替えるだけで、保存も履歴も持たない。
- 119・110 は外部リンクアダプタの `telHref` で作る `tel:` リンクで、`white-space: nowrap; flex: none`。幅が足りないときは番号を縮めず、番号ごと説明の下の行へ送る。
- 実ブラウザ（Chromium）での追加確認：幅 320px・390px × 標準の文字サイズ 16px・32px（200%）と、幅 320px × 高さ 380px（拡大表示の代わり）の 5 通りで、当事者ホーム・医療者ホーム・支援先のすべてが横スクロール 0、119・110 は 1 行、画面を切り替えたあとにフォーカスした見出しが見える位置にあることを測定。途中で見つけた 3 点を修正：①文字 200% で製品名が折り返さず横スクロールが出た、②上に固定したヘッダーが画面の 4 分の 3 を占め、フォーカスした見出しを隠した（ヘッダーの固定は画面の高さに余裕があるときだけにし、画面の切り替えでは先頭から表示）、③切替ボタンが 1 文字ずつの縦並びになった（ボタン単位で折り返す）。あわせて「支援先」をヘッダーの最初（キーボードで最初に届く位置）へ移した。
- 要確認：①支援先に載せたのは 119・110 と「主治医・信頼できる人」だけ。公的な相談窓口（`#7119` など）は番号の正確さと医学レビューが必要なため未掲載。②Service Worker（オフライン表示）と CSP（読み込み元の制限）は未実装。③実ブラウザでの確認は Chromium だけで、Safari・Firefox は未確認。Playwright は開発依存に加えていない（大きな依存の追加は事前相談の対象のため、手元での確認にとどめた）。④表示する版の選択は保存しない（再読み込みで当事者向けに戻る）。

**Dependencies:** Task 5, Task 6, Task 7

**Files likely touched:**
- `v2/src/main.tsx`
- `v2/src/App.tsx`
- `v2/src/styles/base.css`
- `v2/tests/shell.test.tsx`
- `v2/package.json`

**Estimated scope:** M（5 files）

---

## Checkpoint 3: Phase 1 Complete（人間レビュー・Phase 2 着手ゲート）
- [x] `npm --prefix v2 run typecheck` PASS
- [x] `npm --prefix v2 run lint` PASS
- [x] `npm --prefix v2 run validate:all` PASS
- [x] `npm --prefix v2 run test` PASS（全ユニット・境界・暗号化・CLI・シェルテスト）
- [x] `npm --prefix v2 run build` PASS（`v2/dist/` 正常生成）
- [x] `git diff main -- public/ vercel.json README.md` が完全に空（公開職場見本無傷）
- [ ] 本チェックポイント完了時点で実装を止め、成果・テスト実測・残課題を人間へ報告して Phase 2 承認を待つ（2026-12-01：ここで実装を停止。報告を済ませ、Phase 2 の承認待ち。push・main へのマージはしていない）

**Checkpoint 3 実測（2026-12-01、コマンドを 1 つずつ実行）:** typecheck 終了コード 0／lint 終了コード 0／validate:all 終了コード 0・違反 0 件（モジュール 15 件＝TIER_1 9・TIER_2 2・TIER_3 4、棚 5/5、生活テーマ 8/8、現行カード 12/12、教材 4/4、医学レビュー・読者確認とも NOT_RUN 15/15）／test 10 ファイル 245/245 PASS（adapters 61・boundary 18・ontology 68・parse 27・seed-data 16・types 8・validate-cli 23・shell-styles 7・shell 12・workspace 5）／build 終了コード 0（`v2/dist/index.html` 生成）／保護ファイル差分 0 バイト／`@ts-ignore`・`@ts-nocheck`・`eslint-disable`・`.skip(`・`.only(` は 0 件（`@ts-expect-error` は型の検査テスト `tests/shared/types.test.ts` だけ）。

**Phase 1 レビューでの判断（2026-12-01、人間が選択）:**
- 姉妹アプリへのリンクに載せる情報は、仕様第 5 節の例どおり `from=atelier` と `topic` の 2 つ（Task 3 の解釈を確定）。
- 仕様に足した 4 点（`legacyMaterialIds`／ルール 1・3・5 の適用拡大／禁止表現の分類「受診・相談の先送り」／医療者コードからの `PersonalResource` 型の読み込み禁止）は、すべて残す。
- 端末内暗号化の形（鍵束、40 文字のリカバリキー、合言葉の NFKC 正規化と 8 文字以上、PBKDF2-SHA256 60 万回）を確定。Phase 4 の同期はこの形の上に作る。
- 当事者向けの文章は草案のまま進め、医学レビューと読者確認で直す（`reviewStatus` は NOT_RUN のまま）。
- 支援先に載せる公的な相談窓口は、候補と出典を調べて提案する。画面への掲載は確認のあと。
- `v2/phase1` を push し、ドラフト PR を作成。main への取り込みと Phase 2 の着手は、人間の確認を待つ。
- 支援先に公的な相談窓口を追加（人間が 6 つのまとまりをすべて選択）：救急車を呼ぶか迷うとき（#7119）／こころがつらいとき（24 時間：#いのちSOS・よりそいホットライン）／電話がつらいとき（チャット：あなたのいばしょ・厚生労働省のチャット相談一覧）／住んでいる地域の相談（こころの健康相談統一ダイヤル・いのちの電話）／暴力や被害にあっているとき（DV相談＋・#8891・#9110）／職場のハラスメント（総合労働相談コーナーの一覧）。番号と受付時間は各窓口の公式ページ（厚生労働省・消防庁・内閣府・DV相談＋・警察庁）で確認し、窓口ごとの出典と確認日を `v2/src/shell/supportLines.ts` に持たせて画面にも表示した。`v2/tests/support-lines.test.ts`（6 件）で、全番号が安全な `tel:` リンクになること、リンクと出典が安全な https のページであること、禁止表現がないことを検査。実ブラウザ（Chromium。幅 320・390px × 文字 16・32px）で横スクロール 0、長い番号はハイフンの後ろでだけ折り返し、119・110 は 1 行のまま。再検証：typecheck・lint・validate:all・build は終了コード 0、test は 11 ファイル 255/255 PASS、保護ファイル差分 0 バイト。医学レビューは未実施で、番号と受付時間は変わることがあるため定期的な確認が必要。

**デザインの磨き込み（2026-12-01。依頼：テンプレート配色を避け、カリグラフィ・余白・情報の見せ方を磨く）:**
- 色：「クリーム色の地＋明朝の見出し＋赤茶の差し色」という定型を避け、「藍の紙」に変更。胡粉の白（地）・藍墨（文字）・藍（操作）・苔（森の印）・深緋（緊急）・琥珀（急ぎの相談）。夜の配色（端末の設定に従う）も同じ名前の値（トークン）で用意。昼・夜とも、文字は 4.5:1 以上・部品の枠は 3:1 以上を `v2/tests/design-tokens.test.ts` で検査（デジタル庁デザインシステム・WCAG 2.2 に合わせた基準）。
- 文字：本文は端末のゴシック体で、外部の書体は読み込まない（利用者の情報を外部へ送らないため）。デジタル庁の基準どおり本文 16px・行間 1.75・字間 0.02em、14px 未満は使わない。見出しは約物を詰め（palt）、文節で折り返し（auto-phrase。対応ブラウザのみ）、1 語が入りきらないときだけ語の途中で折り返す。
- カリグラフィ：ロゴ「レジリエンス・アトリエ」だけに書道の書体「祐字 粛」（Yuji Syuku、SIL OFL 1.1）を使い、必要な 9 文字だけに絞って同梱（2.3KB。`v2/src/assets/fonts/` にライセンス文つき）。名前の途中では折り返さず、折り返すときは中黒の後ろで分ける。
- 余白と囲み：4px を単位にした余白の段階。囲みは「緊急」と「急ぎの相談」の欄だけにし、ほかは余白と細い罫で分ける。
- 情報の見せ方（NHS のケアカードに倣う）：支援先を緊急度の重い順（緊急 → 急ぎの相談 → 通常の相談）に並べ、色だけでなく「緊急」「急ぎの相談」のラベルでも示す。冒頭に「ほかの相談先」の目次を置き、窓口名は見出し（h3）にして見出しで移動できるようにした。ホームの棚には共通データから数えた件数（工夫 5 件など）を添え、「準備中」は見出しの言葉ではなくラベルで示し、開発用の確認は本文と混ざらない小さな注記にした。
- 実ブラウザ（Chromium）：昼・夜、幅 320・390・1280px、文字 100%・200% で横スクロール 0、119・110 は 1 行、長い番号はハイフンの後ろでだけ折り返す（文字 200% のときは電話の図記号を隠して番号を優先）。
- 再検証：typecheck・lint・validate:all・build は終了コード 0、test は 12 ファイル 311/311 PASS、保護ファイル差分 0 バイト。
- 参照：デジタル庁デザインシステム（タイポグラフィ・色のアクセシビリティ）、NHS Design System（care cards）、MDN（word-break・text-spacing-trim・line-break・text-wrap）。
- 判断（2026-12-01、人間が選択）：ロゴの書体は鉛筆の手書きの Klee One（SIL OFL 1.1）に変更し、祐字 粛は外した。小さな画面と夜の配色で細く見えないよう、やや太い 600 を使う（9 文字だけに絞って約 2.2KB、`v2/src/assets/fonts/` にライセンス文つき）。操作の色は藍、夜の配色は端末の設定に合わせる、で確定。

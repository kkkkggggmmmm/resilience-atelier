# Implementation Plan: Phase 4 — 当事者版 V1 α（`patient-skill-studio`）

- **Source specs**:
  - [spec/SPEC-patient-skill-studio.md](../spec/SPEC-patient-skill-studio.md)（Approved v1.0）
  - [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md)（Approved v1.0）
  - [spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md)（Approved v1.0）
- **Branch**: `v2/phase4`（PR #5 マージ後の `main` `b9bac39` から分岐）
- **Protected files（絶対不変）**: `public/`・`vercel.json`・`README.md`（`git diff main -- public/ vercel.json README.md` は常に空）
- **Color rule（`AGENTS.md`）**: 承認済み「藍の紙」のトークン（`v2/src/styles/base.css`）をそのまま使い、独自の配色全面変更やクリーム地／松葉色主体への変更は一切行わない。新規スタイルはすべて `v2/src/styles/patient.css` にトークン参照のみで記述する。
- **Ask-First / Out of Scope（Phase 4 では実行しない）**:
  - 本番 Supabase プロジェクト作成・クラウド課金・本番デプロイ（Ask first）
  - 外部 LLM・音楽生成・動画生成の本番 API 接続・API キー設定・課金（Ask first）
  - 実在する患者の記録や非公開評価資材の投入、医学レビュー／読者観察の完了扱い（すべて `NOT_RUN` で誠実に記録）

---

## Architecture Decisions

1. **3 空間＋常設安全アンカー（ゼロ入力 30 秒 Aha）**:
   - ログイン・初期診断・連続日数ストリークを置かず、初回起動からすぐ「空間 1：今すぐポケット」「空間 2：今日のスタジオ（3 ギア＋5 棚）」「空間 3：アトリエの棚（壊れない蓄積＋設定・同期）」を往復できる構成とする。
   - 常設ヘッダーの「支援先」（1 操作・119/110 折り返し防止）と当事者／医療者 1 タップ切替をそのまま維持する。
2. **`TIER_3_CONSULT_SAFETY_ONLY` の二重隔離（データ検証＋UI 構造）**:
   - `v2/data/patient/media/profiles.json` で `TIER_3` モジュールの `matchedSlots` を必ず空配列 `[]` とし、`validate:patient` で強制検査する。
   - 当事者 UI でも `TIER_3` モジュールは「治療理解・聞きたい一文の相談準備・緊急支援（119/110・支援先）」専用ビューに限定し、練習ステップ・条件ミックス・動画・音楽・AI リハーサルを一切描画しない。
3. **4 メディアスロットの適材適所マッチングと 100% 代替保証**:
   - `llm_rephrase`（明示確認 1 文＋危機語検知即停止＋手動編集＋監修済み固定候補フォールバック）、`mechanism_anim`（当事者向け平易インタラクティブ SVG＋`mediaAdapter` 連動静止ステップ図）、`curated_video`（重要台詞前の停止点・同期字幕・台本・3 コマ静止画代替・自動再生禁止）、`generated_music`（デフォルト無音・任意再生の呼吸ペーシング／移行サウンド＋無音テキスト版＋外へ注意を向ける案）をすべて `ModuleMediaProfile` で管理する。
4. **ローカルファースト＋ゼロ知識 E2E 暗号化任意同期**:
   - 端末内保存は Phase 1 の `storageAdapter.ts`（IndexedDB、保存不可時は明示案内）を使用。
   - 任意同期は Phase 1 の `cryptoAdapter.ts`（PBKDF2-SHA256 60 万回＋AES-GCM-256＋40 字リカバリキー）と差し替え可能な `v2/src/adapters/syncAdapter.ts` を組み合わせ、鍵束（`Keyring`）と認証付き暗号文（`EncryptedEnvelope`）だけを運ぶ。未接続時はローカル完結＋同期プロトコル動作検証用の安全なスタブ構成とし、本番クラウド接続は Ask first とする。
5. **医療者版 ⇔ 当事者版の双方向クリーン分離**:
   - 医療者版 `src/clinician/**` は引き続き `patient/`・`storageAdapter`・`cryptoAdapter`・`PersonalResource` へ一切到達しない（`boundary.test.ts` + ESLint）。
   - 当事者版 `src/patient/**` も `src/clinician/cases` や `clinicianSpec` の臨床専門記述を表に出さず、共通オントロジー（`v2/data/shared/modules.json` の `patientCopy`）と `v2/data/patient/` のみを消費する。

---

## Task Breakdown & Order

### Phase 4A: Patient Data, Safety Engine, Local/E2E Store & `validate:patient`
- **Task 23**: 当事者データモデル・3 トーン辞書（`tones.json`）・全 15 モジュールメディアプロファイル（`profiles.json`）・条件ミックス＆定型言い換え候補シード
- **Task 24**: 危機語検知・統制言い換えガード・条件ミックス・おかえり判定エンジン ＆ `validate:patient` CLI（TDD）
- **Task 25**: ローカルファースト保存ストア（`storageAdapter`）＆ゼロ知識 E2E 暗号化同期エンジン（`cryptoAdapter`＋`syncAdapter.ts`）（TDD）
- **Checkpoint 9**: `typecheck`・`lint`・`validate:all`（ontology + content + patient）・`vitest run tests/patient tests/shared tests/adapters` 全 PASS

### Phase 4B: Patient Skill Studio UI (3 Spaces + 4 Media Slots + E2E Sync) & Verification
- **Task 26**: 空間 1「今すぐポケット」（If-Then ポケット最大 3 枠推奨・`PersonalResource`・診察で見せる一行［事前確認→単一行表示→見せ終わる／削除分離］・おかえり 3 択）（TDD）
- **Task 27**: 空間 2「今日のスタジオ」（3 ギア［練習/整える/リカバリー］・5 棚＋8 テーマ索引・`TIER_3` 厳格隔離・4 メディアスロット適材適所 UI・条件ミックス遊び）（TDD）
- **Task 28**: 空間 3「アトリエの棚」（壊れない蓄積・オプトイン通知・端末データ書き出し/2 ステップ全削除・任意 E2E 暗号化同期 UI）＆ シェル統合（`HomeScreens.tsx`・`patient.css`）
- **Task 29**: 当事者版準備ドキュメント（`v2/docs/RELEASE_READINESS_PATIENT_V1.md`）＆既存テスト更新（`shell.test.tsx`・`boundary.test.ts`）
- **Task 30**: Playwright E2E（`v2/e2e/phase4-patient.spec.ts`：30 秒 Aha、ポケット保存・リロード保持、診察一行、`TIER_3` 隔離、危機語停止、無音/動きを減らす/320px 200% 横はみ出し 0、E2E 暗号化同期 UI）＆ 実ブラウザ目視確認
- **Checkpoint 10**: 全技術ゲート PASS・公開資産保護確認・人間ゲートすべて `NOT_RUN` 記録

---

## Risks and Mitigations
| Risk | Impact | Mitigation |
|---|---|---|
| `TIER_3` モジュールへの練習・AI・メディア混入 | High | 型レベル（`matchedSlots: readonly []`）＋`validate:patient` P1＋UI 専用分岐＋単体/E2E テストの 4 重防御 |
| 危機語入力時に外部 AI へ送信される | High | `detectCrisisSignals` を送信前ゲートに固定配置し、一致時はネットワーク呼び出しゼロで即停止＋支援先導線を表示 |
| 罪悪感・連続日数プレッシャーの混入 | High | データモデルにストリーク/未達成カウンタを持たせず、`validate:patient` P3 で禁止語を機械検出 |
| 320px / 文字 200% での横はみ出し | Medium | `clinician.css` で確立した `min-width: 0; max-width: 100%; overflow-wrap: anywhere` 規律を `patient.css` 全要素に徹底し E2E で自動検証 |
| `boundary.test.ts` の医療者→当事者境界違反 | High | `src/clinician/` からは一切 `patient/` や新規アダプタを参照せず、`CI=true npm run test` で毎回検査 |

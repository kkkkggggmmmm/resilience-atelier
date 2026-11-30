# Implementation Plan: レジリエンス・アトリエ v2.0 — Phase 1（共通基盤＆オントロジー）

- **Source specs（すべて Approved v1.0）**:
  - [spec/capability-map.md](../spec/capability-map.md)
  - [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md)
  - [spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md)
  - [spec/SPEC-clinician-formulation-os.md](../spec/SPEC-clinician-formulation-os.md)
  - [spec/SPEC-patient-skill-studio.md](../spec/SPEC-patient-skill-studio.md)
- **Target branch**: `v2/phase1`（既存 `main` ブランチの公開職場見本 5 ファイルは無傷保全）
- **Primary executor**: Claude Fable 5.2（Claude Code 等）
- **Task list target**: [tasks/todo.md](./todo.md)

---

## 1. Overview

本計画は、レジリエンス・アトリエ v2.0 の **Phase 1（共通基盤＆オントロジー）** を垂直スライスで構築するための実装設計書である。同一リポジトリ（`kkkkggggmmmm/resilience-atelier`）の `v2/phase1` ブランチ配下に独立ワークスペース `v2/` を立ち上げ、①Vite + TypeScript（strict）+ React + Vitest + PWA 基盤、②医療者版・当事者版・姉妹アプリ群を貫く単一原本契約（`shared-ontology`）と 6 大自動違反検知 CLI（`validate:ontology`）、③Capacitor 移行可能な `adapters/`（クライアント側 Web Crypto E2E 暗号化含む）、④医療者版 ⇔ 当事者版の物理的データ遮断ルール（ESLint ＋自動構造テスト）、⑤最小 PWA シェル（1 タップ切替＋医療者領域標識＋`支援先` 119/110 折り返し防止）を完成させ、Phase 2（医療者版 V1a 代表 5 症例）へ安全に着手できる土台を確立する。

---

## 2. Dependency Graph（実装順序）

```text
Task 1: v2/ ワークスペース骨格（Vite + TS strict + React + Vitest + PWA）
   │
   ├──► Task 2: 医療者・共通オントロジー型契約（clinician/model/types.ts, shared/ontology.ts）
   │       │
   │       ├──► Task 3: オントロジー自動検証エンジン（shared/validators.ts + TDD 単体テスト）
   │       │       │
   │       │       └──► [Checkpoint 1: Core Types & Validators]
   │       │               │
   │       │               ├──► Task 4: 初期シードデータ（modules.json, sister-apps.json, forbidden-phrases.json）
   │       │               │       │
   │       │               │       └──► Task 5: validate:ontology CLI 配線＆フィクスチャ検証テスト
   │       │               │               │
   │       │               │               └──► [Checkpoint 2: Seed Data & Validation CLI]
   │       │               │
   │       └──► Task 6: Capacitor 対応 adapters/ 基盤（storage, Web Crypto E2E, media, externalLink, notification）
   │
   ├──► Task 7: 医療者版⇔当事者版データ遮断ルール（ESLint import 境界＋構造テスト）
   │
   └──► Task 8: 最小 PWA シェル起動・支援先 119/110 折り返し防止・Phase 1 統合検証
           │
           └──► [Checkpoint 3: Phase 1 Complete（Phase 2 着手承認ゲート）]
```

- **並列実行可能**：Checkpoint 1 通過後、`Task 4→5` と `Task 6` と `Task 7` は独立して並列実装できる。
- **直列必須**：`Task 1 → Task 2 → Task 3`、および `Task 4 → Task 5`、最終統合の `Task 8`。

---

## 3. Architecture Decisions（重要設計判断）

1. **既存公開職場見本（`public/`・`vercel.json`・`README.md`）の完全非破壊共存**
   - v2.0 の依存関係（`package.json`）、ソース、データ、テスト、ビルド出力（`v2/dist/`）はすべて `v2/` ディレクトリ内に完結させる。
   - リポジトリルートの `public/`・`vercel.json`・`README.md` には一切変更を加えない（全チェックポイントで `git diff main -- public/ vercel.json README.md` が空であることを検証する）。
2. **単一原本ペア契約（`SharedModule`）と `PersonalResource` の型分離**
   - 監修済みモジュールは `clinicianSpec`（層・証拠水準 `L1`〜`L4`・反証・禁忌）と `patientCopy`（生活コピー・合わない時の条件・代案・`allowSelfPractice`）を 1 ファイル・1 ID で保持する。
   - 当事者作成の暮らし資源（`PersonalResource`）は `clinicianSpec` を持たない別型として隔離し、外部送信・医療者参照を型とバリデータの両面で禁止する。
3. **シードデータのコンパクトな管理（5 ファイル以内規律）**
   - Phase 1 のシードデータは `v2/data/shared/modules.json`、`v2/data/shared/sister-apps.json`、`v2/data/shared/forbidden-phrases.json` の 3 ファイルに集約し、既存 0.4.0 の 12 カード ID・4 教材・8 生活テーマ互換と、医療者 10 症例（特に `TIER_3`：精神病水準うつ・器質性・安全境界・薬相談）の参照先を網羅する。
4. **クライアント側ゼロ知識 E2E 暗号化の先行実装**
   - `v2/src/adapters/cryptoAdapter.ts` はブラウザ標準の Web Crypto API（PBKDF2-SHA256 鍵導出 ＋ AES-GCM-256 認証付き暗号化）のみを使い、外部暗号ライブラリ依存を避ける。クラウド同期（Supabase）の実接続は Phase 4 で行うが、暗号化ペイロード形式と復号・改ざん検知契約を Phase 1 で固定する。
5. **医療者版 ⇔ 当事者版の物理的データ遮断**
   - `v2/src/clinician/**` から `v2/src/patient/**` および当事者ローカル保存・`PersonalResource`・同期ストアへの import を ESLint ルールと Vitest の静的依存検査テストで二重に禁止する。

---

## 4. Standing Definition of Done（全タスク共通の完了基準）

各タスクは、個別の Acceptance Criteria に加えて以下の共通バーをすべて満たして初めて `[x]` にする。

- **Correctness**：受入条件をすべて満たし、型検査だけでなく実行時・テストで動作確認済み。新規ロジックには「修正前は失敗し、実装後に通る」TDD テストがある。エッジケース・異常系（`TIER_3` 違反、暗号鍵誤り、不正 URL 等）を検証済み。
- **Quality**：`@ts-ignore`、`@ts-expect-error`（テスト内での型エラー検証除く）、`eslint-disable`、テストの `.skip`、禁止語辞書の緩和による回避を一切行わない。デッドコード・デバッグログを残さない。
- **Boundary Integrity**：`git diff main -- public/ vercel.json README.md` が空。非公開評価票・採点票・実患者記録・秘密鍵を一切含めない。
- **Documentation & Tracking**：公開型インターフェースに簡潔な JSDoc を添え、完了ごとに [tasks/todo.md](./todo.md) のチェックボックスと検証結果メモを更新する。
- **Human Gate**：Phase 1 完了後（Checkpoint 3）に自動で Phase 2 へ突入せず、人間レビューと承認を待つ。

---

## 5. Task List Index（詳細は [tasks/todo.md](./todo.md)）

- **Phase 1A: Foundation & Ontology Contract**
  - Task 1: `v2/` ワークスペース骨格初期化（Vite + TS strict + React + Vitest + PWA）
  - Task 2: 医療者・共通オントロジーのドメイン型契約実装
  - Task 3: オントロジー自動検証エンジン（6 大違反検知ルール）の TDD 実装
  - **Checkpoint 1**: Core Types & Validators
- **Phase 1B: Seed Data & Validation CLI**
  - Task 4: 初期シードデータ整備（12 カード互換＋4 教材＋`TIER_3`＋姉妹アプリ＋禁止語辞書）
  - Task 5: `validate:ontology` CLI 実装とフィクスチャ自動テスト
  - **Checkpoint 2**: Seed Data & Validation CLI
- **Phase 1C: Adapters, Boundary Enforcement & Minimal PWA Shell**
  - Task 6: Capacitor 対応 `adapters/` 基盤と Web Crypto E2E 暗号化アダプタ実装
  - Task 7: 医療者版 ⇔ 当事者版のデータ完全非接続ルール強制（ESLint ＋ 構造テスト）
  - Task 8: 最小 PWA シェル（1 タップ切替・医療者標識・支援先 119/110 折り返し防止）と Phase 1 統合検証
  - **Checkpoint 3**: Phase 1 Complete（人間レビュー・Phase 2 着手承認ゲート）

---

## 6. Risks and Mitigations（Phase 1 固有リスク）

| リスク | 影響度 | 軽減策 |
|---|---|---|
| `v2/` 導入時にルート `public/` や `vercel.json` を誤編集する | High | ルート直下には `v2/`・`spec/`・`tasks/` 以外を置かず、各 Checkpoint で `git diff main -- public/ vercel.json README.md` を強制実行する。 |
| Node 環境（Vitest）とブラウザ環境で Web Crypto API 挙動が異なる | Medium | Node 22 標準の `globalThis.crypto.subtle` を使用し、Vitest の `jsdom` / `node` 双方で同一コードが通る純粋標準 API で実装する。 |
| `forbidden-phrases.json` の誤検知（否定文「治るとは言えない」まで弾く等） | Medium | 禁止表現チェッカーは医療者側テキストではなく `patientCopy` のみを対象とし、肯定断定パターン（例：正規表現または明示フレーズ）と許可例外テストを Task 3 で網羅する。 |
| Phase 1 の範囲を超えて Phase 2 の 10 症例 UI や LLM API を作り始めてしまう | Medium | [tasks/todo.md](./todo.md) に Phase 1 の Out of Scope を明記し、Checkpoint 3 で明示的に停止する。 |

---

## 7. Open Questions（Phase 1 実装中にブロッカーになった場合のみ人間へ確認）

- 現時点で Phase 1 のブロッカーとなる未解決事項はなし（技術スタック・ディレクトリ構成・オントロジー契約はすべて承認済み）。
- 実装中に「5 つの `PatientShelf` や 3 段階 `RiskTier` の定義変更」「新依存ライブラリの大幅追加」「`vercel.json` の変更」が必要になった場合は独断せず停止して人間へ確認する。

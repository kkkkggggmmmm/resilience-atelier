# Handoff Brief for Claude Fable 5.2 — Phase 1（共通基盤＆オントロジー）

この文書は、AI 実装担当（**Claude Fable 5.2**／Claude Code 等）が、レジリエンス・アトリエ v2.0 の **Phase 1** を迷いなく・安全境界を 1 ミリも破らずに完遂するための開始ブリーフです。

---

## 1. 作業ブランチと絶対保護ファイル

- **作業ブランチ**：`v2/phase1`（`main` へ直接コミット・マージしない）
- **絶対に変更してはいけない既存 5 ファイル（公開職場見本）**：
  - `README.md`
  - `vercel.json`
  - `public/index.html`
  - `public/style.css`
  - `public/office.webp`
- **すべての v2.0 実装ファイルは `v2/` ディレクトリ配下のみに作成する**。各 Checkpoint で `git diff main -- public/ vercel.json README.md` が空であることを必ず確認すること。

---

## 2. 着手前に読む順序

1. [spec/capability-map.md](../spec/capability-map.md)（全体構造と不変契約）
2. [spec/SPEC-shared-ontology.md](../spec/SPEC-shared-ontology.md)（Phase 1 の中核契約）
3. [spec/SPEC-architecture-and-roadmap.md](../spec/SPEC-architecture-and-roadmap.md)（技術スタック・E2E暗号化・境界・ロードマップ）
4. [spec/SPEC-clinician-formulation-os.md](../spec/SPEC-clinician-formulation-os.md) 第 2〜3・6.3 節（医療者側型契約・証拠水準 `L1`〜`L4`）
5. [tasks/plan.md](./plan.md)（依存グラフ・設計判断・Definition of Done）
6. [tasks/todo.md](./todo.md)（Task 1〜8 の受入条件・検証手順・Checkpoint 1〜3）

---

## 3. 実装規律（絶対に守ること）

1. **1 タスクずつ TDD で進める**：テストを先に書いて失敗を確認してから実装し、完了したタスクは `tasks/todo.md` のチェックボックスを `[x]` に更新する。
2. **品質バーを下げない**：`@ts-ignore`、`eslint-disable`、テストの `.skip`、禁止語辞書の緩和、`reviewStatus` の偽装（未実施の医学レビューを `APPROVED` にする等）を一切行わない。
3. **Phase 1 の範囲を超えない**：Phase 2（医療者 10 症例の本格 UI・動的 SVG 図解・LLM API 接続）や Phase 4（当事者スタジオ本機能・Supabase 実接続）へ先走りしない。**Checkpoint 3 完了時点で必ず停止し、結果と実測コマンド出力を人間へ報告する**。
4. **公開・push・課金アカウント操作を独断で行わない**：ローカルブランチ `v2/phase1` での実装・検証・コミットまでを行い、push やデプロイ設定変更は人間の承認を待つ。

---

## 4. Claude Fable 5.2 起動用プロンプト（そのままコピー可）

```text
あなたはレジリエンス・アトリエ v2.0 の Phase 1 実装担当です。
現在のブランチが `v2/phase1` であることを確認し、以下の順序でファイルを読んでから作業を開始してください。

1. tasks/HANDOFF_FABLE_5_2.md
2. spec/capability-map.md
3. spec/SPEC-shared-ontology.md
4. spec/SPEC-architecture-and-roadmap.md
5. spec/SPEC-clinician-formulation-os.md（第2〜3・6.3節）
6. tasks/plan.md
7. tasks/todo.md

厳守事項：
- 既存の `public/`、`vercel.json`、`README.md` は 1 バイトも変更しないこと（`git diff main -- public/ vercel.json README.md` を常に空に保つ）。
- 実装はすべて `v2/` 配下で行うこと。
- `tasks/todo.md` の Task 1 から Task 8 までを依存順に TDD で 1 タスクずつ進め、各タスクの Verification コマンドを実際に実行して通過を確認してから `[x]` に更新すること。
- `@ts-ignore`、`eslint-disable`、テストスキップ、禁止語ルールの緩和を行わないこと。
- Checkpoint 1・2・3 でそれぞれ全検証コマンドを実行して結果を記録すること。
- Checkpoint 3（Phase 1 Complete）が完了したら、Phase 2 へ進まずに停止し、変更ファイル一覧・全検証コマンドの実測結果・残論点を日本語で報告してください。push は行わないでください。
```

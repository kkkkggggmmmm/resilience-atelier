# 招待制β・実機 QA・正式リリース統合運用ランブック（V1 医療者版＋当事者版）

- **対象版**: レジリエンス・アトリエ v2.0（医療者版 V1 全 10 症例 ＋ 当事者版 V1 α 全 15 モジュール・3 空間）
- **根拠仕様**: [spec/SPEC-architecture-and-roadmap.md](../../spec/SPEC-architecture-and-roadmap.md) 第 4〜8 節
- **基本原則**: 技術検証 PASS・独立医学レビュー・形成的読者観察・実機／法務／公開承認（Ask first）は **4 層を別欄で管理し、合算・混同しない**。

---

## 1. 統合 4 層検証ゲート総覧（現在地）

| 層 | 医療者版 V1（10 症例・48 出典・5 図解） | 当事者版 V1 α（15 モジュール・3 空間・4 媒体・E2E 同期） |
|---|---|---|
| **第 1 層：自動技術・安全検証** | **PASS**（`typecheck`・`lint` 0 警告・`validate:all`・単体/境界/ゲート/中継テスト・`verify:dist`・Playwright E2E） | **PASS**（`validate:patient` P1〜P6：`TIER_3` 隔離・危機語停止・4 媒体代替・IndexedDB・Web Crypto E2E 同期・完全オフライン PWA E2E） |
| **第 2 層：独立医学レビュー** | **`NOT_RUN`**（[MEDICAL_REVIEW_CHECKLIST_V1.md](./MEDICAL_REVIEW_CHECKLIST_V1.md) 使用予定） | **`NOT_RUN`**（`TIER_1`〜`TIER_3`・P3 薬の相談・仕組み図 3 本・場面 4 件・サウンド 3 件） |
| **第 3 層：形成的読者観察** | **`NOT_RUN`**（専攻医〜若手専門医 5 名目安・基準軸維持確認） | **`NOT_RUN`**（状態別当事者・可変トーン A/B/C・30 秒 Aha・4 媒体撤回条件判定） |
| **第 4 層：実機・法務・運用・公開** | **`NOT_RUN`（Ask first）** | **`NOT_RUN`（Ask first）** |

---

## 2. 招待制β前・実機 QA チェックリスト（すべて `NOT_RUN`）

Headless Chromium（Playwright）で確認できない実機・支援技術固有の挙動を、招待制βの開始前に実端末で点検します。

### 2.1 iOS Safari（PWA ホーム画面追加含む）
- [ ] オフライン機内モードで再起動し、「今すぐポケット」の保存済み If-Then・`PersonalResource`・診察一行と「支援先」（119・110 の 1 行表示）が開けること
- [ ] `#7119`・`#8891`・`#9110` など `#` 短縮ダイヤルのタップ挙動と、つながらない場合の手入力案内が読めること
- [ ] Dynamic Type（文字サイズ最大付近・200% 相当）で横スクロールやボタン欠けがないこと
- [ ] VoiceOver ローターで見出し（`h1`〜`h3`）・ランドマーク・タブパネル（5 層レンズ）を迷わず移動できること
- [ ] ダークモード印刷（AirPrint プレビュー）で白地・黒字へ切り替わり、不要ボタンが非表示になること
- [ ] ブラウザのままのものと、ホーム画面に追加したものの両方で、記録を残して 8 日以上開かずに置いたあと、記録が残っているかを書き残すこと（Safari の 7 日の仕組み。残らなくても結果として記録し、棚の約束の文と合っているかを見る。実機 QA 記録表の `Q-09`）

### 2.2 Android Chrome ＆ Firefox（デスクトップ／モバイル）
- [ ] Android Chrome の PWA インストール・完全オフライン再読込・TalkBack 読み上げが機能すること
- [ ] Firefox のキーボードのみ操作（`Tab` / `Shift+Tab` / `ArrowLeft` / `ArrowRight` / `Home` / `End`）とフォーカスリング（黄・黒二重枠）が明確に見えること
- [ ] プライベートブラウズ等で IndexedDB が使えない場合に黙って捨てず、保存不可の案内が表示されること

### 2.3 ゼロ知識 E2E 暗号化同期・鍵復帰テスト（Neon Postgres 同期 API 接続後・Ask first）
- [ ] 合言葉設定時に 40 字のリカバリキーが 1 回だけ表示され、紙やパスワード管理アプリへ控えられること
- [ ] Neon Postgres 側（`patient_vaults`）に平文の If-Then・`PersonalResource`・診察一行・合言葉が一切残っていないこと
- [ ] 別端末から①合言葉、②紙から打ち直したリカバリキー（小文字・空白・ハイフン省略含む）の双方で復号できること
- [ ] 鍵紛失時にクラウド側ボールトを破棄し、手元データから新しい合言葉で再初期化できること

### 2.4 支援先の番号と受付時間
- [ ] 支援先の窓口 11 件と 119・110 の番号・受付時間・出典を、公式のページや運営団体の事務局で確かめ（**相談の電話そのものにはかけない**）、`v2/src/shell/supportLines.ts` の確認日（`source.checkedOn`）が新しいこと（3 か月ごと・公開の前。[review-kit/SUPPORT_HOURS_CHECK_SHEET_TEMPLATE.md](./review-kit/SUPPORT_HOURS_CHECK_SHEET_TEMPLATE.md)）

> 配布用テンプレート一式（空票）：[review-kit/README.md](./review-kit/README.md)（医療者版評価シート・当事者版医学レビュー＆観察ガイド・実機 QA 記録表・支援先の受付時間の確認表）

---

## 3. 姉妹アプリ（`MI practice`・`Sleep アトリエ`）実ディープリンク開放ゲート（`NOT_RUN`）

`v2/data/shared/sister-apps.json` の `launchUrl` は現在未設定（未稼働・参照ラベルのみ）です。開放するには以下をすべて満たしたうえで本人の承認（Ask first）を得ます。

- [ ] 対象アプリが独立 HTTPS ドメインで本番稼働し、医療・プライバシー確認を完了していること
- [ ] 基準 URL が `https://`・認証情報なし・クエリなし・フラグメントなしであること（`validate:ontology` ルール 4・5）
- [ ] 生成リンクに載るのが固定の `from=atelier&topic=<topicSlug>` のみであり、利用者 ID・トークン・保存文・`PersonalResource` が一切渡らないこと
- [ ] 遷移ボタン付近に `boundaryNotice`（「別の独立アプリを開きます。入力内容や個人記録は引き継がれません。」）が表示されること
- [ ] `TIER_3` モジュールから当事者向け実践アプリへ接続しないこと（`validate:ontology` ルール 1）

---

## 4. 正式リリース前の Ask-First 承認項目

以下はすべて本人の明示承認（Ask first）なしに実行しません（設計相談ドラフト：[PRODUCTION_INFRA_DESIGN_DRAFT.md](./PRODUCTION_INFRA_DESIGN_DRAFT.md)）。

- [ ] 本番ホスティング構成と URL 設計の決定（既存公開職場見本 `public/`・`vercel.json`・`README.md` の保全を厳守）
- [ ] 外部 LLM（学習オプトアウト契約済み）・音楽生成 API のベンダー選定、月次予算上限、レート制限・キャッシュ TTL の確定
- [ ] 任意アカウント同期基盤（Neon Serverless Postgres 東京リージョン・暗号化ボールト API・認証方式・月額上限）の確定
- [ ] 利用規約・プライバシーポリシー・SaMD 非該当性の医療法務確認の完了
- [ ] 医療者版先行公開 → 当事者版公開（および Capacitor ストア展開）の各公開判断

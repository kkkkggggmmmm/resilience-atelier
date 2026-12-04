# 当事者版 V1 α 検証・招待制β・正式リリース準備トラッカー（草案）

- **対象**: レジリエンス・アトリエ v2.0 当事者版「オーダーメイド・スキルアップ・スタジオ」（`patient-skill-studio` V1 α）
- **根拠仕様**:
  - [spec/SPEC-patient-skill-studio.md](../../spec/SPEC-patient-skill-studio.md)
  - [spec/SPEC-shared-ontology.md](../../spec/SPEC-shared-ontology.md)
  - [spec/SPEC-architecture-and-roadmap.md](../../spec/SPEC-architecture-and-roadmap.md)
- **注意**: 本書は **技術検証（自動テスト・`validate:patient`）と、人が行う医学レビュー・形成的読者観察・法務確認・公開判断を厳格に分離して記録する** ための準備文書です。技術 PASS は医学承認・読者理解・公開可否を意味しません。

---

## 1. 4 層検証ゲート現在地

| 層 | ゲート内容 | 状態 | 根拠・残課題 |
|---|---|---|---|
| **第 1 層：自動技術・安全検証** | 型検査・Lint 0 警告・`validate:all`（`validate:ontology` + `validate:content` + `validate:patient` ルール P1〜P6：`TIER_3` メディア/練習隔離・15 モジュール代替・禁止コピー/ストリーク排除・危機語自己検査・`PersonalResource` 境界）・単体/境界/IndexedDB/Web Crypto E2E 同期テスト・Playwright E2E（390px/320px/文字 200%/無音/動きを減らす/支援先 119・110） | **PASS（v2/phase4 時点）** | Headless Chromium（Playwright）と Vitest で自動検証。 |
| **第 2 層：独立医学レビュー** | 独立精神科専門医による `TIER_1`〜`TIER_3` 分類・薬の相談（`mod-med-consult` / P3）・安全文言・仕組み図解 3 本・監修場面 4 件・サウンドガイド 3 件の臨床的妥当性と過負荷リスク監査 | **`NOT_RUN`** | 動画・音声の収録／生成アセット本制作前後の双方で独立監査が必要。 |
| **第 3 層：状態別・形成的読者観察** | 軽度〜中等度の不調時・回復期・日常利用など異なる状態の当事者による観察：①可変トーン（`calm` / `smart` / `friendly`）の受容と負担、②初回 30 秒 Aha と 5 棚の見つけやすさ、③おかえり設計とリカバリーギアの安心感、④4 メディアスロット・条件ミックスが静止画＋短文より理解・負担を改善するか | **`NOT_RUN`** | 非公開評価資材はリポジトリ外で保管。下記「撤回・縮小条件」を観察で判定。 |
| **第 4 層：実機・法務・運用・公開** | iOS Safari / Android Chrome / Firefox / VoiceOver・TalkBack 実機確認、医療法務・薬機法（SaMD 非該当性）確認、利用規約・PP 最終確定、任意同期バックエンド（Neon Serverless Postgres 等）と外部 AI（LLM・音楽生成）のベンダー選定・課金上限・公開判断 | **`NOT_RUN`（Ask first）** | 既定ビルドはアカウントレス・ローカル完結・外部 AI/クラウド未接続のまま。配布テンプレート：[review-kit/README.md](./review-kit/README.md) |

---

## 2. 撤回・縮小条件（反証条件：仕様 §8）

状態別・形成的読者観察において以下のいずれかが観察された場合は、該当機能を無理に残さず縮小・撤回します。
- 動画・音楽・仕組みアニメ・LLM 言い換え・条件ミックス遊びのいずれかが、**「静止画＋短文と比べて理解や実生活への持ち帰りを改善せず、疲労・迷い・反芻・相談遅延を増やす」** と観察された場合 → 当該スロットをモジュールから外し、低負荷な静止・短文構成へ戻す。
- ヘッダーの 1 タップ切替（当事者／医療者）による誤進入・混線が観察された場合 → V2 で別 URL へ分離する。
- 可変トーン（`calm` / `smart` / `friendly`）のうち負担増や押し付け感を生むトーンが観察された場合 → 安全固定文体（`calm`）寄りへ統一し、トーン切替 UI の露出を見直す。

---

## 3. プライバシー・E2E 暗号化・SaMD 非該当性の設計境界（法務確認前メモ）

1. **ローカルファースト（アカウント不要）**：If-Then ポケット、`PersonalResource`、診察で見せる一行、回復記録、支援先閲覧はログイン不要で端末内 IndexedDB のみで完結する。
2. **ゼロ知識 E2E 暗号化（任意アカウント時）**：端末内で PBKDF2-SHA256（60 万回）＋AES-GCM-256 暗号化してから同期トランスポート（`syncAdapter.ts`）へ渡す構造とし、平文データ・合言葉・40 字リカバリキーは一切サーバーへ送らない。鍵紛失時はクラウド側ボールトを破棄して端末ローカルの元データから再初期化できる。
3. **医療者版・姉妹アプリとの完全データ分離**：
   - `v2/src/clinician/**` は当事者版・`storageAdapter`・`cryptoAdapter`・`PersonalResource` を参照不可（ESLint＋`boundary.test.ts`）。
   - 外部言い換え送信は `buildExternalPayload({ kind: "patient_rephrase", moduleId, confirmedSentence })` の 3 項目のみで、送信前の明示確認＋危機語検知即停止（外部非送信）を強制。
   - 姉妹アプリ（`Sleep アトリエ` 等）は固定の `from=atelier&topic=<topicSlug>` のみとし、未稼働時は参照ラベルのみ表示。
4. **SaMD 非該当性の設計境界**：診断・病名判定・服薬増減判断・再発予測・採点を一切行わず、`TIER_3` モジュールは相談準備・治療理解・緊急支援（119/110・支援先）のみに限定する（`validate:patient` P1 で機械保証）。

---

## 4. Ask-First 承認項目（Phase 5 / 公開前に必須）

- [ ] 本番クラウド同期基盤（Neon Serverless Postgres 東京リージョン・暗号化ボールト API・認証方式・月額上限）の確定（[PRODUCTION_INFRA_DESIGN_DRAFT.md](./PRODUCTION_INFRA_DESIGN_DRAFT.md)）
- [ ] 外部 LLM（学習オプトアウト契約済み）・音楽生成 API・監修動画ホスティングのベンダー選定と課金上限確定
- [ ] トーン既定値（`calm` / `smart` / `friendly`）と切替 UI 露出方針の確定（形成的観察後）
- [ ] 利用規約・プライバシーポリシー・SaMD 非該当確認の専門家最終確認
- [ ] 独立医学レビュー（P3 含む）・状態別形成的観察・実機／VoiceOver・TalkBack 確認の完了確認
- [ ] 招待制β／一般公開および Capacitor（iOS / Android）ストア申請の最終判断

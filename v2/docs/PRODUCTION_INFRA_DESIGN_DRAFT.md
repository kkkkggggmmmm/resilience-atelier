# 本番・招待制β インフラ設計相談ドラフト（Neon Serverless Postgres 採用案）

- **状態**: **設計相談ドラフト（Ask first — 未契約・未作成・未接続）**
- **前提決定（2026-12-04 本人指示）**: 任意アカウントのゼロ知識 E2E 暗号化同期バックエンド DB に **Neon（Neon Serverless Postgres）** を採用する方向で設計を詰める。
- **厳守境界**:
  - 既存の公開職場見本（リポジトリ直下の `public/`・`vercel.json`・`README.md`）は一切変更しない。
  - 当事者の私的データ（If-Then・`PersonalResource`・診察一行・振り返り）は **端末内 Web Crypto（PBKDF2 60 万回 ＋ AES-GCM-256）で暗号化済み** の `Keyring` と `EncryptedEnvelope` のみをサーバーへ送る。平文・合言葉・40 字リカバリキーは一切 Neon へ保存しない。
  - 医療者版の AI カンファレンス中継（`v2/gateway/`）は **Neon 接続情報（`DATABASE_URL`）を環境変数として持たない** ことで、アプリ境界（ESLint＋`boundary.test.ts`）に加えてインフラ層でも物理遮断する。

---

## 1. 全体構成案（Neon ＋ エッジ配信 ＋ 物理分離ゲートウェイ）

```mermaid
flowchart TB
  subgraph CLIENT["クライアント（v2/ PWA・将来 Capacitor）"]
    CLI["医療者版 UI（保存なし・合成10症例のみ）"]
    PAT["当事者版 UI（ローカルファースト IndexedDB ＋ Web Crypto E2E）"]
  end

  subgraph HOST["静的配信（既存 public/ とは別プロジェクト／別 URL）"]
    WEB["Cloudflare Pages または Vercel（Root: v2）<br/>招待制β中はアクセス制限付き"]
    R2["将来：Cloudflare R2（監修動画・生成音源・転送料ゼロ）<br/>※V1 β初期は静止画ストーリーボード＋テキスト代替で不要"]
  end

  subgraph EDGE_CLI["医療者 AI 中継（DB 接続権限なし）"]
    GW["v2/gateway/worker.ts（Cloudflare Workers 推奨）<br/>・caseId + topic のみ受信<br/>・validateConferenceOutput 検証ゲート<br/>・レート制限＋定型キャッシュ＋503/固定フォールバック"]
    LLM["外部 LLM API（学習オプトアウト契約・月額上限付き）<br/>※β初期は未接続のまま固定ディベート運用可"]
  end

  subgraph EDGE_PAT["当事者 E2E 同期 API（医療者版から完全分離）"]
    SYNC["sync-api（Cloudflare Workers または Vercel Functions）<br/>・@neondatabase/serverless（HTTP 経由）<br/>・認可検証＋楽観ロック（version）＋サイズ上限"]
    NEON["Neon Serverless Postgres（東京 ap-northeast-1 推奨）<br/>・patient_vaults（Keyring JSONB + Envelope JSONB のみ）<br/>・プレビュー環境ごとの DB ブランチ分離"]
  end

  CLI --> WEB
  PAT --> WEB
  CLI -.->|"任意（Ask first 接続後）"| GW
  GW -.-> LLM
  PAT -.->|"任意アカウント同期のみ（暗号文＋鍵束のみ）"| SYNC
  SYNC --> NEON
```

---

## 2. Neon Serverless Postgres 最小テーブル設計案（ゼロ知識 E2E 専用）

Neon は標準 Postgres であり、エッジ（Cloudflare Workers / Vercel）から `@neondatabase/serverless` でコネクション枯渇なく安全に接続できます。保存するのは暗号化済みの鍵束と暗号文だけです。

```sql
-- 任意アカウントのゼロ知識 E2E 暗号化ボールト（平文・合言葉・リカバリキーは一切保存しない）
CREATE TABLE patient_vaults (
  account_id         UUID PRIMARY KEY,
  nickname_hash      TEXT NOT NULL UNIQUE,   -- 正規化ニックネームの鍵付きハッシュ（HMAC-SHA256）
  auth_verifier_hash TEXT NOT NULL,          -- 復号鍵と暗号学的に分離した認証検証子のハッシュ
  keyring_json       JSONB NOT NULL,         -- atelier-keyring v1（PBKDF2 60万回 wrap 済み鍵束）
  envelope_json      JSONB NOT NULL,         -- atelier-e2e v1（AES-GCM-256 暗号文＋IV＋context）
  version            BIGINT NOT NULL DEFAULT 1, -- 複数端末同時更新の上書き防止（楽観ロック）
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (octet_length(keyring_json::text) <= 16384),
  CHECK (octet_length(envelope_json::text) <= 524288)
);
```

### セキュリティ上の重要設計ポイント
1. **認証鍵と復号鍵の分離**: クライアントが Neon へ直接アクセスすることは一切せず、薄い同期 API が `auth_verifier_hash`（または Passkey／メール認証セッション）で本人性を検証してから `GET / PUT / DELETE` を許可します。これにより「他人がニックネームを推測して他人のボールトを上書き・削除する攻撃」を防ぎつつ、運営者側も復号不可を維持できます。
2. **最小権限ロール ＆ 東京リージョン**: Neon の AWS Tokyo（`ap-northeast-1`）を選択し、同期 API には `patient_vaults` のみ操作可能な専用 DB ロールを付与します。医療者版ゲートウェイには DB 接続文字列自体を一切渡しません。
3. **Neon ブランチ活用**: `main`（本番）・`beta`（招待制β）・`dev`（開発検証）を Neon のブランチ機能で物理分離できます。

---

## 3. 設計相談の 4 つの決定事項（Ask first）

本番インフラ・アカウント作成・API 接続へ進む前に、以下の 4 点を本人と合意して確定します。

| # | 論点 | 案 A（推奨・最小保守） | 案 B（代替） |
|---|---|---|---|
| **1** | **フロント配信 ＆ 招待制βアクセス制御**（既存 `public/`・`vercel.json` は無変更） | **Cloudflare Pages**（`v2/` を別プロジェクト配信＋Cloudflare Access で招待メール限定公開）。`v2/gateway/`（Workers）と同一管理画面に集約できる | **Vercel 新規別プロジェクト**（`Root Directory = v2`、Vercel Deployment Protection で招待限定公開）。既存 Vercel アカウントに集約できる |
| **2** | **任意 E2E 同期（Neon）の認証方式** | **メール不要・ゼロ個人情報方式**（ニックネーム＋復号鍵と分離した端末導出認証鍵または Passkey）。仕様 §3.2 の「メール不要」に最も忠実 | **任意メール（マジックリンク／Passkey）＋ Neon Auth 等**。機種変更時のアカウント発見や「鍵紛失時のクラウド破棄」が利用者に分かりやすい（データ本体は引き続き端末 E2E 暗号化） |
| **3** | **外部 LLM 中継（`v2/gateway/`）の接続時期とベンダー** | **段階導入**：招待制β初期（医学レビュー・形成的観察）は **LLM 未接続（固定ディベート・変動費 0 円）** で開始し、内容承認後に学習オプトアウト契約済みの 1 ベンダー（月額上限付き）を接続 | **β初期から接続**：招待制βから少額月額上限（例：月数ドル〜）で 1 ベンダー（Anthropic / OpenAI / Gemini 有償枠のいずれか）を接続して動的カンファレンスも同時検証 |
| **4** | **招待制βの開始順序 ＆ Neon 同期投入時期** | **医療者版先行 β（DB 不要）→ 医学レビュー・観察 → 当事者版 α β（Neon E2E 同期あり）**。仕様 §1・§6 の安全優先ロードマップ通り | **医療者版＋当事者版 α を同一招待制β URL で同時テスト**（1 回の実機・レビュー稼働で双方を並走確認。一般公開時は引き続き医療者版先行） |

---

## 4. 決定後の実装ステップ（承認後に着手）

上記 4 点が確定した段階で、以下の順に進めます（課金・アカウント作成・公開切替はその都度 Ask first で確認）。
1. 同期 API 契約（`v2/sync-api/`）と `v2/src/adapters/syncAdapter.ts` の HTTP クライアント実装（TDD・モック Neon テスト含む）
2. Neon マイグレーション SQL（`v2/db/migrations/0001_patient_vaults.sql`）と楽観ロック・サイズ上限テスト
3. 招待制βデプロイ設定（`v2/` 内に完結させ、ルート `vercel.json`・`public/`・`README.md` は無変更維持）
4. 実機 QA（[DEVICE_QA_LOG_TEMPLATE.md](./review-kit/DEVICE_QA_LOG_TEMPLATE.md)）と独立医学レビュー（[CLINICIAN_REVIEW_SHEET_TEMPLATE.md](./review-kit/CLINICIAN_REVIEW_SHEET_TEMPLATE.md) / [PATIENT_REVIEW_AND_OBSERVATION_GUIDE.md](./review-kit/PATIENT_REVIEW_AND_OBSERVATION_GUIDE.md)）の実施

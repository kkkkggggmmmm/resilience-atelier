# 本番・招待制β 安全同期・インフラ設計仕様（S01 — Neon Serverless Postgres 採用方針）

- **状態**: **`ARCHITECTURE_APPROVED`（2026-12-05 ユーザー承認：推奨組合せ A / A改 / A / A改・Neon ＋ Passkey 優先 ＋ 別 Origin 同期候補を [SPEC-architecture-and-roadmap.md](../../spec/SPEC-architecture-and-roadmap.md) v1.1 へ整合済）／実クラウド作成・契約・接続・公開は引き続き `NOT_RUN` / `Ask first`（磨き込み継続中）**
- **照合基準 SHA**: `1f51cd1ce422b3d5aafaa3f0a3ac6dc875a5e142`（PR #8 統合 `main`）
- **採用方針（A / A改 / A / A改）**:
  1. 配信：Cloudflare Pages ＋ Access 候補（preview の全別名・直 URL を拒否、既存 `public/`・`vercel.json`・`README.md` 無傷保全）
  2. 任意同期認証：メール不要 Passkey（WebAuthn・UV 必須）優先（**メール不要 ≠ 個人情報ゼロ**。認証復旧コード／予備認証器と 40 字復号キーは完全分離）
  3. 外部 AI 中継：初期未接続（固定ディベート・固定候補のまま・変動費ゼロ）
  4. 段階展開：医療者版（合成 10 症例・DB 不要）→ 当事者ローカル版 → 任意同期（既定無効）
  > ※ 実ホスティング設定・RP ID・実契約・リージョン（東京候補）・費用・保持期間・UX 閾値は本段階では未設定・未接続（`NOT_RUN`）。

---

## 0. Approved Spec v1.1 との整合状況（2026-12-05 改訂済）

- **DB 基盤**: 2026-12-05 のユーザー承認に基づき、[SPEC-architecture-and-roadmap.md](../../spec/SPEC-architecture-and-roadmap.md) を v1.1 へ改訂し、**Neon Serverless Postgres（非所有者 `NOBYPASSRLS` ＋全 8 テーブル `FORCE RLS`）＋ 独立同期 API** を正式方針として整合した。
- **Origin 分離**: 同 v1.1 改訂にて、本番の任意同期有効化時に **当事者専用 Origin・医療者専用 Origin・既存公開見本・AI gateway を別 Origin／別配信権限に分離** し、同期 Cookie（`__Host-`）と当事者私的ストアを当事者 Origin のみに隔離する方針を正本化した。
  - 既存の同一 Origin ローカル版（アカウントレス・1 タップ切替・支援先オフライン）は一切破壊しない。
  - 別 Origin 同期候補はローカル試験用の別ビルド／別ポート／別ホスト名として隔離し、既定では同期機能を無効とする。
  - 異なる Origin へはブラウザ仕様上 IndexedDB を自動移行できないため、**利用者主導の暗号化エクスポート／インポート（既存の平文 JSON 書き出しとは明確に別形式）** ＋端末内復元確認で移行する。
- **関連教材アプリ（姉妹アプリ）への安全な再利用境界**: 再利用・共有するのは **オントロジー契約・コード・教材 ID のみ** とし、当事者私的データ・共通ユーザー ID・認証セッション・暗号鍵・同期ボールトは一切共有しない（実ディープリンク開放は別ゲート・Ask first）。

---

## 1. 全体構成候補（物理分離・ゼロ知識 E2E・Origin 分離）

```mermaid
flowchart TB
  subgraph CLIENT["クライアント（当事者専用 Origin / 医療者専用 Origin 分離候補）"]
    CLI["医療者版 UI（合成10症例のみ・私的ストアなし・同期なし）"]
    PAT["当事者版 UI（既定アカウントレス IndexedDB ＋ 任意 RemoteSync）"]
  end

  subgraph EDGE_CLI["医療者 AI 中継（DB 権限・Vault 権限・当事者 Cookie 一切なし）"]
    GW["v2/gateway/worker.ts（caseId + topic のみ・初期未接続 503）"]
    LLM["外部 LLM API（学習オプトアウト契約・Ask first）"]
  end

  subgraph EDGE_PAT["当事者専用 任意同期 API（/api/v1・SW network-only・Cache-Control: no-store）"]
    AUTH["認証境界（成熟 WebAuthn Passkey・UV 必須・__Host- HttpOnly/Strict Cookie・CSRF+Origin 検証）"]
    SYNC["Vault API（予約 vaultId・強 ETag CAS・Idempotency Receipt・1 トランザクション失効）"]
    NEON["Neon Serverless Postgres（dev/beta/prod 別プロジェクト・非所有者 NOBYPASSRLS ロール＋FORCE RLS）"]
    CTRL["独立制御面（recovery_epoch・tombstone・最新 generation 台帳・復元 DB と分離）"]
  end

  CLI -.->|"任意（Ask first 接続後）"| GW
  GW -.-> LLM
  PAT -.->|"任意同期のみ（KeyringV2 + EncryptedEnvelopeV2 のみ）"| AUTH
  AUTH --> SYNC
  SYNC --> NEON
  SYNC --> CTRL
```

---

## 2. 明確化した S01 安全仕様候補（W01 / W02 / U01 の契約正本）

### 2.1 認証 `subject` と復号 `SyncSession.dataKey` の完全分離
- `SyncTransport`（[syncAdapter.ts](../src/adapters/syncAdapter.ts)）はローカル専用（`"unconfigured" | "local_preview"`）へ狭め、クラウド同期は別契約 **`RemoteSyncTransport`**（[remoteSyncAdapter.ts](../src/adapters/remoteSyncAdapter.ts)）へ完全分離する。
- ログイン認証で得られる `AuthenticatedSession.subject`（サーバー確認済みのアプリ固有 ID）と、端末内復号で保持する `dataKey`（`CryptoKey`）は **完全に別物** とし、クライアントが送る `subject`・`accountId`・`nickname` を一切認可根拠にしない。
- Passkey は成熟した WebAuthn ライブラリで RP ID・Origin・challenge・UV（User Verification）・署名・カウンタ／失効／再利用拒否を検証する。**モックセッション注入を実認証器受入の代替にしない**。
- 認証復旧（予備 Passkey・高エントロピー 1 回限り認証復旧コード［ハッシュ保存・レート制限・使用後失効］）と、復号用 40 字リカバリキーは **完全に独立** させる。40 字復号キーはログイン資格にせず、認証回復なしに 40 字キーだけでクラウド取得・削除はできない。

### 2.2 `vaultId` 予約・`generation` 一意性・`Revision`（BIGINT 文字列）・v2 AAD
- 新規暗号化より前にサーバー発行 **`vaultId`**（UUID）を予約し、同一 `(app, env, subject)` に束縛する。予約には有効期限（例：15 分）・同一 subject の重複予約冪等返却・期限切れ後の再取得ルールを明文化する。
- 新規作成・リセット時の **`generation`** は乱数 UUID v4 等で一意にし、再利用不可とする。
- **`Revision`** は DB `BIGINT`（`> 0`）を **正の 10 進整数文字列（`^[1-9][0-9]*$`）** として扱い、JS `Number` へ絶対に変換しない（作成時 `"1"`、更新／リセット時 `BigInt(current) + 1n`、上限 `9223372036854775807` 到達時は fail-closed で拒否）。
- **v2 AAD（Web Crypto PBKDF2-SHA256 固定 600,000 回 ＋ AES-GCM-256 ＋ 96-bit 乱数 IV ＋ 128-bit タグ、独自暗号禁止）**：
  - 曖昧さのない長さプレフィックス付き正規符号化（`len:value` 連結）で、`envelope` AAD に `format / version / app / env / vaultId / generation / context / revision` を束縛し、`keyring` 各鍵スロット（`passphrase` / `recovery`）にも `format / version / app / env / vaultId / generation / slot / kdf / iterations / salt` を束縛する。
  - リモート新規合言葉は高エントロピー基準（15 文字以上＋一般的弱語句拒否、複数ランダム単語推奨）とし、未知版・異常反復回数は KDF 実行前に即時拒否する。
  - 既存の v1 ローカル互換（[cryptoAdapter.ts](../src/adapters/cryptoAdapter.ts)）は破壊せず、v1 → v2 移行は **端末内で復号 → 新 v2 再暗号化 → 復元ラウンドトリップ検証** を経て行い、移行完了前に元データを消さない。

### 2.3 強 ETag・1 トランザクション CAS・Idempotency Receipt・セッション失効競合
- **強 `ETag`** は不透明トークンとし、内部で `recoveryEpoch`・`vaultId`・`generation`・`revision` を結び付ける。外部の復旧 `recoveryEpoch` は ETag にのみ入れ、暗号文 AAD には入れない（バックアップ復旧時に正当な暗号文を復号不能にしないため）。
- 書込みは事前 `SELECT` 比較を禁じ、`WHERE app = $1 AND env = $2 AND account_id = $3 AND vault_id = $4 AND version = $5 AND generation = $6 AND deleted_at IS NULL` の **条件付き `UPDATE`（`version = version + 1 RETURNING ...`）**、鍵束／暗号文置換、`mutation_receipts` 登録、および `reset`/`delete` 時の旧セッション失効（現セッション含む）を **単一 DB トランザクション** で実行する。
- HTTP ドライバ（`@neondatabase/serverless` 等）では独立クエリ間でセッション状態（`set_config`）が継続すると仮定せず、`set_config(..., true)` と業務 SQL を必ず単一トランザクションまたは精査済み SQL 関数に閉じ込める。
- **応答喪失（`unknown_commit`）と冪等性**：`mutationId` は十分な乱数（128-bit 以上）とし、同一 `mutationId`・同一正規化 payload ハッシュは記録済み結果を返す。異なる payload ハッシュは **`409 Conflict`（`idempotency_mismatch`）** で拒否し、期限（案 7 日）超過後の無条件再送は禁止する。`reset`/`delete` 応答喪失時は無認証照会を許さず、再認証後に同一 `subject` で `GET /mutations/{id}` を照会し、最新 `GET /vault` と突合する（receipt は過去の成功記録であり現在状態の保証ではない）。

### 2.4 永続 Tombstone・削除後の復活防止・バックアップ復旧制御面
- 削除済み `vaultId` は `deleted_at` と `envelope_json = NULL` の **永続 tombstone** として保持し、二度と再利用・復活させない。
- `account_id` の単純 `UNIQUE` 制約だけでは「過去 tombstone 保持」と「新 `vaultId` での再作成」が矛盾するため、**部分一意制約（`UNIQUE (app, env, account_id) WHERE deleted_at IS NULL`）** で現役ボールトの一意性と歴史行を分離する。
- 削除・リセット後に古い端末からの再送（旧 ETag / 旧 `vaultId` / 旧 `generation`）はすべて拒否する。新アカウント／新 ID 作成時に旧ボールト権限を自動復活させない。
- 復旧 `recovery_epoch` と削除／最新 `generation` 台帳は復元対象 DB と別の制御面に保持し、復旧時は隔離環境での差分・消去台帳照合、全セッション失効、`recovery_epoch` 更新（旧 ETag 全拒否）を行う（実バックアップ／PITR／RPO・RTO 実測は別承認・`NOT_RUN`）。

### 2.5 競合解消・検査の階層化・残余リスク明示
- **競合（`412`）**: 両端末のローカル原本を保持し、初期βでは **手動比較・選択・再暗号化** とする。無条件 last-write-wins（LWW）は禁止。
- **暗号化検証の階層化**: ネットワーク・ログ・キャッシュ・DB・バックアップでの非平文検査と、復号後の厳格スキーマ検証（`parsePatientStateSnapshot`）を分離する。平文文字列スキャンだけで暗号方式の正当性を主張しない。
- **残余リスクの明示**:
  - 端末内ローカル原本（IndexedDB）の暗号化有無および共有端末での閲覧リスクは別途扱う。
  - CSP・SRI・署名ビルド・MFA・リリース権限分離・緊急停止手順を備えても、Web アプリが配信元から受け取る JS への信頼という残余リスクは公開説明に含める。
  - 暗号化は個人情報保護法上の匿名加工情報と同一視せず（暗号化 ≠ 匿名化）、法務・越境移転・ログ保管・削除期限・漏えい対応は独立ゲート（`NOT_RUN`）で確定する。

---

## 3. 採用済み／残る Ask-First 承認事項（すべて未接続・未公開）

- [x] 本番ホスティング候補（Cloudflare Pages＋Access 候補／preview 別名遮断）・Neon Serverless Postgres・Passkey 優先・Origin 分離方針（当事者 Origin / 医療者 Origin / 公開見本 / AI gateway）の設計方針承認および [SPEC-architecture-and-roadmap.md](../../spec/SPEC-architecture-and-roadmap.md) v1.1 改訂（2026-12-05）
- [ ] Neon 本番・β・開発の別プロジェクト作成、東京リージョン契約・越境・バックアップ／保持期限（RPO/RTO）・実 PITR 試験（`NOT_RUN`・Ask first）
- [ ] Passkey 実認証器（iOS / Android / デスクトップ・WebAuthn 署名検証）＋認証復旧コードの実機受入（`NOT_RUN`）
- [ ] 外部 LLM 中継（学習オプトアウト契約・月額上限）の接続時期とベンダー確定（`NOT_RUN`・Ask first）
- [ ] 医療法務・個人情報保護・SaMD 非該当性・独立医学レビュー・形成的読者観察・実機 QA・姉妹アプリ実リンク開放（`NOT_RUN`）

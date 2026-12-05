-- W02 / S01 候補マイグレーション: 当事者専用 ゼロ知識 E2E 暗号化同期スキーマ（PostgreSQL 16 / Neon 互換）
-- 重要:
-- - 平文の私的記録・合言葉・40 字リカバリキーは一切保存しない。
-- - 管理者（所有者）ロールと実行時ロール（atelier_auth_runtime / atelier_vault_runtime）を分離し、
--   実行時ロールは non-owner かつ NOBYPASSRLS、全テーブルに ENABLE + FORCE ROW LEVEL SECURITY を適用する。
-- - 現役ボールトの一意性は partial unique index (WHERE deleted_at IS NULL) で担保し、永続 tombstone と両立させる。

CREATE SCHEMA IF NOT EXISTS atelier_sync;

-- 1. アカウント（アプリ・環境固有 subject。クライアント指定ニックネームは認可に使わない）
CREATE TABLE IF NOT EXISTS atelier_sync.accounts (
  account_id  UUID PRIMARY KEY,
  app         TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env         TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject     TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (app, env, subject)
);

-- 2. Passkey（WebAuthn 資格情報。復号鍵とは完全独立）
CREATE TABLE IF NOT EXISTS atelier_sync.passkey_credentials (
  credential_id   TEXT PRIMARY KEY,
  account_id      UUID NOT NULL REFERENCES atelier_sync.accounts(account_id) ON DELETE CASCADE,
  app             TEXT NOT NULL,
  env             TEXT NOT NULL,
  public_key_cose BYTEA NOT NULL,
  sign_count      BIGINT NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
  backup_eligible BOOLEAN NOT NULL DEFAULT false,
  backup_state    BOOLEAN NOT NULL DEFAULT false,
  user_verified   BOOLEAN NOT NULL DEFAULT true CHECK (user_verified = true),
  revoked_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. 認証復旧コード（ハッシュ保存・1 回使用後失効。40 字復号リカバリキーとは完全独立）
CREATE TABLE IF NOT EXISTS atelier_sync.auth_recovery_verifiers (
  verifier_id   UUID PRIMARY KEY,
  account_id    UUID NOT NULL REFERENCES atelier_sync.accounts(account_id) ON DELETE CASCADE,
  app           TEXT NOT NULL,
  env           TEXT NOT NULL,
  code_hash     TEXT NOT NULL,
  used_at       TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. 認証セッション（高エントロピー不透明トークンのハッシュのみ保存）
CREATE TABLE IF NOT EXISTS atelier_sync.sessions (
  session_id       UUID PRIMARY KEY,
  account_id       UUID NOT NULL REFERENCES atelier_sync.accounts(account_id) ON DELETE CASCADE,
  app              TEXT NOT NULL,
  env              TEXT NOT NULL,
  subject          TEXT NOT NULL,
  token_hash       TEXT NOT NULL UNIQUE,
  csrf_token_hash  TEXT NOT NULL,
  step_up_auth_at  TIMESTAMPTZ NOT NULL,
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL,
  revoked_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. サーバー発行 vaultId 予約（新規暗号化より前に app/env/subject に束縛）
CREATE TABLE IF NOT EXISTS atelier_sync.vault_reservations (
  vault_id    UUID PRIMARY KEY,
  account_id  UUID NOT NULL REFERENCES atelier_sync.accounts(account_id) ON DELETE CASCADE,
  app         TEXT NOT NULL,
  env         TEXT NOT NULL,
  subject     TEXT NOT NULL,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. 暗号化ボールト（現役一意性 + 永続 tombstone の両立・厳格サイズ/整合制約）
CREATE TABLE IF NOT EXISTS atelier_sync.vaults (
  vault_id      UUID PRIMARY KEY,
  account_id    UUID NOT NULL REFERENCES atelier_sync.accounts(account_id) ON DELETE CASCADE,
  app           TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env           TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject       TEXT NOT NULL,
  keyring_json  JSONB NOT NULL,
  envelope_json JSONB,
  version       BIGINT NOT NULL CHECK (version > 0),
  generation    UUID NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT vaults_keyring_bytes_chk CHECK (octet_length(keyring_json::text) <= 16384),
  CONSTRAINT vaults_envelope_bytes_chk CHECK (envelope_json IS NULL OR octet_length(envelope_json::text) <= 524288),
  CONSTRAINT vaults_tombstone_integrity_chk CHECK (
    (deleted_at IS NULL AND envelope_json IS NOT NULL)
    OR (deleted_at IS NOT NULL AND envelope_json IS NULL)
  )
);

-- 現役ボールトのみ (app, env, account_id) 一意（過去の削除済み tombstone 行と矛盾しない）
CREATE UNIQUE INDEX IF NOT EXISTS vaults_active_per_account_uidx
  ON atelier_sync.vaults (app, env, account_id)
  WHERE deleted_at IS NULL;

-- 世代 ID の再利用を DB レベルで禁止
CREATE TABLE IF NOT EXISTS atelier_sync.vault_generations (
  vault_id    UUID NOT NULL REFERENCES atelier_sync.vaults(vault_id) ON DELETE RESTRICT,
  generation  UUID NOT NULL,
  app         TEXT NOT NULL,
  env         TEXT NOT NULL,
  subject     TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (vault_id, generation)
);

-- 7. Idempotency receipt（同一 subject + env + mutation_id 一意・正規化 payload digest 保持）
CREATE TABLE IF NOT EXISTS atelier_sync.mutation_receipts (
  app            TEXT NOT NULL,
  env            TEXT NOT NULL,
  subject        TEXT NOT NULL,
  mutation_id    TEXT NOT NULL CHECK (length(mutation_id) BETWEEN 22 AND 128),
  operation      TEXT NOT NULL CHECK (operation IN ('create', 'put', 'reset', 'delete')),
  payload_digest TEXT NOT NULL,
  http_status    INT NOT NULL CHECK (http_status IN (200, 201)),
  vault_id       UUID NOT NULL,
  revision       BIGINT NOT NULL CHECK (revision > 0),
  generation     UUID NOT NULL,
  etag           TEXT NOT NULL,
  recorded_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at     TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (app, env, subject, mutation_id)
);

-- ------------------------------------------------------------------ Row-Level Security (FORCE + USING + WITH CHECK)
ALTER TABLE atelier_sync.vault_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.vault_reservations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vault_reservations_tenant_isolation ON atelier_sync.vault_reservations;
CREATE POLICY vault_reservations_tenant_isolation ON atelier_sync.vault_reservations
  USING (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.vaults FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vaults_tenant_isolation ON atelier_sync.vaults;
CREATE POLICY vaults_tenant_isolation ON atelier_sync.vaults
  USING (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.vault_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.vault_generations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vault_generations_tenant_isolation ON atelier_sync.vault_generations;
CREATE POLICY vault_generations_tenant_isolation ON atelier_sync.vault_generations
  USING (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.mutation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.mutation_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mutation_receipts_tenant_isolation ON atelier_sync.mutation_receipts;
CREATE POLICY mutation_receipts_tenant_isolation ON atelier_sync.mutation_receipts
  USING (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sessions_tenant_isolation ON atelier_sync.sessions;
CREATE POLICY sessions_tenant_isolation ON atelier_sync.sessions
  USING (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

-- W02 / S01 候補マイグレーション: 当事者専用 ゼロ知識 E2E 暗号化同期スキーマ（PostgreSQL 16 / Neon 互換）
-- 重要:
-- - 平文の私的記録・合言葉・40 字リカバリキーは一切保存しない。
-- - 管理者（所有者）ロールと実行時ロール（atelier_auth_runtime / atelier_vault_runtime）を分離し、
--   実行時ロールは non-owner かつ NOBYPASSRLS、全 8 テーブルに ENABLE + FORCE ROW LEVEL SECURITY を適用する。
-- - すべての子テーブル外部キーは (account_id / vault_id, app, env, subject) の複合 FK でテナント拘束し、
--   RLS を迂回した単一列 FK による他テナント枠乗っ取りや存在オラクル（P0-1）を DB レベルで遮断する。
-- - 現役ボールトの一意性は partial unique index (WHERE deleted_at IS NULL) で担保し、永続 tombstone と両立させる。

CREATE SCHEMA IF NOT EXISTS atelier_sync;

-- 1. アカウント（アプリ・環境固有 subject。クライアント指定ニックネームは認可に使わない）
CREATE TABLE IF NOT EXISTS atelier_sync.accounts (
  account_id  UUID PRIMARY KEY,
  app         TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env         TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject     TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (app, env, subject),
  UNIQUE (account_id, app, env, subject)
);

-- 2. Passkey（WebAuthn 資格情報。復号鍵とは完全独立）
CREATE TABLE IF NOT EXISTS atelier_sync.passkey_credentials (
  credential_id   TEXT PRIMARY KEY,
  account_id      UUID NOT NULL,
  app             TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env             TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject         TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  public_key_cose BYTEA NOT NULL,
  sign_count      BIGINT NOT NULL DEFAULT 0 CHECK (sign_count >= 0),
  backup_eligible BOOLEAN NOT NULL DEFAULT false,
  backup_state    BOOLEAN NOT NULL DEFAULT false,
  user_verified   BOOLEAN NOT NULL DEFAULT true CHECK (user_verified = true),
  revoked_at      TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, app, env, subject)
    REFERENCES atelier_sync.accounts(account_id, app, env, subject)
    ON DELETE CASCADE
);

-- 3. 認証復旧コード（ハッシュ保存・1 回使用後失効。40 字復号リカバリキーとは完全独立）
CREATE TABLE IF NOT EXISTS atelier_sync.auth_recovery_verifiers (
  verifier_id   UUID PRIMARY KEY,
  account_id    UUID NOT NULL,
  app           TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env           TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject       TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  code_hash     TEXT NOT NULL,
  used_at       TIMESTAMPTZ,
  expires_at    TIMESTAMPTZ NOT NULL,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, app, env, subject)
    REFERENCES atelier_sync.accounts(account_id, app, env, subject)
    ON DELETE CASCADE
);

-- 4. 認証セッション（高エントロピー不透明トークンのハッシュのみ保存）
CREATE TABLE IF NOT EXISTS atelier_sync.sessions (
  session_id       UUID PRIMARY KEY,
  account_id       UUID NOT NULL,
  app              TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env              TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject          TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  token_hash       TEXT NOT NULL UNIQUE CHECK (length(token_hash) >= 32),
  csrf_token_hash  TEXT NOT NULL,
  step_up_auth_at  TIMESTAMPTZ NOT NULL,
  last_seen_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at       TIMESTAMPTZ NOT NULL,
  revoked_at       TIMESTAMPTZ,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, app, env, subject)
    REFERENCES atelier_sync.accounts(account_id, app, env, subject)
    ON DELETE CASCADE
);

-- 5. サーバー発行 vaultId 予約（新規暗号化より前に app/env/subject に束縛）
CREATE TABLE IF NOT EXISTS atelier_sync.vault_reservations (
  vault_id    UUID PRIMARY KEY,
  account_id  UUID NOT NULL,
  app         TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env         TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject     TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  expires_at  TIMESTAMPTZ NOT NULL,
  consumed_at TIMESTAMPTZ,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, app, env, subject)
    REFERENCES atelier_sync.accounts(account_id, app, env, subject)
    ON DELETE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS vault_reservations_active_per_account_uidx
  ON atelier_sync.vault_reservations (app, env, account_id, subject)
  WHERE consumed_at IS NULL;

-- 6. 暗号化ボールト（現役一意性 + 永続 tombstone の両立・厳格サイズ/整合制約）
-- JSONB::text 変換時の空白展開を考慮し、コンパクト JSON 上限（16 KiB / 512 KiB）に対して安全な余裕幅を持たせる。
CREATE TABLE IF NOT EXISTS atelier_sync.vaults (
  vault_id      UUID PRIMARY KEY,
  account_id    UUID NOT NULL,
  app           TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env           TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject       TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  keyring_json  JSONB NOT NULL,
  envelope_json JSONB,
  version       BIGINT NOT NULL CHECK (version > 0),
  generation    UUID NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  UNIQUE (vault_id, app, env, subject),
  FOREIGN KEY (account_id, app, env, subject)
    REFERENCES atelier_sync.accounts(account_id, app, env, subject)
    ON DELETE CASCADE,
  CONSTRAINT vaults_keyring_bytes_chk CHECK (octet_length(keyring_json::text) <= 18432),
  CONSTRAINT vaults_envelope_bytes_chk CHECK (envelope_json IS NULL OR octet_length(envelope_json::text) <= 540672),
  CONSTRAINT vaults_tombstone_integrity_chk CHECK (
    (deleted_at IS NULL AND envelope_json IS NOT NULL)
    OR (deleted_at IS NOT NULL AND envelope_json IS NULL)
  )
);

-- 現役ボールトのみ (app, env, account_id, subject) 一意（過去の削除済み tombstone 行と矛盾しない）
CREATE UNIQUE INDEX IF NOT EXISTS vaults_active_per_account_uidx
  ON atelier_sync.vaults (app, env, account_id, subject)
  WHERE deleted_at IS NULL;

-- 世代 ID の再利用を DB レベルで禁止（複合 FK で同一テナントのボールトのみ参照可）
CREATE TABLE IF NOT EXISTS atelier_sync.vault_generations (
  vault_id    UUID NOT NULL,
  generation  UUID NOT NULL,
  app         TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env         TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject     TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (vault_id, generation),
  FOREIGN KEY (vault_id, app, env, subject)
    REFERENCES atelier_sync.vaults(vault_id, app, env, subject)
    ON DELETE RESTRICT
);

-- 7. Idempotency receipt（同一 subject + env + mutation_id 一意・複合 FK で同一テナント vault に束縛）
CREATE TABLE IF NOT EXISTS atelier_sync.mutation_receipts (
  app            TEXT NOT NULL CHECK (app ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  env            TEXT NOT NULL CHECK (env ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  subject        TEXT NOT NULL CHECK (length(subject) BETWEEN 8 AND 128),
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
  PRIMARY KEY (app, env, subject, mutation_id),
  FOREIGN KEY (vault_id, app, env, subject)
    REFERENCES atelier_sync.vaults(vault_id, app, env, subject)
    ON DELETE RESTRICT
);

-- ------------------------------------------------------------------ Row-Level Security（全 8 テーブル ENABLE + FORCE）
-- PostgreSQL 16 の set_config(..., true) コミット後に空文字 '' が返る挙動に備え、
-- nullif(current_setting(..., true), '') IS NOT NULL を全ポリシーで明示する。

ALTER TABLE atelier_sync.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS accounts_tenant_isolation ON atelier_sync.accounts;
CREATE POLICY accounts_tenant_isolation ON atelier_sync.accounts
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.passkey_credentials ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.passkey_credentials FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS passkey_credentials_tenant_isolation ON atelier_sync.passkey_credentials;
CREATE POLICY passkey_credentials_tenant_isolation ON atelier_sync.passkey_credentials
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.auth_recovery_verifiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.auth_recovery_verifiers FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS auth_recovery_verifiers_tenant_isolation ON atelier_sync.auth_recovery_verifiers;
CREATE POLICY auth_recovery_verifiers_tenant_isolation ON atelier_sync.auth_recovery_verifiers
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.vault_reservations ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.vault_reservations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vault_reservations_tenant_isolation ON atelier_sync.vault_reservations;
CREATE POLICY vault_reservations_tenant_isolation ON atelier_sync.vault_reservations
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.vaults ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.vaults FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vaults_tenant_isolation ON atelier_sync.vaults;
CREATE POLICY vaults_tenant_isolation ON atelier_sync.vaults
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.vault_generations ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.vault_generations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS vault_generations_tenant_isolation ON atelier_sync.vault_generations;
CREATE POLICY vault_generations_tenant_isolation ON atelier_sync.vault_generations
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.mutation_receipts ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.mutation_receipts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS mutation_receipts_tenant_isolation ON atelier_sync.mutation_receipts;
CREATE POLICY mutation_receipts_tenant_isolation ON atelier_sync.mutation_receipts
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

ALTER TABLE atelier_sync.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE atelier_sync.sessions FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS sessions_tenant_isolation ON atelier_sync.sessions;
CREATE POLICY sessions_tenant_isolation ON atelier_sync.sessions
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  )
  WITH CHECK (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_subject', true), '') IS NOT NULL
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND subject = current_setting('app.current_subject', true)
  );

-- Cookie 到着時（subject 確定前）に 256-bit token_hash の完全一致行 1 件のみを参照できる SELECT 専用ポリシー。
-- BYPASSRLS なしで Neon / ローカル Postgres 16 の FORCE RLS と両立する。
DROP POLICY IF EXISTS sessions_token_hash_lookup ON atelier_sync.sessions;
CREATE POLICY sessions_token_hash_lookup ON atelier_sync.sessions
  FOR SELECT
  USING (
    nullif(current_setting('app.current_app', true), '') IS NOT NULL
    AND nullif(current_setting('app.current_env', true), '') IS NOT NULL
    AND length(coalesce(current_setting('app.lookup_token_hash', true), '')) >= 32
    AND app = current_setting('app.current_app', true)
    AND env = current_setting('app.current_env', true)
    AND token_hash = current_setting('app.lookup_token_hash', true)
    AND revoked_at IS NULL
    AND expires_at > now()
  );

-- 認証 Cookie の token_hash から有効セッション 1 件のみを返す狭スコープ SECURITY DEFINER 関数。
-- 実行前の app.current_app / app.current_env / app.lookup_token_hash を保存し、終了・例外時に必ず復元して GUC リークを防ぐ。
CREATE OR REPLACE FUNCTION atelier_sync.lookup_active_session_by_token_hash(
  p_app TEXT,
  p_env TEXT,
  p_token_hash TEXT
) RETURNS TABLE (
  session_id UUID,
  account_id UUID,
  subject TEXT,
  csrf_token_hash TEXT,
  step_up_auth_at TIMESTAMPTZ,
  last_seen_at TIMESTAMPTZ,
  expires_at TIMESTAMPTZ
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = pg_catalog, atelier_sync
AS $$
DECLARE
  v_prev_app TEXT := coalesce(current_setting('app.current_app', true), '');
  v_prev_env TEXT := coalesce(current_setting('app.current_env', true), '');
  v_prev_lookup TEXT := coalesce(current_setting('app.lookup_token_hash', true), '');
BEGIN
  IF p_app IS NULL OR p_env IS NULL OR p_token_hash IS NULL OR length(p_token_hash) < 32 THEN
    RETURN;
  END IF;
  BEGIN
    PERFORM set_config('app.current_app', p_app, true);
    PERFORM set_config('app.current_env', p_env, true);
    PERFORM set_config('app.lookup_token_hash', p_token_hash, true);
    RETURN QUERY
      SELECT s.session_id, s.account_id, s.subject, s.csrf_token_hash, s.step_up_auth_at, s.last_seen_at, s.expires_at
      FROM atelier_sync.sessions s
      WHERE s.app = p_app
        AND s.env = p_env
        AND s.token_hash = p_token_hash
        AND s.revoked_at IS NULL
        AND s.expires_at > now()
      LIMIT 1;
  EXCEPTION
    WHEN OTHERS THEN
      PERFORM set_config('app.current_app', v_prev_app, true);
      PERFORM set_config('app.current_env', v_prev_env, true);
      PERFORM set_config('app.lookup_token_hash', v_prev_lookup, true);
      RAISE;
  END;
  PERFORM set_config('app.current_app', v_prev_app, true);
  PERFORM set_config('app.current_env', v_prev_env, true);
  PERFORM set_config('app.lookup_token_hash', v_prev_lookup, true);
  RETURN;
END;
$$;

REVOKE ALL ON FUNCTION atelier_sync.lookup_active_session_by_token_hash(TEXT, TEXT, TEXT) FROM PUBLIC;

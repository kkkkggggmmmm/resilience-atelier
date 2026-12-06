-- W02 / S01 候補マイグレーション: バックアップ復旧制御面（復元対象 DB と別スキーマ／別管理面候補）
-- 目的:
-- - バックアップからの巻き戻し復旧時に、削除済み tombstone や過去世代のボールトが復活しないよう、
--   recovery_epoch と消去／最新世代台帳を復元対象と分離保持し、復旧後に fail-closed 検証する。

CREATE SCHEMA IF NOT EXISTS atelier_control;

CREATE TABLE IF NOT EXISTS atelier_control.recovery_epochs (
  app           TEXT NOT NULL,
  env           TEXT NOT NULL,
  current_epoch TEXT NOT NULL,
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (app, env)
);

CREATE TABLE IF NOT EXISTS atelier_control.tombstone_ledger (
  vault_id           UUID PRIMARY KEY,
  app                TEXT NOT NULL,
  env                TEXT NOT NULL,
  latest_generation  UUID NOT NULL,
  min_valid_version  BIGINT NOT NULL CHECK (min_valid_version > 0),
  permanently_deleted BOOLEAN NOT NULL DEFAULT false,
  recorded_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);

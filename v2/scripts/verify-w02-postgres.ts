/**
 * W02: ローカル実 PostgreSQL 16 による DB・RLS・並列競合・BIGINT・プーリング・復旧 fail-closed 検証ハーネス。
 * - 外部クラウド（Neon 等）やネットワーク DB は一切使わず、ローカル一時クラスタ（Unix ソケット専用・TCP 無効）のみを使用する。
 * - 管理者（所有者）ロールと非所有者 NOBYPASSRLS 実行時ロールを分離し、FORCE RLS・並列トランザクション・
 *   トランザクション失敗ロールバック・BIGINT（2^53 超）・プーリング文脈非残留・pg_dump 合成バックアップ復元照合を実測する。
 */
import { execFile, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const PG_BIN_CANDIDATES = ["/usr/lib/postgresql/16/bin", "/usr/lib/postgresql/15/bin", "/usr/bin"];

function findPgBin(tool: string): string | undefined {
  for (const dir of PG_BIN_CANDIDATES) {
    const candidate = path.join(dir, tool);
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return undefined;
}

interface PgCheckResult {
  readonly id: string;
  readonly name: string;
  readonly passed: boolean;
  readonly detail: string;
}

async function runPsql(
  psqlBin: string,
  socketDir: string,
  db: string,
  user: string,
  sql: string,
): Promise<{ ok: boolean; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await execFileAsync(psqlBin, [
      "-h",
      socketDir,
      "-U",
      user,
      "-d",
      db,
      "-v",
      "ON_ERROR_STOP=1",
      "-X",
      "-q",
      "-t",
      "-A",
      "-c",
      sql,
    ]);
    return { ok: true, stdout: stdout.trim(), stderr: stderr.trim() };
  } catch (error) {
    const errObj = error as { stdout?: string; stderr?: string; message?: string };
    return {
      ok: false,
      stdout: (errObj.stdout ?? "").trim(),
      stderr: (errObj.stderr ?? errObj.message ?? "").trim(),
    };
  }
}

async function runPsqlFile(psqlBin: string, socketDir: string, db: string, user: string, filePath: string): Promise<void> {
  await execFileAsync(psqlBin, ["-h", socketDir, "-U", user, "-d", db, "-v", "ON_ERROR_STOP=1", "-X", "-q", "-f", filePath]);
}

async function main(): Promise<void> {
  const initdb = findPgBin("initdb");
  const pgCtl = findPgBin("pg_ctl");
  const psql = findPgBin("psql");
  const pgDump = findPgBin("pg_dump");

  if (initdb === undefined || pgCtl === undefined || psql === undefined || pgDump === undefined) {
    console.error("BLOCKED: ローカル PostgreSQL バイナリ（initdb/pg_ctl/psql/pg_dump）が見つかりません。");
    process.exit(2);
  }

  const workDir = mkdtempSync(path.join(tmpdir(), "atelier-w02-pg-"));
  const dataDir = path.join(workDir, "data");
  const sockDir = path.join(workDir, "sock");
  const logFile = path.join(workDir, "pg.log");
  const dumpFile = path.join(workDir, "synthetic-backup.sql");
  execFileSync("mkdir", ["-p", sockDir]);

  const migrationsDir = fileURLToPath(new URL("../db/migrations", import.meta.url));
  const mig001 = path.join(migrationsDir, "0001_secure_remote_sync.sql");
  const mig002 = path.join(migrationsDir, "0002_recovery_control_plane.sql");

  const results: PgCheckResult[] = [];
  const record = (id: string, name: string, passed: boolean, detail: string): void => {
    results.push({ id, name, passed, detail });
    console.log(`${passed ? "PASS" : "FAIL"} [${id}] ${name} — ${detail}`);
  };

  let started = false;
  try {
    // 1. ローカル隔離 PostgreSQL 16 クラスタ初期化（listen_addresses='' で TCP ポート完全無効・Unix ソケット限定）
    execFileSync(initdb, ["-D", dataDir, "-U", "pgadmin", "--auth=trust", "--encoding=UTF8", "--no-locale"], { stdio: "ignore" });
    execFileSync(
      pgCtl,
      ["-D", dataDir, "-l", logFile, "-o", `-k ${sockDir} -c listen_addresses=''`, "start"],
      { stdio: "ignore" },
    );
    started = true;

    const dbName = "atelier_w02";
    const restoreDb = "atelier_w02_restored";

    // 2. ロール分離（所有者 migrator vs 非所有者 NOBYPASSRLS の vault_runtime / auth_runtime）
    const rolesRes = await runPsql(
      psql,
      sockDir,
      "postgres",
      "pgadmin",
      `
      CREATE ROLE atelier_migrator LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      CREATE ROLE atelier_vault_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      CREATE ROLE atelier_auth_runtime LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
      `,
    );
    if (!rolesRes.ok) throw new Error(`create roles failed: ${rolesRes.stderr}`);
    const db1Res = await runPsql(psql, sockDir, "postgres", "pgadmin", `CREATE DATABASE ${dbName} OWNER atelier_migrator;`);
    if (!db1Res.ok) throw new Error(`create db1 failed: ${db1Res.stderr}`);
    const db2Res = await runPsql(psql, sockDir, "postgres", "pgadmin", `CREATE DATABASE ${restoreDb} OWNER atelier_migrator;`);
    if (!db2Res.ok) throw new Error(`create db2 failed: ${db2Res.stderr}`);

    // 3. マイグレーション適用（所有者ロール）
    await runPsqlFile(psql, sockDir, dbName, "atelier_migrator", mig001);
    await runPsqlFile(psql, sockDir, dbName, "atelier_migrator", mig002);

    // 最小権限付与
    await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_migrator",
      `
      GRANT USAGE ON SCHEMA atelier_sync TO atelier_vault_runtime, atelier_auth_runtime;
      GRANT SELECT, INSERT, UPDATE ON atelier_sync.vault_reservations, atelier_sync.vaults, atelier_sync.vault_generations, atelier_sync.mutation_receipts TO atelier_vault_runtime;
      GRANT SELECT, UPDATE (revoked_at) ON atelier_sync.sessions TO atelier_vault_runtime;
      GRANT SELECT, INSERT, UPDATE ON atelier_sync.accounts, atelier_sync.passkey_credentials, atelier_sync.auth_recovery_verifiers, atelier_sync.sessions TO atelier_auth_runtime;
      `,
    );

    // Check 1: Non-owner NOBYPASSRLS role verification & cross-role table isolation
    const roleCheck = await runPsql(
      psql,
      sockDir,
      dbName,
      "pgadmin",
      `SELECT rolname || ':' || rolsuper::text || ':' || rolbypassrls::text FROM pg_roles WHERE rolname IN ('atelier_vault_runtime', 'atelier_auth_runtime') ORDER BY rolname;`,
    );
    const authDeniedVault = await runPsql(psql, sockDir, dbName, "atelier_auth_runtime", `SELECT count(*) FROM atelier_sync.vaults;`);
    const vaultDeniedPasskey = await runPsql(psql, sockDir, dbName, "atelier_vault_runtime", `SELECT count(*) FROM atelier_sync.passkey_credentials;`);
    record(
      "W02-1",
      "非所有者 NOBYPASSRLS 実行ロールと認証／ボールト権限分離",
      roleCheck.ok &&
        roleCheck.stdout.includes("atelier_auth_runtime:false:false") &&
        roleCheck.stdout.includes("atelier_vault_runtime:false:false") &&
        !authDeniedVault.ok &&
        authDeniedVault.stderr.includes("permission denied") &&
        !vaultDeniedPasskey.ok &&
        vaultDeniedPasskey.stderr.includes("permission denied"),
      "auth_runtime→vaults 拒否、vault_runtime→passkey_credentials 拒否",
    );

    // Seed synthetic accounts & sessions via auth_runtime
    const app = "resilience-atelier";
    const env = "local-w02";
    const accAlice = randomUUID();
    const accBob = randomUUID();
    const sessAlice1 = randomUUID();
    const sessAlice2 = randomUUID();
    const vaultAlice1 = randomUUID();
    const vaultAlice2 = randomUUID();
    const gen1 = randomUUID();
    const gen2 = randomUUID();
    const keyringJson = JSON.stringify({ format: "atelier-keyring", version: 2, app, env, vaultId: vaultAlice1, generation: gen1 });
    const envJson1 = JSON.stringify({ format: "atelier-e2e", version: 2, app, env, vaultId: vaultAlice1, generation: gen1, revision: "1", ciphertext: "SYNTHETIC_CIPHER_1" });
    const envJson2 = JSON.stringify({ format: "atelier-e2e", version: 2, app, env, vaultId: vaultAlice1, generation: gen1, revision: "2", ciphertext: "SYNTHETIC_CIPHER_2" });
    const envJsonReset = JSON.stringify({ format: "atelier-e2e", version: 2, app, env, vaultId: vaultAlice1, generation: gen2, revision: "3", ciphertext: "SYNTHETIC_CIPHER_RESET" });

    const seedRes = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_auth_runtime",
      `
      BEGIN;
      INSERT INTO atelier_sync.accounts (account_id, app, env, subject) VALUES
        ('${accAlice}', '${app}', '${env}', 'sub-alice'),
        ('${accBob}', '${app}', '${env}', 'sub-bob-01');
      SELECT set_config('app.current_app', '${app}', true);
      SELECT set_config('app.current_env', '${env}', true);
      SELECT set_config('app.current_subject', 'sub-alice', true);
      INSERT INTO atelier_sync.sessions (session_id, account_id, app, env, subject, token_hash, csrf_token_hash, step_up_auth_at, expires_at) VALUES
        ('${sessAlice1}', '${accAlice}', '${app}', '${env}', 'sub-alice', 'hash-a1', 'csrf-a1', now(), now() + interval '1 day'),
        ('${sessAlice2}', '${accAlice}', '${app}', '${env}', 'sub-alice', 'hash-a2', 'csrf-a2', now(), now() + interval '1 day');
      COMMIT;
      `,
    );
    if (!seedRes.ok) throw new Error(`seed failed: ${seedRes.stderr}`);

    // Check 2: Concurrent createVault race (partial unique index allows exactly 1 winner)
    const createSql = (vId: string): string => `
      BEGIN;
      SELECT set_config('app.current_app', '${app}', true);
      SELECT set_config('app.current_env', '${env}', true);
      SELECT set_config('app.current_subject', 'sub-alice', true);
      SELECT pg_sleep(0.05);
      INSERT INTO atelier_sync.vaults (vault_id, account_id, app, env, subject, keyring_json, envelope_json, version, generation)
      VALUES ('${vId}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${gen1}');
      INSERT INTO atelier_sync.vault_generations (vault_id, generation, app, env, subject)
      VALUES ('${vId}', '${gen1}', '${app}', '${env}', 'sub-alice');
      COMMIT;
    `;
    const [createA, createB] = await Promise.all([
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", createSql(vaultAlice1)),
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", createSql(randomUUID())),
    ]);
    const winnerVaultId = createA.ok ? vaultAlice1 : undefined;
    // Normalize active vault id for subsequent steps
    const activeVaultQuery = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-alice',true); SELECT vault_id FROM atelier_sync.vaults WHERE deleted_at IS NULL; COMMIT;`,
    );
    const activeVaultId = activeVaultQuery.stdout.split("\n").at(-1) ?? winnerVaultId ?? vaultAlice1;
    record(
      "W02-2",
      "並列 createVault 競合（部分一意制約で勝者 1 件・敗者 unique_violation）",
      Number(createA.ok) + Number(createB.ok) === 1 &&
        ((!createA.ok && createA.stderr.includes("unique constraint")) || (!createB.ok && createB.stderr.includes("unique constraint"))),
      `createA=${String(createA.ok)}, createB=${String(createB.ok)}`,
    );

    // Check 3: FORCE RLS cross-subject & cross-env BOLA block (SELECT + INSERT WITH CHECK)
    const bobRead = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-bob-01',true); SELECT count(*) FROM atelier_sync.vaults; COMMIT;`,
    );
    const bobWriteAlice = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-bob-01',true); INSERT INTO atelier_sync.vaults (vault_id, account_id, app, env, subject, keyring_json, envelope_json, version, generation) VALUES ('${randomUUID()}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${randomUUID()}'); COMMIT;`,
    );
    const wrongEnvRead = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','prod',true); SELECT set_config('app.current_subject','sub-alice',true); SELECT count(*) FROM atelier_sync.vaults; COMMIT;`,
    );
    record(
      "W02-3",
      "FORCE RLS 他者／別環境 BOLA 遮断（USING + WITH CHECK）",
      bobRead.ok &&
        bobRead.stdout.endsWith("0") &&
        !bobWriteAlice.ok &&
        bobWriteAlice.stderr.includes("row-level security policy") &&
        wrongEnvRead.ok &&
        wrongEnvRead.stdout.endsWith("0"),
      "sub-bob 読取 0 件・書込 RLS 違反拒否・別 env 読取 0 件",
    );

    // Check 4: Concurrent PUT CAS race (exactly 1 wins version 1 -> 2, loser updates 0 rows)
    const casSql = (tag: string): string => `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      UPDATE atelier_sync.vaults
      SET envelope_json = '${envJson2}'::jsonb, version = version + 1, updated_at = now()
      WHERE vault_id = '${activeVaultId}' AND version = 1 AND generation = '${gen1}' AND deleted_at IS NULL
      RETURNING '${tag}:' || version::text;
      COMMIT;
    `;
    const [putA, putB] = await Promise.all([
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", casSql("A")),
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", casSql("B")),
    ]);
    const putAWon = putA.stdout.includes("A:2");
    const putBWon = putB.stdout.includes("B:2");
    record(
      "W02-4",
      "並列 PUT CAS 競合（条件付き UPDATE で勝者 1 件のみ version=2、敗者 0 行）",
      putA.ok && putB.ok && Number(putAWon) + Number(putBWon) === 1,
      `putAWon=${String(putAWon)}, putBWon=${String(putBWon)}`,
    );

    // Check 5: Concurrent duplicate mutationId receipt serialization
    const sharedMutId = "mut-concurrent-test-0123456789";
    const receiptSql = (digest: string): string => `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      INSERT INTO atelier_sync.mutation_receipts (app, env, subject, mutation_id, operation, payload_digest, http_status, vault_id, revision, generation, etag, expires_at)
      VALUES ('${app}', '${env}', 'sub-alice', '${sharedMutId}', 'put', '${digest}', 200, '${activeVaultId}', 2, '${gen1}', '"etag-2"', now() + interval '7 days');
      COMMIT;
    `;
    const [recA, recB] = await Promise.all([
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", receiptSql("digest-same")),
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", receiptSql("digest-conflict")),
    ]);
    record(
      "W02-5",
      "並列 mutation_receipts 重複競合（主キー制約で 1 件のみ確定）",
      Number(recA.ok) + Number(recB.ok) === 1 &&
        ((!recA.ok && recA.stderr.includes("unique constraint")) || (!recB.ok && recB.stderr.includes("unique constraint"))),
      `recA=${String(recA.ok)}, recB=${String(recB.ok)}`,
    );

    // Check 6: Atomic Reset vs concurrent PUT + simultaneous session revocation
    const resetTx = `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      UPDATE atelier_sync.vaults
      SET keyring_json = '${keyringJson}'::jsonb, envelope_json = '${envJsonReset}'::jsonb, generation = '${gen2}', version = version + 1, updated_at = now()
      WHERE vault_id = '${activeVaultId}' AND version = 2 AND generation = '${gen1}' AND deleted_at IS NULL
      RETURNING 'RESET:' || version::text;
      INSERT INTO atelier_sync.vault_generations (vault_id, generation, app, env, subject)
      VALUES ('${activeVaultId}', '${gen2}', '${app}', '${env}', 'sub-alice');
      UPDATE atelier_sync.sessions SET revoked_at = now() WHERE revoked_at IS NULL;
      COMMIT;
    `;
    const stalePutTx = `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      SELECT pg_sleep(0.03);
      UPDATE atelier_sync.vaults
      SET envelope_json = '${envJson2}'::jsonb, version = version + 1
      WHERE vault_id = '${activeVaultId}' AND version = 2 AND generation = '${gen1}' AND deleted_at IS NULL
      RETURNING 'STALE_PUT:' || version::text;
      COMMIT;
    `;
    const [resetRes, stalePutRes] = await Promise.all([
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", resetTx),
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", stalePutTx),
    ]);
    const activeSessionsAfterReset = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-alice',true); SELECT count(*) FROM atelier_sync.sessions WHERE revoked_at IS NULL; COMMIT;`,
    );
    record(
      "W02-6",
      "原子的 Reset ＆ 旧セッション全失効 vs 並行 PUT 競合",
      resetRes.ok &&
        resetRes.stdout.includes("RESET:3") &&
        stalePutRes.ok &&
        !stalePutRes.stdout.includes("STALE_PUT:") &&
        activeSessionsAfterReset.stdout.endsWith("0"),
      "Reset=v3 確定・旧世代並行 PUT 0 行・全セッション revoked_at 設定",
    );

    // Check 7: Transaction failure rollback atomicity
    const failTx = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      UPDATE atelier_sync.vaults SET version = version + 1 WHERE vault_id = '${activeVaultId}';
      DO $$ BEGIN RAISE EXCEPTION 'injected_tx_failure'; END $$;
      COMMIT;
      `,
    );
    const verAfterRollback = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-alice',true); SELECT version::text FROM atelier_sync.vaults WHERE vault_id = '${activeVaultId}'; COMMIT;`,
    );
    record(
      "W02-7",
      "トランザクション障害注入ロールバックの原子性",
      !failTx.ok && failTx.stderr.includes("injected_tx_failure") && verAfterRollback.stdout.endsWith("3"),
      "障害注入後に version=3 を無傷維持",
    );

    // Check 8: BIGINT > Number.MAX_SAFE_INTEGER decimal precision & overflow fail-closed
    const bigintRes = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      UPDATE atelier_sync.vaults SET version = 9007199254740993 WHERE vault_id = '${activeVaultId}';
      UPDATE atelier_sync.vaults SET version = version + 1 WHERE vault_id = '${activeVaultId}' AND version = 9007199254740993 RETURNING version::text;
      COMMIT;
      `,
    );
    const bigintOverflow = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      UPDATE atelier_sync.vaults SET version = 9223372036854775807 WHERE vault_id = '${activeVaultId}';
      UPDATE atelier_sync.vaults SET version = version + 1 WHERE vault_id = '${activeVaultId}';
      COMMIT;
      `,
    );
    record(
      "W02-8",
      "BIGINT 2^53 超の厳密 10 進処理 ＆ 上限枯渇 fail-closed",
      bigintRes.ok &&
        bigintRes.stdout.endsWith("9007199254740994") &&
        !bigintOverflow.ok &&
        bigintOverflow.stderr.includes("bigint out of range"),
      "9007199254740993→9007199254740994 正確、MAX+1 は bigint out of range で拒否",
    );

    // Check 9: Connection pooling context non-leakage on SAME connection across two transactions
    const poolLeakCheck = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      SELECT 'TX1:' || count(*)::text FROM atelier_sync.vaults;
      COMMIT;
      BEGIN;
      SELECT 'TX2:' || count(*)::text FROM atelier_sync.vaults;
      COMMIT;
      `,
    );
    record(
      "W02-9",
      "コネクションプーリング同一接続上のトランザクション間文脈非残留",
      poolLeakCheck.ok && poolLeakCheck.stdout.includes("TX1:1") && poolLeakCheck.stdout.includes("TX2:0"),
      "同一接続の次トランザクションへ app.current_subject が残留せず 0 件",
    );

    // Check 10: Local synthetic backup (pg_dump) BEFORE tombstone -> tombstone DELETE -> recreate new vault_2 -> restore fail-closed anti-resurrection check!
    // FORCE RLS が有効なため、実行時ロール・migrator は全件ダンプ不可。読み取り専用バックアップロール（SELECT のみ・BYPASSRLS）を分離する。
    await runPsql(
      psql,
      sockDir,
      dbName,
      "pgadmin",
      `
      CREATE ROLE atelier_backup_reader LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE BYPASSRLS;
      GRANT USAGE ON SCHEMA atelier_sync, atelier_control TO atelier_backup_reader;
      GRANT SELECT ON ALL TABLES IN SCHEMA atelier_sync, atelier_control TO atelier_backup_reader;
      `,
    );
    execFileSync(pgDump, ["-h", sockDir, "-U", "atelier_backup_reader", "-d", dbName, "--schema=atelier_sync", "-f", dumpFile]);

    // Apply tombstone to vault 1 + record in separate control plane + create new vault 2 for same account
    const tombstoneAndRecreate = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      UPDATE atelier_sync.vaults SET envelope_json = NULL, deleted_at = now(), version = version + 1 WHERE vault_id = '${activeVaultId}';
      INSERT INTO atelier_sync.vaults (vault_id, account_id, app, env, subject, keyring_json, envelope_json, version, generation)
      VALUES ('${vaultAlice2}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${randomUUID()}');
      COMMIT;
      `,
    );
    await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_migrator",
      `
      INSERT INTO atelier_control.recovery_epochs (app, env, current_epoch) VALUES ('${app}', '${env}', 'epoch-2-restored')
      ON CONFLICT (app, env) DO UPDATE SET current_epoch = EXCLUDED.current_epoch;
      INSERT INTO atelier_control.tombstone_ledger (vault_id, app, env, latest_generation, min_valid_version, permanently_deleted)
      VALUES ('${activeVaultId}', '${app}', '${env}', '${gen2}', 9007199254740995, true);
      `,
    );

    // Restore pre-tombstone dump into isolated DB & verify fail-closed detection against control-plane ledger!
    await runPsqlFile(psql, sockDir, restoreDb, "atelier_migrator", dumpFile);
    await runPsqlFile(psql, sockDir, restoreDb, "atelier_migrator", mig002);
    await runPsql(
      psql,
      sockDir,
      restoreDb,
      "pgadmin",
      `
      GRANT USAGE ON SCHEMA atelier_sync, atelier_control TO atelier_backup_reader;
      GRANT SELECT ON ALL TABLES IN SCHEMA atelier_sync, atelier_control TO atelier_backup_reader;
      INSERT INTO atelier_control.tombstone_ledger (vault_id, app, env, latest_generation, min_valid_version, permanently_deleted)
      VALUES ('${activeVaultId}', '${app}', '${env}', '${gen2}', 9007199254740995, true);
      `,
    );
    const resurrectedCheck = await runPsql(
      psql,
      sockDir,
      restoreDb,
      "atelier_backup_reader",
      `
      SELECT count(*) FROM atelier_sync.vaults v
      JOIN atelier_control.tombstone_ledger l ON l.vault_id = v.vault_id
      WHERE l.permanently_deleted = true AND v.deleted_at IS NULL;
      `,
    );
    record(
      "W02-10",
      "永続 tombstone＋新 ID 再作成両立 ＆ ローカル合成バックアップ復元時の復活検知（fail-closed）",
      tombstoneAndRecreate.ok && resurrectedCheck.ok && resurrectedCheck.stdout === "1",
      "tombstone 後の新 vault_id 再作成成功・古い dump 復元時の削除済み復活 1 件を隔離 DB で検知",
    );

    const failedCount = results.filter((item) => !item.passed).length;
    console.log(`\nW02 ローカル実 PostgreSQL 16 検証サマリ: ${String(results.length - failedCount)}/${String(results.length)} PASS`);
    if (failedCount > 0) {
      process.exit(1);
    }
  } finally {
    if (started) {
      try {
        execFileSync(pgCtl, ["-D", dataDir, "-m", "fast", "stop"], { stdio: "ignore" });
      } catch {
        // ignore
      }
    }
    rmSync(workDir, { recursive: true, force: true });
  }
}

void main();

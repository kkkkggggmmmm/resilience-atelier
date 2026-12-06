/**
 * W02: ローカル実 PostgreSQL 16 による DB・RLS・複合 FK・並列競合・BIGINT・プーリング・復旧 fail-closed 検証ハーネス。
 * - 外部クラウド（Neon 等）やネットワーク DB は一切使わず、ローカル一時クラスタ（Unix ソケット専用・TCP 無効）のみを使用する。
 * - 管理者（所有者）ロールと非所有者 NOBYPASSRLS 実行時ロールを分離し、全 8 テーブル FORCE RLS・複合 FK テナント拘束・
 *   Cookie token_hash セッション照会・並列トランザクション・条件付き原子的リセット・ロールバック・BIGINT（2^53 超）・
 *   プーリング文脈非残留・pg_dump 合成バックアップ復元照合（削除復活＆巻き戻し検知）を実測する。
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
      GRANT SELECT, UPDATE (revoked_at, last_seen_at) ON atelier_sync.sessions TO atelier_vault_runtime;
      GRANT SELECT, INSERT, UPDATE ON atelier_sync.accounts, atelier_sync.passkey_credentials, atelier_sync.auth_recovery_verifiers, atelier_sync.sessions TO atelier_auth_runtime;
      GRANT EXECUTE ON FUNCTION atelier_sync.lookup_active_session_by_token_hash(TEXT, TEXT, TEXT) TO atelier_vault_runtime, atelier_auth_runtime;
      `,
    );

    // Check 1: Non-owner NOBYPASSRLS roles, cross-role table isolation, and ALL 8 tables ENABLE + FORCE RLS
    const roleCheck = await runPsql(
      psql,
      sockDir,
      dbName,
      "pgadmin",
      `SELECT rolname || ':' || rolsuper::text || ':' || rolbypassrls::text FROM pg_roles WHERE rolname IN ('atelier_vault_runtime', 'atelier_auth_runtime') ORDER BY rolname;`,
    );
    const rlsTableCheck = await runPsql(
      psql,
      sockDir,
      dbName,
      "pgadmin",
      `
      SELECT count(*) FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'atelier_sync' AND c.relkind = 'r' AND c.relrowsecurity = true AND c.relforcerowsecurity = true;
      `,
    );
    const authDeniedVault = await runPsql(psql, sockDir, dbName, "atelier_auth_runtime", `SELECT count(*) FROM atelier_sync.vaults;`);
    const vaultDeniedPasskey = await runPsql(psql, sockDir, dbName, "atelier_vault_runtime", `SELECT count(*) FROM atelier_sync.passkey_credentials;`);
    record(
      "W02-1",
      "非所有者 NOBYPASSRLS 実行ロール・権限分離・全 8 テーブル FORCE RLS",
      roleCheck.ok &&
        roleCheck.stdout.includes("atelier_auth_runtime:false:false") &&
        roleCheck.stdout.includes("atelier_vault_runtime:false:false") &&
        rlsTableCheck.ok &&
        rlsTableCheck.stdout === "8" &&
        !authDeniedVault.ok &&
        authDeniedVault.stderr.includes("permission denied") &&
        !vaultDeniedPasskey.ok &&
        vaultDeniedPasskey.stderr.includes("permission denied"),
      `FORCE RLS=8/8, auth_runtime→vaults 拒否, vault_runtime→passkey_credentials 拒否`,
    );

    // Seed synthetic accounts & sessions via auth_runtime (each tenant scoped by transaction-local set_config!)
    const app = "resilience-atelier";
    const env = "local-w02";
    const accAlice = randomUUID().toLowerCase();
    const accBob = randomUUID().toLowerCase();
    const sessAlice1 = randomUUID().toLowerCase();
    const sessAlice2 = randomUUID().toLowerCase();
    const tokenHashAlice1 = "a".repeat(64);
    const tokenHashAlice2 = "b".repeat(64);
    const vaultAlice1 = randomUUID().toLowerCase();
    const vaultAlice2 = randomUUID().toLowerCase();
    const vaultBob1 = randomUUID().toLowerCase();
    const gen1 = randomUUID().toLowerCase();
    const gen2 = randomUUID().toLowerCase();
    const genBob1 = randomUUID().toLowerCase();
    const genBob2 = randomUUID().toLowerCase();
    const keyringJson = JSON.stringify({ format: "atelier-keyring", version: 2, app, env, vaultId: vaultAlice1, generation: gen1 });
    const envJson1 = JSON.stringify({ format: "atelier-e2e", version: 2, app, env, vaultId: vaultAlice1, generation: gen1, revision: "1", ciphertext: "SYNTHETIC_CIPHER_1" });
    const envJson2 = JSON.stringify({ format: "atelier-e2e", version: 2, app, env, vaultId: vaultAlice1, generation: gen1, revision: "2", ciphertext: "SYNTHETIC_CIPHER_2" });
    const envJsonReset = JSON.stringify({ format: "atelier-e2e", version: 2, app, env, vaultId: vaultAlice1, generation: gen2, revision: "3", ciphertext: "SYNTHETIC_CIPHER_RESET" });

    const seedAlice = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_auth_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app', '${app}', true);
      SELECT set_config('app.current_env', '${env}', true);
      SELECT set_config('app.current_subject', 'sub-alice', true);
      INSERT INTO atelier_sync.accounts (account_id, app, env, subject) VALUES
        ('${accAlice}', '${app}', '${env}', 'sub-alice');
      INSERT INTO atelier_sync.sessions (session_id, account_id, app, env, subject, token_hash, csrf_token_hash, step_up_auth_at, expires_at) VALUES
        ('${sessAlice1}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${tokenHashAlice1}', 'csrf-a1', now(), now() + interval '1 day'),
        ('${sessAlice2}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${tokenHashAlice2}', 'csrf-a2', now(), now() + interval '1 day');
      COMMIT;
      `,
    );
    if (!seedAlice.ok) throw new Error(`seed alice failed: ${seedAlice.stderr}`);

    const seedBob = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_auth_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app', '${app}', true);
      SELECT set_config('app.current_env', '${env}', true);
      SELECT set_config('app.current_subject', 'sub-bob-01', true);
      INSERT INTO atelier_sync.accounts (account_id, app, env, subject) VALUES
        ('${accBob}', '${app}', '${env}', 'sub-bob-01');
      COMMIT;
      `,
    );
    if (!seedBob.ok) throw new Error(`seed bob failed: ${seedBob.stderr}`);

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
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", createSql(randomUUID().toLowerCase())),
    ]);
    const activeVaultQuery = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-alice',true); SELECT vault_id FROM atelier_sync.vaults WHERE deleted_at IS NULL; COMMIT;`,
    );
    const activeVaultId = activeVaultQuery.stdout.split("\n").at(-1) ?? vaultAlice1;
    record(
      "W02-2",
      "並列 createVault 競合（部分一意制約で勝者 1 件・敗者 unique_violation）",
      Number(createA.ok) + Number(createB.ok) === 1 &&
        ((!createA.ok && createA.stderr.includes("unique constraint")) || (!createB.ok && createB.stderr.includes("unique constraint"))),
      `createA=${String(createA.ok)}, createB=${String(createB.ok)}`,
    );

    // Check 3: FORCE RLS cross-subject & cross-env BOLA block + P0-1 Composite FK cross-tenant hijack defense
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
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-bob-01',true); INSERT INTO atelier_sync.vaults (vault_id, account_id, app, env, subject, keyring_json, envelope_json, version, generation) VALUES ('${randomUUID().toLowerCase()}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${randomUUID().toLowerCase()}'); COMMIT;`,
    );
    // P0-1 regression: Bob tries to hijack Alice's account_id / vault_id using Bob's own RLS subject!
    const bobHijackAccountFk = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-bob-01',true); INSERT INTO atelier_sync.vaults (vault_id, account_id, app, env, subject, keyring_json, envelope_json, version, generation) VALUES ('${randomUUID().toLowerCase()}', '${accAlice}', '${app}', '${env}', 'sub-bob-01', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${randomUUID().toLowerCase()}'); COMMIT;`,
    );
    const bobHijackGenFk = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-bob-01',true); INSERT INTO atelier_sync.vault_generations (vault_id, generation, app, env, subject) VALUES ('${activeVaultId}', '${randomUUID().toLowerCase()}', '${app}', '${env}', 'sub-bob-01'); COMMIT;`,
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
      "FORCE RLS 他者／別環境 BOLA 遮断 ＆ 複合 FK テナント乗っ取り防止（P0-1 回帰）",
      bobRead.ok &&
        bobRead.stdout.endsWith("0") &&
        !bobWriteAlice.ok &&
        bobWriteAlice.stderr.includes("row-level security policy") &&
        !bobHijackAccountFk.ok &&
        bobHijackAccountFk.stderr.includes("foreign key constraint") &&
        !bobHijackGenFk.ok &&
        bobHijackGenFk.stderr.includes("foreign key constraint") &&
        wrongEnvRead.ok &&
        wrongEnvRead.stdout.endsWith("0"),
      "RLS 遮断・別 env 0 件・複合 FK による他テナント account_id / vault_id 参照を拒否",
    );

    // Check 3b (P0-2 regression): Cookie token_hash session lookup works under FORCE RLS while direct SELECT returns 0
    const sessionLookupCheck = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT 'BEFORE:' || count(*)::text FROM atelier_sync.sessions;
      SELECT 'LOOKUP:' || subject FROM atelier_sync.lookup_active_session_by_token_hash('${app}', '${env}', '${tokenHashAlice1}');
      SELECT 'AFTER:' || count(*)::text FROM atelier_sync.sessions;
      COMMIT;
      `,
    );
    record(
      "W02-3b",
      "FORCE RLS 下の Cookie token_hash 狭スコープ認証照会（P0-2 回帰）",
      sessionLookupCheck.ok &&
        sessionLookupCheck.stdout.includes("BEFORE:0") &&
        sessionLookupCheck.stdout.includes("LOOKUP:sub-alice") &&
        sessionLookupCheck.stdout.includes("AFTER:0"),
      "直 SELECT=0、lookup_active_session_by_token_hash のみ sub-alice 返却、呼出直後も直 SELECT=0",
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

    // Check 6: Conditional atomic Reset (stale CAS does NOT revoke sessions; valid CAS revokes all sessions atomically vs concurrent stale PUT)
    const conditionalResetSql = (expectedVer: number, nextGen: string): string => `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-alice',true);
      WITH updated AS (
        UPDATE atelier_sync.vaults
        SET keyring_json = '${keyringJson}'::jsonb, envelope_json = '${envJsonReset}'::jsonb, generation = '${nextGen}', version = version + 1, updated_at = now()
        WHERE vault_id = '${activeVaultId}' AND version = ${String(expectedVer)} AND generation = '${gen1}' AND deleted_at IS NULL
        RETURNING vault_id, version, generation, app, env, subject
      ),
      gen_ins AS (
        INSERT INTO atelier_sync.vault_generations (vault_id, generation, app, env, subject)
        SELECT vault_id, generation, app, env, subject FROM updated
        RETURNING vault_id
      ),
      revoked AS (
        UPDATE atelier_sync.sessions
        SET revoked_at = now()
        WHERE revoked_at IS NULL AND EXISTS (SELECT 1 FROM updated)
        RETURNING session_id
      )
      SELECT 'RESET:' || coalesce((SELECT version::text FROM updated), 'NONE') || ':REVOKED:' || (SELECT count(*)::text FROM revoked);
      COMMIT;
    `;
    // 6a: Stale CAS reset (expected version 99) MUST update 0 rows AND revoke 0 sessions!
    const staleResetRes = await runPsql(psql, sockDir, dbName, "atelier_vault_runtime", conditionalResetSql(99, randomUUID().toLowerCase()));
    const sessionsAfterStaleReset = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `BEGIN; SELECT set_config('app.current_app','${app}',true); SELECT set_config('app.current_env','${env}',true); SELECT set_config('app.current_subject','sub-alice',true); SELECT count(*) FROM atelier_sync.sessions WHERE revoked_at IS NULL; COMMIT;`,
    );

    // 6b: Valid CAS reset (version 2 -> 3) vs concurrent stale PUT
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
      runPsql(psql, sockDir, dbName, "atelier_vault_runtime", conditionalResetSql(2, gen2)),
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
      "条件付き原子的 Reset ＆ 旧セッション全失効 vs 並行 PUT 競合（P1-6 回帰）",
      staleResetRes.ok &&
        staleResetRes.stdout.includes("RESET:NONE:REVOKED:0") &&
        sessionsAfterStaleReset.stdout.endsWith("2") &&
        resetRes.ok &&
        resetRes.stdout.includes("RESET:3:REVOKED:2") &&
        stalePutRes.ok &&
        !stalePutRes.stdout.includes("STALE_PUT:") &&
        activeSessionsAfterReset.stdout.endsWith("0"),
      "CAS 不一致時は失効 0 件・一致時のみ v3 確定＋2 セッション同時失効・並行旧 PUT 0 行",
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

    // Check 10: Local synthetic backup (pg_dump) BEFORE tombstone (Alice) and BEFORE key-reset (Bob)
    // -> tombstone DELETE Alice + recreate new vault -> advance Bob to genBob2/v2 -> restore fail-closed check detects BOTH!
    const createBobVault = await runPsql(
      psql,
      sockDir,
      dbName,
      "atelier_vault_runtime",
      `
      BEGIN;
      SELECT set_config('app.current_app','${app}',true);
      SELECT set_config('app.current_env','${env}',true);
      SELECT set_config('app.current_subject','sub-bob-01',true);
      INSERT INTO atelier_sync.vaults (vault_id, account_id, app, env, subject, keyring_json, envelope_json, version, generation)
      VALUES ('${vaultBob1}', '${accBob}', '${app}', '${env}', 'sub-bob-01', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${genBob1}');
      COMMIT;
      `,
    );
    if (!createBobVault.ok) throw new Error(`create bob vault failed: ${createBobVault.stderr}`);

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

    // Apply tombstone to Alice vault 1 + create new vault 2 for Alice + reset Bob to genBob2 / version 2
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
      VALUES ('${vaultAlice2}', '${accAlice}', '${app}', '${env}', 'sub-alice', '${keyringJson}'::jsonb, '${envJson1}'::jsonb, 1, '${randomUUID().toLowerCase()}');
      COMMIT;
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
      INSERT INTO atelier_control.recovery_epochs (app, env, current_epoch) VALUES ('${app}', '${env}', 'epoch-2-restored');
      INSERT INTO atelier_control.tombstone_ledger (vault_id, app, env, latest_generation, min_valid_version, permanently_deleted) VALUES
        ('${activeVaultId}', '${app}', '${env}', '${gen2}', 9007199254740995, true),
        ('${vaultBob1}', '${app}', '${env}', '${genBob2}', 2, false);
      `,
    );
    const resurrectedCheck = await runPsql(
      psql,
      sockDir,
      restoreDb,
      "atelier_backup_reader",
      `
      SELECT
        count(*) FILTER (WHERE l.permanently_deleted = true AND v.deleted_at IS NULL)::text
        || ':' ||
        count(*) FILTER (WHERE l.permanently_deleted = false AND (v.version < l.min_valid_version OR v.generation <> l.latest_generation))::text
      FROM atelier_sync.vaults v
      JOIN atelier_control.tombstone_ledger l ON l.vault_id = v.vault_id AND l.app = v.app AND l.env = v.env;
      `,
    );
    record(
      "W02-10",
      "永続 tombstone＋新 ID 再作成両立 ＆ 合成バックアップ復元時の削除復活・世代巻き戻し検知（fail-closed）",
      tombstoneAndRecreate.ok && resurrectedCheck.ok && resurrectedCheck.stdout === "1:1",
      `tombstone 後の新 vault_id 再作成成功・復元隔離 DB で削除復活 1 件＋世代/版巻き戻し 1 件を検知 (${resurrectedCheck.stdout})`,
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

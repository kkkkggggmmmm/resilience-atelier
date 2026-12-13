/**
 * 端末内での E2E 暗号化（spec/SPEC-architecture-and-roadmap.md 第 3 節、tasks/plan.md）。
 * ブラウザ標準の Web Crypto API だけを使い、外部の暗号ライブラリには頼らない。
 *
 * しくみ（鍵束 = keyring）:
 * - データを暗号化する「データ鍵」（AES-GCM-256）を乱数で 1 本作る。
 * - データ鍵そのものを、①合言葉（パスフレーズ）から導いた鍵、②リカバリキーから導いた鍵、の 2 通りで暗号化して保存する。
 *   鍵の導出は PBKDF2-SHA256（60 万回）。保存される鍵束には、合言葉・リカバリキー・データ鍵のどれも平文では入らない。
 * - データは AES-GCM-256（改ざんされると復号に失敗する、認証付きの暗号）で暗号化する。暗号文ごとに新しい乱数 IV を使い、
 *   用途ラベル（context）を追加認証データとして結びつける（別の用途の暗号文へのすり替えを検知する）。
 * 失敗は例外ではなく Result の Err で返す。クラウド同期（Phase 4）は、ここで決めた形の鍵束と暗号文だけを運ぶ。
 */
import { isRecord } from "../shared/guards.ts";
import { err, ok, type Result } from "../shared/result.ts";
import { countCharacters } from "../shared/text.ts";

/** 合言葉からの鍵導出の繰り返し回数（PBKDF2-HMAC-SHA256）。 */
export const PBKDF2_ITERATIONS = 600_000;
/** 読み込む鍵束で受け付ける繰り返し回数の範囲（極端に少ない・多い値は、壊れた鍵束として扱う）。 */
const MIN_ITERATIONS = 100_000;
const MAX_ITERATIONS = 10_000_000;
/** 合言葉の長さの範囲（NFKC 正規化後、人が見て 1 文字と感じる単位で数える）。 */
export const MIN_PASSPHRASE_LENGTH = 8;
export const MAX_PASSPHRASE_LENGTH = 1024;

const SALT_BYTES = 16;
const IV_BYTES = 12;
const DATA_KEY_BYTES = 32;
const GCM_TAG_BYTES = 16;
/** リカバリキー = 秘密 22 バイト（176 ビット）＋打ち間違い検出用 3 バイト → 40 文字（5 文字 × 8 組）。 */
const RECOVERY_SECRET_BYTES = 22;
const RECOVERY_CHECK_BYTES = 3;
const RECOVERY_KEY_CHARS = 40;
const RECOVERY_GROUP_CHARS = 5;
/** 読み間違えやすい I・L・O・U を除いた 32 文字（Crockford の Base32）。 */
const BASE32_ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

const KEYRING_FORMAT = "atelier-keyring";
const ENVELOPE_FORMAT = "atelier-e2e";
const FORMAT_VERSION = 1;
/** 用途ラベル（例: "patient/personal-resources"）。小文字英数字とハイフンの語を / でつなぐ。 */
const CONTEXT_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/u;
const CONTEXT_MAX_LENGTH = 64;

export type CryptoFailure =
  /** Web Crypto が使えない（https でないページなど） */
  | "crypto_unavailable"
  /** 合言葉が短すぎる・空白のみ・長すぎる */
  | "weak_passphrase"
  /** リカバリキーの形が違う、または打ち間違いがある */
  | "invalid_recovery_key"
  /** 合言葉かリカバリキーが違う（または鍵束が改ざんされている） */
  | "wrong_secret"
  /** 鍵束の形が違う */
  | "invalid_keyring"
  /** 暗号文の形が違う */
  | "invalid_envelope"
  /** 知らない版の鍵束・暗号文 */
  | "unsupported_version"
  /** 暗号文の用途ラベルが、求めた用途と違う */
  | "context_mismatch"
  /** 暗号化できない（鍵の用途が違う、環境エラーなど） */
  | "encrypt_failed"
  /** 復号できない（暗号文・IV の改ざん、別の鍵、すり替え） */
  | "decrypt_failed"
  /** JSON にできない値 */
  | "not_serializable"
  /** 用途ラベルの形が違う */
  | "invalid_context"
  /** v2 スコープ（app/env/vaultId/generation）が一致しない */
  | "scope_mismatch"
  /** v2 revision（正の 10 進整数文字列）が不正または一致しない */
  | "revision_mismatch";

/** 鍵束の 1 枠: ある秘密（合言葉またはリカバリキー）で暗号化したデータ鍵。 */
export interface KeySlot {
  readonly kdf: "PBKDF2-SHA256";
  readonly iterations: number;
  /** 以下はすべて base64url */
  readonly salt: string;
  readonly iv: string;
  readonly wrappedKey: string;
}

/** 保存・同期してよい鍵束。中身はすべて暗号化済みで、これだけでは何も読めない。 */
export interface Keyring {
  readonly format: typeof KEYRING_FORMAT;
  readonly version: typeof FORMAT_VERSION;
  readonly passphrase: KeySlot;
  readonly recovery: KeySlot;
}

/** 保存・同期してよい暗号文。 */
export interface EncryptedEnvelope {
  readonly format: typeof ENVELOPE_FORMAT;
  readonly version: typeof FORMAT_VERSION;
  readonly context: string;
  /** base64url */
  readonly iv: string;
  /** base64url（認証タグを含む） */
  readonly ciphertext: string;
}

export type UnlockSecret =
  | { readonly kind: "passphrase"; readonly passphrase: string }
  | { readonly kind: "recoveryKey"; readonly recoveryKey: string };

export interface CreatedKeyring {
  readonly keyring: Keyring;
  /** 一度だけ見せて、紙やパスワード管理アプリに控えてもらう。どこにも保存しない。 */
  readonly recoveryKey: string;
  /** この端末のこの起動中だけ使う、取り出し不可のデータ鍵。 */
  readonly dataKey: CryptoKey;
}

type SlotName = "passphrase" | "recovery";

interface ParsedSlot {
  readonly iterations: number;
  readonly salt: string;
  readonly saltBytes: Uint8Array<ArrayBuffer>;
  readonly ivBytes: Uint8Array<ArrayBuffer>;
  readonly wrappedBytes: Uint8Array<ArrayBuffer>;
}

const encoder = new TextEncoder();

/** Web Crypto の鍵操作（crypto.subtle）。https でないページなどでは存在しない。 */
function getSubtle(): SubtleCrypto | undefined {
  const cryptoObject: unknown = Reflect.get(globalThis, "crypto");
  const subtle: unknown = typeof cryptoObject === "object" && cryptoObject !== null ? Reflect.get(cryptoObject, "subtle") : undefined;
  return typeof subtle === "object" && subtle !== null ? (subtle as SubtleCrypto) : undefined;
}

const randomBytes = (length: number): Uint8Array<ArrayBuffer> => crypto.getRandomValues(new Uint8Array(length));

// ------------------------------------------------------------------ encodings
function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | undefined {
  if (!/^[A-Za-z0-9_-]*$/u.test(text) || text.length % 4 === 1) {
    return undefined;
  }
  const padded = `${text.replaceAll("-", "+").replaceAll("_", "/")}${"=".repeat((4 - (text.length % 4)) % 4)}`;
  try {
    return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
  } catch {
    return undefined;
  }
}

function toBase32(bytes: Uint8Array): string {
  let output = "";
  let buffer = 0;
  let bits = 0;
  for (const byte of bytes) {
    buffer = ((buffer << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET.charAt((buffer >>> (bits - 5)) & 31);
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET.charAt((buffer << (5 - bits)) & 31);
  }
  return output;
}

function fromBase32(text: string): Uint8Array<ArrayBuffer> | undefined {
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of text) {
    const digit = BASE32_ALPHABET.indexOf(char);
    if (digit === -1) {
      return undefined;
    }
    buffer = ((buffer << 5) | digit) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bytes.push((buffer >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return (buffer & ((1 << bits) - 1)) === 0 ? Uint8Array.from(bytes) : undefined;
}

const equalBytes = (left: Uint8Array, right: Uint8Array): boolean =>
  left.length === right.length && left.every((byte, index) => byte === right[index]);

// ------------------------------------------------------------------ recovery key
async function recoveryCheck(subtle: SubtleCrypto, secret: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  return new Uint8Array(await subtle.digest("SHA-256", secret)).slice(0, RECOVERY_CHECK_BYTES);
}

function formatRecoveryKey(secret: Uint8Array, check: Uint8Array): string {
  const joined = new Uint8Array(secret.length + check.length);
  joined.set(secret);
  joined.set(check, secret.length);
  const text = toBase32(joined);
  const groups: string[] = [];
  for (let index = 0; index < text.length; index += RECOVERY_GROUP_CHARS) {
    groups.push(text.slice(index, index + RECOVERY_GROUP_CHARS));
  }
  return groups.join("-");
}

/**
 * 紙から打ち直したリカバリキーを読む。小文字・空白・ハイフンの有無・全角・読み間違えやすい文字（O→0、I/L→1）は許す。
 * 形が違う・打ち間違いがある（検出用の 3 バイトが合わない）ときは undefined。
 */
async function parseRecoveryKey(subtle: SubtleCrypto, input: string): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const compact = input
    .normalize("NFKC")
    .toUpperCase()
    .replace(/[\s\-‐-―−ー]/gu, "")
    .replaceAll("O", "0")
    .replace(/[IL]/gu, "1");
  if (compact.length !== RECOVERY_KEY_CHARS) {
    return undefined;
  }
  const bytes = fromBase32(compact);
  if (bytes?.length !== RECOVERY_SECRET_BYTES + RECOVERY_CHECK_BYTES) {
    return undefined;
  }
  const secret = bytes.slice(0, RECOVERY_SECRET_BYTES);
  return equalBytes(bytes.slice(RECOVERY_SECRET_BYTES), await recoveryCheck(subtle, secret)) ? secret : undefined;
}

// ------------------------------------------------------------------ keys
async function deriveKeyFromSecret(
  subtle: SubtleCrypto,
  secret: Uint8Array<ArrayBuffer>,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
): Promise<CryptoKey> {
  const base = await subtle.importKey("raw", secret, "PBKDF2", false, ["deriveKey"]);
  return subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, base, { name: "AES-GCM", length: 256 }, false, [
    "encrypt",
    "decrypt",
  ]);
}

const importDataKey = (subtle: SubtleCrypto, raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> =>
  subtle.importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);

/** 鍵束の各枠に結びつける追加認証データ（枠の名前・回数・salt を書き換えると開けなくなる）。 */
const slotAad = (name: SlotName, iterations: number, salt: string): Uint8Array<ArrayBuffer> =>
  encoder.encode(`${KEYRING_FORMAT}/${String(FORMAT_VERSION)}/${name}/${String(iterations)}/${salt}`);

const envelopeAad = (context: string): Uint8Array<ArrayBuffer> => encoder.encode(`${ENVELOPE_FORMAT}/${String(FORMAT_VERSION)}/${context}`);

async function sealSlot(
  subtle: SubtleCrypto,
  name: SlotName,
  secret: Uint8Array<ArrayBuffer>,
  rawDataKey: Uint8Array<ArrayBuffer>,
): Promise<KeySlot> {
  const saltBytes = randomBytes(SALT_BYTES);
  const ivBytes = randomBytes(IV_BYTES);
  const salt = toBase64Url(saltBytes);
  const keyFromSecret = await deriveKeyFromSecret(subtle, secret, saltBytes, PBKDF2_ITERATIONS);
  const wrapped = await subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes, additionalData: slotAad(name, PBKDF2_ITERATIONS, salt) },
    keyFromSecret,
    rawDataKey,
  );
  return { kdf: "PBKDF2-SHA256", iterations: PBKDF2_ITERATIONS, salt, iv: toBase64Url(ivBytes), wrappedKey: toBase64Url(new Uint8Array(wrapped)) };
}

async function openSlot(subtle: SubtleCrypto, name: SlotName, slot: ParsedSlot, secret: Uint8Array<ArrayBuffer>): Promise<CryptoKey | undefined> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    const keyFromSecret = await deriveKeyFromSecret(subtle, secret, slot.saltBytes, slot.iterations);
    raw = new Uint8Array(
      await subtle.decrypt({ name: "AES-GCM", iv: slot.ivBytes, additionalData: slotAad(name, slot.iterations, slot.salt) }, keyFromSecret, slot.wrappedBytes),
    );
  } catch {
    return undefined;
  }
  try {
    return await importDataKey(subtle, raw);
  } finally {
    raw.fill(0);
  }
}

function parseSlot(value: unknown): ParsedSlot | undefined {
  if (!isRecord(value) || value.kdf !== "PBKDF2-SHA256") {
    return undefined;
  }
  const { iterations, salt, iv, wrappedKey } = value;
  if (typeof iterations !== "number" || !Number.isInteger(iterations) || iterations < MIN_ITERATIONS || iterations > MAX_ITERATIONS) {
    return undefined;
  }
  if (typeof salt !== "string" || typeof iv !== "string" || typeof wrappedKey !== "string") {
    return undefined;
  }
  const saltBytes = fromBase64Url(salt);
  const ivBytes = fromBase64Url(iv);
  const wrappedBytes = fromBase64Url(wrappedKey);
  if (saltBytes?.length !== SALT_BYTES || ivBytes?.length !== IV_BYTES || wrappedBytes?.length !== DATA_KEY_BYTES + GCM_TAG_BYTES) {
    return undefined;
  }
  return { iterations, salt, saltBytes, ivBytes, wrappedBytes };
}

const isContextLabel = (context: string): boolean => context.length <= CONTEXT_MAX_LENGTH && CONTEXT_PATTERN.test(context);

// ------------------------------------------------------------------ public API
/**
 * 合言葉で鍵束を作れるか（前後の空白を除いて 8 文字以上・全体で 1024 文字以下・空白以外に 4 種類以上の文字）。
 * 鍵束を作る前に確かめたいとき（同期データを消す前など）に使う。createKeyring も同じ決まりで断る。
 */
export function isUsablePassphrase(passphrase: string): boolean {
  const normalized = passphrase.normalize("NFKC");
  const trimmed = normalized.trim();
  const trimmedLength = countCharacters(trimmed);
  const fullLength = countCharacters(normalized);
  const distinctNonSpace = new Set(Array.from(trimmed.replace(/\s+/gu, ""))).size;
  return trimmed !== "" && trimmedLength >= MIN_PASSPHRASE_LENGTH && fullLength <= MAX_PASSPHRASE_LENGTH && distinctNonSpace >= 4;
}

/**
 * 新しい鍵束を作る（同期を始めるとき）。返したリカバリキーは一度だけ見せて控えてもらい、どこにも保存しない。
 */
export async function createKeyring(passphrase: string): Promise<Result<CreatedKeyring, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  const normalized = passphrase.normalize("NFKC");
  if (!isUsablePassphrase(passphrase)) {
    return err("weak_passphrase");
  }
  const rawDataKey = randomBytes(DATA_KEY_BYTES);
  const recoverySecret = randomBytes(RECOVERY_SECRET_BYTES);
  try {
    const recoveryKey = formatRecoveryKey(recoverySecret, await recoveryCheck(subtle, recoverySecret));
    const keyring: Keyring = {
      format: KEYRING_FORMAT,
      version: FORMAT_VERSION,
      passphrase: await sealSlot(subtle, "passphrase", encoder.encode(normalized), rawDataKey),
      recovery: await sealSlot(subtle, "recovery", recoverySecret, rawDataKey),
    };
    return ok({ keyring, recoveryKey, dataKey: await importDataKey(subtle, rawDataKey) });
  } catch {
    return err("encrypt_failed");
  } finally {
    rawDataKey.fill(0);
    recoverySecret.fill(0);
  }
}

/** 合言葉かリカバリキーで鍵束を開き、データ鍵を取り出す。違う・壊れているときは Err。 */
export async function unlockKeyring(keyring: unknown, secret: UnlockSecret): Promise<Result<CryptoKey, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isRecord(keyring) || keyring.format !== KEYRING_FORMAT) {
    return err("invalid_keyring");
  }
  if (keyring.version !== FORMAT_VERSION) {
    return err(typeof keyring.version === "number" ? "unsupported_version" : "invalid_keyring");
  }
  const passphraseSlot = parseSlot(keyring.passphrase);
  const recoverySlot = parseSlot(keyring.recovery);
  if (passphraseSlot === undefined || recoverySlot === undefined) {
    return err("invalid_keyring");
  }
  if (secret.kind === "passphrase") {
    const key = await openSlot(subtle, "passphrase", passphraseSlot, encoder.encode(secret.passphrase.normalize("NFKC")));
    return key === undefined ? err("wrong_secret") : ok(key);
  }
  const recoverySecret = await parseRecoveryKey(subtle, secret.recoveryKey);
  if (recoverySecret === undefined) {
    return err("invalid_recovery_key");
  }
  try {
    const key = await openSlot(subtle, "recovery", recoverySlot, recoverySecret);
    return key === undefined ? err("wrong_secret") : ok(key);
  } finally {
    recoverySecret.fill(0);
  }
}

/** JSON にできる値を、用途ラベル付きで暗号化する。 */
export async function encryptJson(dataKey: CryptoKey, value: unknown, context: string): Promise<Result<EncryptedEnvelope, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isContextLabel(context)) {
    return err("invalid_context");
  }
  // JSON.stringify は、undefined・関数などでは文字列を返さず、BigInt・循環参照では例外を投げる。
  let text: unknown;
  try {
    text = JSON.stringify(value);
  } catch {
    return err("not_serializable");
  }
  if (typeof text !== "string") {
    return err("not_serializable");
  }
  const ivBytes = randomBytes(IV_BYTES);
  let sealed: ArrayBuffer;
  try {
    sealed = await subtle.encrypt({ name: "AES-GCM", iv: ivBytes, additionalData: envelopeAad(context) }, dataKey, encoder.encode(text));
  } catch {
    return err("encrypt_failed");
  }
  return ok({ format: ENVELOPE_FORMAT, version: FORMAT_VERSION, context, iv: toBase64Url(ivBytes), ciphertext: toBase64Url(new Uint8Array(sealed)) });
}

/** 暗号文を復号する。求めた用途ラベルと違う・改ざんされている・別の鍵のときは Err。 */
export async function decryptJson(dataKey: CryptoKey, envelope: unknown, context: string): Promise<Result<unknown, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isContextLabel(context)) {
    return err("invalid_context");
  }
  if (!isRecord(envelope) || envelope.format !== ENVELOPE_FORMAT) {
    return err("invalid_envelope");
  }
  if (envelope.version !== FORMAT_VERSION) {
    return err(typeof envelope.version === "number" ? "unsupported_version" : "invalid_envelope");
  }
  const label = envelope.context;
  const { iv, ciphertext } = envelope;
  if (typeof label !== "string" || typeof iv !== "string" || typeof ciphertext !== "string") {
    return err("invalid_envelope");
  }
  const ivBytes = fromBase64Url(iv);
  const cipherBytes = fromBase64Url(ciphertext);
  if (ivBytes?.length !== IV_BYTES || cipherBytes === undefined || cipherBytes.length < GCM_TAG_BYTES) {
    return err("invalid_envelope");
  }
  if (label !== context) {
    return err("context_mismatch");
  }
  let plain: ArrayBuffer;
  try {
    plain = await subtle.decrypt({ name: "AES-GCM", iv: ivBytes, additionalData: envelopeAad(context) }, dataKey, cipherBytes);
  } catch {
    return err("decrypt_failed");
  }
  try {
    return ok(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as unknown);
  } catch {
    return err("decrypt_failed");
  }
}

// ------------------------------------------------------------------ v2 AAD (remote sync & encrypted export)
export const FORMAT_VERSION_V2 = 2;
/** リモート同期用の新規合言葉下限（オフライン辞書攻撃耐性のため 15 文字以上＋弱語句拒否）。 */
export const MIN_REMOTE_PASSPHRASE_LENGTH = 15;
export const ENCRYPTED_EXPORT_FORMAT = "atelier-encrypted-export";
export const ENCRYPTED_EXPORT_CONTEXT = "patient/encrypted-export";

const V2_IDENTIFIER_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/u;
/** PostgreSQL UUID 出力と完全一致させるため小文字 hex のみ許可する（大文字バイパス・AAD 不一致防止）。 */
const V2_UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;
const V2_REVISION_PATTERN = /^[1-9][0-9]{0,18}$/u;
const V2_MAX_BIGINT = 9_223_372_036_854_775_807n;

const WEAK_PASSPHRASE_FRAGMENTS = [
  "password",
  "passphrase",
  "123456",
  "012345",
  "654321",
  "qwerty",
  "asdfgh",
  "zxcvbn",
  "abcdef",
  "resilience",
  "atelier",
] as const;

export interface VaultAadScope {
  readonly app: string;
  readonly env: string;
  readonly vaultId: string;
  readonly generation: string;
}

export interface KeyringV2 extends VaultAadScope {
  readonly format: typeof KEYRING_FORMAT;
  readonly version: typeof FORMAT_VERSION_V2;
  readonly passphrase: KeySlot;
  readonly recovery: KeySlot;
}

export interface EncryptedEnvelopeV2 extends VaultAadScope {
  readonly format: typeof ENVELOPE_FORMAT;
  readonly version: typeof FORMAT_VERSION_V2;
  readonly context: string;
  /** DB BIGINT を表現する正の 10 進整数文字列。 */
  readonly revision: string;
  readonly iv: string;
  readonly ciphertext: string;
}

export interface CreatedKeyringV2 {
  readonly keyring: KeyringV2;
  readonly recoveryKey: string;
  readonly dataKey: CryptoKey;
}

export interface EncryptedExportBundle {
  readonly format: typeof ENCRYPTED_EXPORT_FORMAT;
  readonly version: typeof FORMAT_VERSION_V2;
  readonly scope: VaultAadScope;
  readonly keyring: KeyringV2;
  readonly envelope: EncryptedEnvelopeV2;
  readonly exportedAt: string;
}

function isValidScope(scope: VaultAadScope): boolean {
  return (
    V2_IDENTIFIER_PATTERN.test(scope.app) &&
    V2_IDENTIFIER_PATTERN.test(scope.env) &&
    V2_UUID_PATTERN.test(scope.vaultId) &&
    V2_UUID_PATTERN.test(scope.generation)
  );
}

function isValidV2Revision(revision: string): boolean {
  if (!V2_REVISION_PATTERN.test(revision)) {
    return false;
  }
  const value = BigInt(revision);
  return value >= 1n && value <= V2_MAX_BIGINT;
}

/** 曖昧さのない長さプレフィックス付き AAD 符号化（境界衝突・区切り文字注入を防ぐ）。 */
export function encodeCanonicalAad(parts: readonly string[]): Uint8Array<ArrayBuffer> {
  const encodedParts = parts.map((part) => encoder.encode(part));
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (const bytes of encodedParts) {
    const prefix = encoder.encode(`${String(bytes.byteLength)}:`);
    const suffix = encoder.encode("|");
    chunks.push(prefix, bytes, suffix);
    total += prefix.byteLength + bytes.byteLength + suffix.byteLength;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

const slotAadV2 = (scope: VaultAadScope, name: SlotName, iterations: number, salt: string): Uint8Array<ArrayBuffer> =>
  encodeCanonicalAad([
    KEYRING_FORMAT,
    String(FORMAT_VERSION_V2),
    scope.app,
    scope.env,
    scope.vaultId,
    scope.generation,
    name,
    "PBKDF2-SHA256",
    String(iterations),
    salt,
  ]);

const envelopeAadV2 = (scope: VaultAadScope, context: string, revision: string): Uint8Array<ArrayBuffer> =>
  encodeCanonicalAad([
    ENVELOPE_FORMAT,
    String(FORMAT_VERSION_V2),
    scope.app,
    scope.env,
    scope.vaultId,
    scope.generation,
    context,
    revision,
  ]);

/** リモート新規合言葉の強度検査（前後空白除去後 15 文字以上・連続空白水増し/弱語句/低多様性を拒否）。 */
export function isStrongRemotePassphrase(passphrase: string): boolean {
  const normalized = passphrase.normalize("NFKC");
  const trimmed = normalized.trim();
  const collapsed = trimmed.replace(/\s+/gu, " ");
  const len = countCharacters(collapsed);
  if (trimmed === "" || len < MIN_REMOTE_PASSPHRASE_LENGTH || countCharacters(normalized) > MAX_PASSPHRASE_LENGTH) {
    return false;
  }
  const compactAlphaNum = trimmed.toLowerCase().replace(/[^a-z0-9]/gu, "");
  for (const fragment of WEAK_PASSPHRASE_FRAGMENTS) {
    if (compactAlphaNum.includes(fragment)) {
      return false;
    }
  }
  const uniqueChars = new Set(Array.from(trimmed.replace(/\s+/gu, ""))).size;
  return uniqueChars >= 8;
}

function parseSlotV2Strict(value: unknown): ParsedSlot | undefined {
  const parsed = parseSlot(value);
  if (parsed === undefined || parsed.iterations !== PBKDF2_ITERATIONS) {
    return undefined;
  }
  return parsed;
}

async function sealSlotV2(
  subtle: SubtleCrypto,
  scope: VaultAadScope,
  name: SlotName,
  secret: Uint8Array<ArrayBuffer>,
  rawDataKey: Uint8Array<ArrayBuffer>,
): Promise<KeySlot> {
  const saltBytes = randomBytes(SALT_BYTES);
  const ivBytes = randomBytes(IV_BYTES);
  const salt = toBase64Url(saltBytes);
  const keyFromSecret = await deriveKeyFromSecret(subtle, secret, saltBytes, PBKDF2_ITERATIONS);
  const wrapped = await subtle.encrypt(
    { name: "AES-GCM", iv: ivBytes, additionalData: slotAadV2(scope, name, PBKDF2_ITERATIONS, salt) },
    keyFromSecret,
    rawDataKey,
  );
  return { kdf: "PBKDF2-SHA256", iterations: PBKDF2_ITERATIONS, salt, iv: toBase64Url(ivBytes), wrappedKey: toBase64Url(new Uint8Array(wrapped)) };
}

async function openSlotV2(
  subtle: SubtleCrypto,
  scope: VaultAadScope,
  name: SlotName,
  slot: ParsedSlot,
  secret: Uint8Array<ArrayBuffer>,
): Promise<CryptoKey | undefined> {
  let raw: Uint8Array<ArrayBuffer>;
  try {
    const keyFromSecret = await deriveKeyFromSecret(subtle, secret, slot.saltBytes, slot.iterations);
    raw = new Uint8Array(
      await subtle.decrypt(
        { name: "AES-GCM", iv: slot.ivBytes, additionalData: slotAadV2(scope, name, slot.iterations, slot.salt) },
        keyFromSecret,
        slot.wrappedBytes,
      ),
    );
  } catch {
    return undefined;
  }
  try {
    return await importDataKey(subtle, raw);
  } finally {
    raw.fill(0);
  }
}

export async function createKeyringV2(passphrase: string, scope: VaultAadScope): Promise<Result<CreatedKeyringV2, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isValidScope(scope)) {
    return err("scope_mismatch");
  }
  if (!isStrongRemotePassphrase(passphrase)) {
    return err("weak_passphrase");
  }
  const normalized = passphrase.normalize("NFKC");
  const rawDataKey = randomBytes(DATA_KEY_BYTES);
  const recoverySecret = randomBytes(RECOVERY_SECRET_BYTES);
  try {
    const recoveryKey = formatRecoveryKey(recoverySecret, await recoveryCheck(subtle, recoverySecret));
    const keyring: KeyringV2 = {
      format: KEYRING_FORMAT,
      version: FORMAT_VERSION_V2,
      app: scope.app,
      env: scope.env,
      vaultId: scope.vaultId,
      generation: scope.generation,
      passphrase: await sealSlotV2(subtle, scope, "passphrase", encoder.encode(normalized), rawDataKey),
      recovery: await sealSlotV2(subtle, scope, "recovery", recoverySecret, rawDataKey),
    };
    return ok({ keyring, recoveryKey, dataKey: await importDataKey(subtle, rawDataKey) });
  } catch {
    return err("encrypt_failed");
  } finally {
    rawDataKey.fill(0);
    recoverySecret.fill(0);
  }
}

export async function unlockKeyringV2(
  keyring: unknown,
  secret: UnlockSecret,
  expectedScope: VaultAadScope,
): Promise<Result<CryptoKey, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isValidScope(expectedScope)) {
    return err("scope_mismatch");
  }
  if (!isRecord(keyring) || keyring.format !== KEYRING_FORMAT) {
    return err("invalid_keyring");
  }
  if (keyring.version !== FORMAT_VERSION_V2) {
    return err(typeof keyring.version === "number" ? "unsupported_version" : "invalid_keyring");
  }
  if (
    keyring.app !== expectedScope.app ||
    keyring.env !== expectedScope.env ||
    keyring.vaultId !== expectedScope.vaultId ||
    keyring.generation !== expectedScope.generation
  ) {
    return err("scope_mismatch");
  }
  // 異常反復回数・不正スロットは KDF 実行前に即時拒否する
  const passphraseSlot = parseSlotV2Strict(keyring.passphrase);
  const recoverySlot = parseSlotV2Strict(keyring.recovery);
  if (passphraseSlot === undefined || recoverySlot === undefined) {
    return err("invalid_keyring");
  }
  if (secret.kind === "passphrase") {
    const key = await openSlotV2(subtle, expectedScope, "passphrase", passphraseSlot, encoder.encode(secret.passphrase.normalize("NFKC")));
    return key === undefined ? err("wrong_secret") : ok(key);
  }
  const recoverySecret = await parseRecoveryKey(subtle, secret.recoveryKey);
  if (recoverySecret === undefined) {
    return err("invalid_recovery_key");
  }
  try {
    const key = await openSlotV2(subtle, expectedScope, "recovery", recoverySlot, recoverySecret);
    return key === undefined ? err("wrong_secret") : ok(key);
  } finally {
    recoverySecret.fill(0);
  }
}

export async function encryptJsonV2(
  dataKey: CryptoKey,
  value: unknown,
  params: { readonly scope: VaultAadScope; readonly context: string; readonly revision: string },
): Promise<Result<EncryptedEnvelopeV2, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isValidScope(params.scope)) {
    return err("scope_mismatch");
  }
  if (!isContextLabel(params.context)) {
    return err("invalid_context");
  }
  if (!isValidV2Revision(params.revision)) {
    return err("revision_mismatch");
  }
  let text: unknown;
  try {
    text = JSON.stringify(value);
  } catch {
    return err("not_serializable");
  }
  if (typeof text !== "string") {
    return err("not_serializable");
  }
  const ivBytes = randomBytes(IV_BYTES);
  let sealed: ArrayBuffer;
  try {
    sealed = await subtle.encrypt(
      { name: "AES-GCM", iv: ivBytes, additionalData: envelopeAadV2(params.scope, params.context, params.revision) },
      dataKey,
      encoder.encode(text),
    );
  } catch {
    return err("encrypt_failed");
  }
  return ok({
    format: ENVELOPE_FORMAT,
    version: FORMAT_VERSION_V2,
    app: params.scope.app,
    env: params.scope.env,
    vaultId: params.scope.vaultId,
    generation: params.scope.generation,
    context: params.context,
    revision: params.revision,
    iv: toBase64Url(ivBytes),
    ciphertext: toBase64Url(new Uint8Array(sealed)),
  });
}

export async function decryptJsonV2(
  dataKey: CryptoKey,
  envelope: unknown,
  expected: { readonly scope: VaultAadScope; readonly context: string; readonly revision: string },
): Promise<Result<unknown, CryptoFailure>> {
  const subtle = getSubtle();
  if (subtle === undefined) {
    return err("crypto_unavailable");
  }
  if (!isValidScope(expected.scope)) {
    return err("scope_mismatch");
  }
  if (!isContextLabel(expected.context)) {
    return err("invalid_context");
  }
  if (!isValidV2Revision(expected.revision)) {
    return err("revision_mismatch");
  }
  if (!isRecord(envelope) || envelope.format !== ENVELOPE_FORMAT) {
    return err("invalid_envelope");
  }
  if (envelope.version !== FORMAT_VERSION_V2) {
    return err(typeof envelope.version === "number" ? "unsupported_version" : "invalid_envelope");
  }
  if (
    envelope.app !== expected.scope.app ||
    envelope.env !== expected.scope.env ||
    envelope.vaultId !== expected.scope.vaultId ||
    envelope.generation !== expected.scope.generation
  ) {
    return err("scope_mismatch");
  }
  if (envelope.context !== expected.context) {
    return err("context_mismatch");
  }
  if (envelope.revision !== expected.revision) {
    return err("revision_mismatch");
  }
  const { iv, ciphertext } = envelope;
  if (typeof iv !== "string" || typeof ciphertext !== "string") {
    return err("invalid_envelope");
  }
  const ivBytes = fromBase64Url(iv);
  const cipherBytes = fromBase64Url(ciphertext);
  if (ivBytes?.length !== IV_BYTES || cipherBytes === undefined || cipherBytes.length < GCM_TAG_BYTES) {
    return err("invalid_envelope");
  }
  let plain: ArrayBuffer;
  try {
    plain = await subtle.decrypt(
      { name: "AES-GCM", iv: ivBytes, additionalData: envelopeAadV2(expected.scope, expected.context, expected.revision) },
      dataKey,
      cipherBytes,
    );
  } catch {
    return err("decrypt_failed");
  }
  try {
    return ok(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(plain)) as unknown);
  } catch {
    return err("decrypt_failed");
  }
}

/**
 * 端末内での v1 → v2 安全移行（復号 → スキーマ検証 → 新 v2 暗号化 → ラウンドトリップ復号検証）。
 * 元の v1 データやローカル原本は一切削除しない。
 */
export async function migrateV1ToV2InDevice<T>(params: {
  readonly v1Keyring: Keyring;
  readonly v1Envelope: EncryptedEnvelope;
  readonly v1Secret: UnlockSecret;
  readonly v1Context: string;
  readonly newPassphrase: string;
  readonly targetScope: VaultAadScope;
  readonly targetContext: string;
  readonly parseSnapshot: (raw: unknown) => T | undefined;
}): Promise<Result<CreatedKeyringV2 & { readonly envelope: EncryptedEnvelopeV2; readonly verifiedSnapshot: T }, CryptoFailure | "corrupt_snapshot">> {
  const v1Key = await unlockKeyring(params.v1Keyring, params.v1Secret);
  if (!v1Key.ok) {
    return v1Key;
  }
  const opened = await decryptJson(v1Key.value, params.v1Envelope, params.v1Context);
  if (!opened.ok) {
    return opened;
  }
  const snapshot = params.parseSnapshot(opened.value);
  if (snapshot === undefined) {
    return err("corrupt_snapshot");
  }
  const created = await createKeyringV2(params.newPassphrase, params.targetScope);
  if (!created.ok) {
    return created;
  }
  const sealed = await encryptJsonV2(created.value.dataKey, snapshot, {
    scope: params.targetScope,
    context: params.targetContext,
    revision: "1",
  });
  if (!sealed.ok) {
    return sealed;
  }
  const roundtrip = await decryptJsonV2(created.value.dataKey, sealed.value, {
    scope: params.targetScope,
    context: params.targetContext,
    revision: "1",
  });
  if (!roundtrip.ok) {
    return roundtrip;
  }
  const verified = params.parseSnapshot(roundtrip.value);
  if (verified === undefined) {
    return err("corrupt_snapshot");
  }
  return ok({ ...created.value, envelope: sealed.value, verifiedSnapshot: verified });
}

/** 別 Origin 移行・安全なオフライン退避用の暗号化エクスポート（平文 JSON 書き出しと厳密分離）。 */
export async function createEncryptedExportBundle(params: {
  readonly passphrase: string;
  readonly payload: unknown;
  readonly exportedAtIso?: string;
}): Promise<Result<{ readonly bundle: EncryptedExportBundle; readonly recoveryKey: string }, CryptoFailure>> {
  const scope: VaultAadScope = {
    app: "resilience-atelier",
    env: "portable-export",
    vaultId: crypto.randomUUID(),
    generation: crypto.randomUUID(),
  };
  const created = await createKeyringV2(params.passphrase, scope);
  if (!created.ok) {
    return created;
  }
  const sealed = await encryptJsonV2(created.value.dataKey, params.payload, {
    scope,
    context: ENCRYPTED_EXPORT_CONTEXT,
    revision: "1",
  });
  if (!sealed.ok) {
    return sealed;
  }
  return ok({
    bundle: {
      format: ENCRYPTED_EXPORT_FORMAT,
      version: FORMAT_VERSION_V2,
      scope,
      keyring: created.value.keyring,
      envelope: sealed.value,
      exportedAt: params.exportedAtIso ?? new Date().toISOString(),
    },
    recoveryKey: created.value.recoveryKey,
  });
}

export async function openEncryptedExportBundle<T>(params: {
  readonly rawBundle: unknown;
  readonly secret: UnlockSecret;
  readonly parseSnapshot: (raw: unknown) => T | undefined;
}): Promise<Result<T, CryptoFailure | "corrupt_snapshot">> {
  const raw = params.rawBundle;
  if (!isRecord(raw) || raw.format !== ENCRYPTED_EXPORT_FORMAT) {
    return err("invalid_envelope");
  }
  if (raw.version !== FORMAT_VERSION_V2) {
    return err(typeof raw.version === "number" ? "unsupported_version" : "invalid_envelope");
  }
  const scopeRaw = raw.scope;
  if (
    !isRecord(scopeRaw) ||
    scopeRaw.app !== "resilience-atelier" ||
    scopeRaw.env !== "portable-export" ||
    typeof scopeRaw.vaultId !== "string" ||
    typeof scopeRaw.generation !== "string"
  ) {
    return err("scope_mismatch");
  }
  const scope: VaultAadScope = {
    app: scopeRaw.app,
    env: scopeRaw.env,
    vaultId: scopeRaw.vaultId,
    generation: scopeRaw.generation,
  };
  const unlocked = await unlockKeyringV2(raw.keyring, params.secret, scope);
  if (!unlocked.ok) {
    return unlocked;
  }
  const opened = await decryptJsonV2(unlocked.value, raw.envelope, {
    scope,
    context: ENCRYPTED_EXPORT_CONTEXT,
    revision: "1",
  });
  if (!opened.ok) {
    return opened;
  }
  const parsed = params.parseSnapshot(opened.value);
  return parsed === undefined ? err("corrupt_snapshot") : ok(parsed);
}


// Task 6: the adapters keep browser-only features (encryption, storage, links, notifications, media)
// behind small interfaces that a Capacitor build can swap out later. The UI never calls those browser APIs directly.
import { IDBFactory } from "fake-indexeddb";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  createKeyring,
  decryptJson,
  encryptJson,
  isStrongRemotePassphrase,
  isUsablePassphrase,
  MIN_PASSPHRASE_LENGTH,
  MIN_REMOTE_PASSPHRASE_LENGTH,
  PBKDF2_ITERATIONS,
  unlockKeyring,
  type CreatedKeyring,
  type UnlockSecret,
} from "../../src/adapters/cryptoAdapter.ts";
import { externalLinkProps, requestPrint, sisterAppHref, telHref } from "../../src/adapters/externalLinkAdapter.ts";
import { applyPlaybackPlan, detectReducedMotion, planPlayback, REDUCED_MOTION_QUERY, watchReducedMotion } from "../../src/adapters/mediaAdapter.ts";
import {
  createNotificationAdapter,
  DEFAULT_NOTIFICATION_SETTINGS,
  UNSUPPORTED_NOTIFICATION_PLATFORM,
  type NotificationPlatform,
} from "../../src/adapters/notificationAdapter.ts";
import { createIndexedDbStorage } from "../../src/adapters/storageAdapter.ts";
import type { SisterAppRegistryEntry } from "../../src/shared/ontology.ts";
import type { Result } from "../../src/shared/result.ts";

const unwrap = <T, E>(result: Result<T, E>): T => {
  if (!result.ok) {
    throw new Error(`expected ok, got ${String(result.error)}`);
  }
  return result.value;
};

/** Changes one character in the middle of a base64url string, so the decoded bytes really change. */
const flip = (text: string): string => {
  const index = Math.floor(text.length / 2);
  return `${text.slice(0, index)}${text[index] === "A" ? "B" : "A"}${text.slice(index + 1)}`;
};

describe("cryptoAdapter (PBKDF2-SHA256 key derivation + AES-GCM-256, on the device)", () => {
  const passphrase = "森の小道をゆっくり歩く 2026";
  const context = "patient/personal-resources";
  const sample = {
    title: "駅裏の静かなベンチ",
    kind: "place",
    tags: ["静か", "ひとり"],
    updatedAt: 1764547200000,
    note: null,
    nested: { ok: true },
  };
  let created: CreatedKeyring;
  let other: CreatedKeyring;

  beforeAll(async () => {
    created = unwrap(await createKeyring(passphrase));
    other = unwrap(await createKeyring("別の人が決めた長い合言葉 1234"));
  });

  it("round-trips any JSON value", async () => {
    const envelope = unwrap(await encryptJson(created.dataKey, sample, context));
    expect(unwrap(await decryptJson(created.dataKey, envelope, context))).toEqual(sample);
    for (const value of ["一文だけ", 42, [1, "二"], null, true]) {
      const sealed = unwrap(await encryptJson(created.dataKey, value, "patient/pocket"));
      expect(unwrap(await decryptJson(created.dataKey, sealed, "patient/pocket"))).toEqual(value);
    }
  });

  it("uses a fresh random IV for every encryption and keeps no plaintext in the envelope", async () => {
    const first = unwrap(await encryptJson(created.dataKey, sample, context));
    const second = unwrap(await encryptJson(created.dataKey, sample, context));
    expect(first.iv).not.toBe(second.iv);
    expect(first.ciphertext).not.toBe(second.ciphertext);
    expect([first.format, first.version, first.context]).toEqual(["atelier-e2e", 1, context]);
    expect(JSON.stringify(first)).not.toContain("ベンチ");
  });

  it("stores a keyring with random salts and the agreed iterations, and no secret in it", () => {
    const { keyring, recoveryKey } = created;
    expect([keyring.format, keyring.version]).toEqual(["atelier-keyring", 1]);
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(600_000);
    for (const slot of [keyring.passphrase, keyring.recovery]) {
      expect([slot.kdf, slot.iterations]).toEqual(["PBKDF2-SHA256", PBKDF2_ITERATIONS]);
    }
    expect(keyring.passphrase.salt).not.toBe(keyring.recovery.salt);
    expect(other.keyring.passphrase.salt).not.toBe(keyring.passphrase.salt);
    const stored = JSON.stringify(keyring);
    expect(stored).not.toContain(passphrase);
    expect(stored).not.toContain(recoveryKey.replaceAll("-", ""));
  });

  it("gives a recovery key that is easy to copy onto paper (8 groups of 5, no I, L, O or U)", () => {
    expect(created.recoveryKey).toMatch(/^[0-9A-HJKMNP-TV-Z]{5}(?:-[0-9A-HJKMNP-TV-Z]{5}){7}$/u);
    expect(created.recoveryKey).not.toBe(other.recoveryKey);
  });

  it("unlocks with the passphrase or the recovery key, even when typed loosely", async () => {
    const envelope = unwrap(await encryptJson(created.dataKey, sample, context));
    const secrets: UnlockSecret[] = [
      { kind: "passphrase", passphrase },
      { kind: "passphrase", passphrase: "森の小道をゆっくり歩く　２０２６" },
      { kind: "recoveryKey", recoveryKey: created.recoveryKey },
      { kind: "recoveryKey", recoveryKey: created.recoveryKey.toLowerCase().replaceAll("-", " ") },
      { kind: "recoveryKey", recoveryKey: created.recoveryKey.replaceAll("0", "O").replaceAll("1", "l") },
    ];
    for (const secret of secrets) {
      const key = unwrap(await unlockKeyring(created.keyring, secret));
      expect(unwrap(await decryptJson(key, envelope, context))).toEqual(sample);
    }
  });

  it("refuses a wrong passphrase or recovery key, and tells a typo apart from a wrong key", async () => {
    const typo = (key: string): string => `${key.slice(0, 6)}${key[6] === "7" ? "8" : "7"}${key.slice(7)}`;
    const cases: [UnlockSecret, string][] = [
      [{ kind: "passphrase", passphrase: "森の小道をゆっくり歩く 2025" }, "wrong_secret"],
      [{ kind: "passphrase", passphrase: "" }, "wrong_secret"],
      [{ kind: "recoveryKey", recoveryKey: other.recoveryKey }, "wrong_secret"],
      [{ kind: "recoveryKey", recoveryKey: typo(created.recoveryKey) }, "invalid_recovery_key"],
      [{ kind: "recoveryKey", recoveryKey: "hello" }, "invalid_recovery_key"],
    ];
    for (const [secret, failure] of cases) {
      expect(await unlockKeyring(created.keyring, secret), JSON.stringify(secret)).toEqual({ ok: false, error: failure });
    }
  });

  it("detects a tampered ciphertext or IV, a relabelled envelope and another person's key", async () => {
    const envelope = unwrap(await encryptJson(created.dataKey, sample, context));
    expect(await decryptJson(created.dataKey, { ...envelope, ciphertext: flip(envelope.ciphertext) }, context)).toEqual({
      ok: false,
      error: "decrypt_failed",
    });
    expect(await decryptJson(created.dataKey, { ...envelope, iv: flip(envelope.iv) }, context)).toEqual({ ok: false, error: "decrypt_failed" });
    expect(await decryptJson(created.dataKey, envelope, "patient/pocket")).toEqual({ ok: false, error: "context_mismatch" });
    expect(await decryptJson(created.dataKey, { ...envelope, context: "patient/pocket" }, "patient/pocket")).toEqual({
      ok: false,
      error: "decrypt_failed",
    });
    expect(await decryptJson(other.dataKey, envelope, context)).toEqual({ ok: false, error: "decrypt_failed" });
  });

  it("detects a tampered keyring", async () => {
    const { keyring } = created;
    const tamperedKey = { ...keyring, passphrase: { ...keyring.passphrase, wrappedKey: flip(keyring.passphrase.wrappedKey) } };
    const swappedSalt = { ...keyring, passphrase: { ...keyring.passphrase, salt: keyring.recovery.salt } };
    for (const tampered of [tamperedKey, swappedSalt]) {
      expect(await unlockKeyring(tampered, { kind: "passphrase", passphrase })).toEqual({ ok: false, error: "wrong_secret" });
    }
  });

  it("refuses a malformed keyring before doing any work", async () => {
    const { keyring } = created;
    const secret: UnlockSecret = { kind: "passphrase", passphrase };
    const malformed: [unknown, string][] = [
      [null, "invalid_keyring"],
      [{ ...keyring, format: "other" }, "invalid_keyring"],
      [{ ...keyring, version: 2 }, "unsupported_version"],
      [{ ...keyring, passphrase: { ...keyring.passphrase, iterations: 1_000 } }, "invalid_keyring"],
      [{ ...keyring, passphrase: { ...keyring.passphrase, iterations: 1_000_000_000 } }, "invalid_keyring"],
      [{ ...keyring, passphrase: { ...keyring.passphrase, salt: "not base64url!" } }, "invalid_keyring"],
      [{ format: keyring.format, version: keyring.version, passphrase: keyring.passphrase }, "invalid_keyring"],
    ];
    for (const [value, failure] of malformed) {
      expect(await unlockKeyring(value, secret)).toEqual({ ok: false, error: failure });
    }
  });

  it("refuses a malformed envelope", async () => {
    const envelope = unwrap(await encryptJson(created.dataKey, sample, context));
    const malformed: [unknown, string][] = [
      [null, "invalid_envelope"],
      [{}, "invalid_envelope"],
      [{ ...envelope, format: "plain" }, "invalid_envelope"],
      [{ ...envelope, iv: "AAAA" }, "invalid_envelope"],
      [{ ...envelope, ciphertext: "" }, "invalid_envelope"],
      [{ ...envelope, version: 2 }, "unsupported_version"],
    ];
    for (const [value, failure] of malformed) {
      expect(await decryptJson(created.dataKey, value, context)).toEqual({ ok: false, error: failure });
    }
  });

  it("refuses a weak passphrase, a value that is not JSON and a context that is not a fixed label", async () => {
    expect(await createKeyring("short")).toEqual({ ok: false, error: "weak_passphrase" });
    expect(await createKeyring("１２３４５６７")).toEqual({ ok: false, error: "weak_passphrase" });
    // 7 family emoji are 7 characters to a person (35 code points to a computer): still too short.
    expect(await createKeyring("👨‍👩‍👧".repeat(7))).toEqual({ ok: false, error: "weak_passphrase" });
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    for (const value of [undefined, 10n, circular, () => 1]) {
      expect(await encryptJson(created.dataKey, value, context)).toEqual({ ok: false, error: "not_serializable" });
    }
    for (const label of ["", "Patient Notes", "patient/", "../patient"]) {
      expect(await encryptJson(created.dataKey, 1, label)).toEqual({ ok: false, error: "invalid_context" });
    }
  });

  // C-4: 同期（試作）の合言葉は 8 文字で通り、数字 8 桁も通っていた。暗号化した控え（15 文字以上）と同じ決まりにそろえた
  it("uses one rule for every new passphrase: 15 characters or more, no common words, not a short repeat", async () => {
    expect(MIN_PASSPHRASE_LENGTH).toBe(15);
    expect(MIN_REMOTE_PASSPHRASE_LENGTH).toBe(MIN_PASSPHRASE_LENGTH);
    for (const weak of ["12345678", "quiet-pass-01", "森の小道を歩く 2026", "abcdefghijk-123456", "my-atelier-notes-2026"]) {
      expect(isUsablePassphrase(weak), weak).toBe(false);
      expect(await createKeyring(weak), weak).toEqual({ ok: false, error: "weak_passphrase" });
    }
    for (const sample of ["12345678", "first-quiet-pass-01", "森の小道をゆっくり歩く 2026", "aaaaaaaaaaaaaaaa"]) {
      expect(isUsablePassphrase(sample), sample).toBe(isStrongRemotePassphrase(sample));
    }
    expect(isUsablePassphrase("first-quiet-pass-01")).toBe(true);
  });

  it("refuses whitespace-only, padded, repetitive, or excessively long passphrases and wraps subtle.encrypt failures as Err", async () => {
    expect(await createKeyring("        ")).toEqual({ ok: false, error: "weak_passphrase" });
    expect(await createKeyring("       a")).toEqual({ ok: false, error: "weak_passphrase" });
    expect(await createKeyring("aaaaaaaa")).toEqual({ ok: false, error: "weak_passphrase" });
    expect(await createKeyring("あ".repeat(1025))).toEqual({ ok: false, error: "weak_passphrase" });
    const decryptOnlyKey = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["decrypt"]);
    expect(await encryptJson(decryptOnlyKey, { ok: true }, context)).toEqual({ ok: false, error: "encrypt_failed" });
  });

  it("answers crypto_unavailable where the browser offers no Web Crypto (for example, a page not served over https)", async () => {
    vi.stubGlobal("crypto", { getRandomValues: <T extends ArrayBufferView>(array: T): T => array });
    try {
      expect(await createKeyring(passphrase)).toEqual({ ok: false, error: "crypto_unavailable" });
      expect(await unlockKeyring(created.keyring, { kind: "passphrase", passphrase })).toEqual({ ok: false, error: "crypto_unavailable" });
      expect(await encryptJson(created.dataKey, 1, context)).toEqual({ ok: false, error: "crypto_unavailable" });
      expect(await decryptJson(created.dataKey, {}, context)).toEqual({ ok: false, error: "crypto_unavailable" });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("storageAdapter (IndexedDB on the device)", () => {
  const ok = { ok: true, value: undefined };
  const unavailable = { ok: false, error: "unavailable" };

  it("saves, reads, lists, deletes one entry and deletes everything", async () => {
    const storage = createIndexedDbStorage({ namespace: "patient-pocket", indexedDB: new IDBFactory() });
    expect(await storage.get("missing")).toEqual(ok);
    expect(await storage.set("bench", { title: "駅裏の静かなベンチ" })).toEqual(ok);
    expect(await storage.set("song", { title: "好きな曲の一番だけ" })).toEqual(ok);
    expect(await storage.get("bench")).toEqual({ ok: true, value: { title: "駅裏の静かなベンチ" } });
    expect(await storage.keys()).toEqual({ ok: true, value: ["bench", "song"] });
    expect(await storage.remove("bench")).toEqual(ok);
    expect(await storage.get("bench")).toEqual(ok);
    expect(await storage.keys()).toEqual({ ok: true, value: ["song"] });
    expect(await storage.clear()).toEqual(ok);
    expect(await storage.keys()).toEqual({ ok: true, value: [] });
    storage.close();
  });

  it("keeps data when reopened on the same device, and keeps namespaces apart", async () => {
    const factory = new IDBFactory();
    const first = createIndexedDbStorage({ namespace: "patient-pocket", indexedDB: factory });
    expect(await first.set("a", 1)).toEqual(ok);
    first.close();
    const reopened = createIndexedDbStorage({ namespace: "patient-pocket", indexedDB: factory });
    expect(await reopened.get("a")).toEqual({ ok: true, value: 1 });
    const elsewhere = createIndexedDbStorage({ namespace: "clinician-study", indexedDB: factory });
    expect(await elsewhere.get("a")).toEqual(ok);
  });

  it("answers unavailable instead of crashing where nothing can be saved", async () => {
    const refusing = {
      open: () => {
        throw new DOMException("storage is disabled", "SecurityError");
      },
    } as unknown as IDBFactory;
    for (const storage of [
      createIndexedDbStorage({ namespace: "patient-pocket", indexedDB: null }),
      createIndexedDbStorage({ namespace: "patient-pocket" }),
      createIndexedDbStorage({ namespace: "patient-pocket", indexedDB: refusing }),
    ]) {
      expect(await storage.get("a")).toEqual(unavailable);
      expect(await storage.set("a", 1)).toEqual(unavailable);
      expect(await storage.remove("a")).toEqual(unavailable);
      expect(await storage.clear()).toEqual(unavailable);
      expect(await storage.keys()).toEqual(unavailable);
    }
  });

  it("reports a value that cannot be stored as failed, without crashing", async () => {
    const storage = createIndexedDbStorage({ namespace: "patient-pocket", indexedDB: new IDBFactory() });
    expect(await storage.set("fn", () => 1)).toEqual({ ok: false, error: "failed" });
    expect(await storage.keys()).toEqual({ ok: true, value: [] });
  });

  it("reconnects automatically when the browser closes an idle IndexedDB connection unexpectedly", async () => {
    const real = new IDBFactory();
    let lastDb: IDBDatabase | undefined;
    const spyingFactory = {
      open: (name: string, version?: number) => {
        const req = real.open(name, version);
        req.addEventListener("success", () => {
          lastDb = req.result;
        });
        return req;
      },
    } as unknown as IDBFactory;
    const storage = createIndexedDbStorage({ namespace: "safari-close-test", indexedDB: spyingFactory });
    expect(await storage.set("k", "v")).toEqual(ok);
    expect(lastDb).toBeDefined();
    // Simulate OS closing the connection (Safari/iOS WebKit behaviour).
    lastDb?.close();
    lastDb?.onclose?.(new Event("close"));
    expect(await storage.get("k")).toEqual({ ok: true, value: "v" });
    storage.close();
  });
});

describe("externalLinkAdapter", () => {
  it.each([
    ["119", "tel:119"],
    ["１１０", "tel:110"],
    ["0120-279-338", "tel:0120279338"],
    ["0120ー279ー338", "tel:0120279338"],
    ["03 (1234) 5678", "tel:0312345678"],
    ["+81-3-1234-5678", "tel:+81312345678"],
    ["＃７１１９", "tel:%237119"],
  ])("turns %s into a safe tel: link", (input, href) => {
    expect(telHref(input)).toEqual({ ok: true, value: href });
  });

  it.each(["", "abc", "119;ext=1", "*#06#", "110,1", "11", "1234567890123456", "javascript:alert(1)", "#71190", "tel:119", "１１９番"])(
    "refuses 「%s」 as a phone number",
    (input) => {
      expect(telHref(input)).toEqual({ ok: false, error: "invalid_number" });
    },
  );

  const sleepAtelier: SisterAppRegistryEntry = {
    appId: "sleep-atelier",
    displayName: "Sleep アトリエ",
    targetAudience: "both",
    description: "テスト用",
    boundaryNotice: "別の独立アプリを開きます。入力内容や個人記録は引き継がれません。",
    topics: [{ topicSlug: "sleep-rhythm", label: "睡眠と生活リズム" }],
  };

  it("keeps a sister app that is not live as a label only", () => {
    expect(sisterAppHref(sleepAtelier, "sleep-rhythm")).toEqual({ ok: false, error: "not_live" });
  });

  it("builds a deep link that carries only from=atelier and the fixed topic", () => {
    expect(sisterAppHref({ ...sleepAtelier, launchUrl: "https://sleep.example/app/" }, "sleep-rhythm")).toEqual({
      ok: true,
      value: "https://sleep.example/app/?from=atelier&topic=sleep-rhythm",
    });
  });

  it.each([
    ["an unregistered topic", "https://sleep.example/", "insomnia", "unknown_topic"],
    ["a topic that smuggles a value", "https://sleep.example/", "sleep-rhythm&user=42", "unknown_topic"],
    ["a base address with a query", "https://sleep.example/?user=42", "sleep-rhythm", "unsafe_base_url"],
    ["an http base address", "http://sleep.example/", "sleep-rhythm", "unsafe_base_url"],
    ["a base address with a fragment", "https://sleep.example/#me", "sleep-rhythm", "unsafe_base_url"],
  ])("refuses %s", (_label, launchUrl, topicSlug, failure) => {
    expect(sisterAppHref({ ...sleepAtelier, launchUrl }, topicSlug)).toEqual({ ok: false, error: failure });
  });

  it("opens other sites in a new tab without telling them where the person came from, and refuses non-https URLs", () => {
    const href = "https://sleep.example/app/?from=atelier&topic=sleep-rhythm";
    expect(externalLinkProps(href)).toEqual({ href, target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" });
    expect(() => externalLinkProps("javascript:alert(1)")).toThrow();
    expect(() => externalLinkProps("http://example.com/")).toThrow();
  });

  it("asks the browser to print when it can, and says so when it cannot", () => {
    const print = vi.fn();
    expect(requestPrint({ print })).toBe("requested");
    expect(print).toHaveBeenCalledTimes(1);
    expect(requestPrint({})).toBe("unavailable");
    expect(requestPrint()).toBe("unavailable");
  });
});

describe("notificationAdapter (off until the person opts in)", () => {
  const fakePlatform = (permission: "granted" | "denied" | "default") =>
    ({
      supported: true,
      requestPermission: vi.fn(() => Promise.resolve(permission)),
      scheduleDaily: vi.fn(() => Promise.resolve()),
      cancelAll: vi.fn(() => Promise.resolve()),
    }) satisfies NotificationPlatform;
  const choice = { time: "20:30", message: "今日のひと息、どうでしたか" };

  it("starts switched off and asks or schedules nothing on its own", () => {
    const platform = fakePlatform("granted");
    const adapter = createNotificationAdapter(platform);
    expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual({ enabled: false });
    expect(adapter.settings()).toEqual({ enabled: false });
    expect(platform.requestPermission).not.toHaveBeenCalled();
    expect(platform.scheduleDaily).not.toHaveBeenCalled();
  });

  it("schedules only after an explicit opt-in that the browser allows", async () => {
    const platform = fakePlatform("granted");
    const adapter = createNotificationAdapter(platform);
    expect(await adapter.optIn(choice)).toEqual({ ok: true, value: { enabled: true, reminder: choice } });
    expect(platform.scheduleDaily).toHaveBeenCalledExactlyOnceWith(choice);
    expect(adapter.settings()).toEqual({ enabled: true, reminder: choice });
  });

  it.each(["denied", "default"] as const)("stays off when permission is %s", async (permission) => {
    const platform = fakePlatform(permission);
    const adapter = createNotificationAdapter(platform);
    expect(await adapter.optIn(choice)).toEqual({ ok: false, error: "permission_denied" });
    expect(adapter.settings()).toEqual({ enabled: false });
    expect(platform.scheduleDaily).not.toHaveBeenCalled();
  });

  it("stays off where scheduling is not supported (the web build in Phase 1)", async () => {
    expect(UNSUPPORTED_NOTIFICATION_PLATFORM.supported).toBe(false);
    const adapter = createNotificationAdapter();
    expect(await adapter.optIn(choice)).toEqual({ ok: false, error: "unsupported" });
    expect(adapter.settings()).toEqual({ enabled: false });
  });

  it.each([
    [{ time: "25:00", message: choice.message }, "invalid_time"],
    [{ time: "8:30", message: choice.message }, "invalid_time"],
    [{ time: "20:30", message: " " }, "invalid_message"],
    [{ time: "20:30", message: "一行目\n二行目" }, "invalid_message"],
    [{ time: "20:30", message: "あ".repeat(61) }, "invalid_message"],
  ])("refuses an unclear choice %j without asking for permission", async (bad, failure) => {
    const platform = fakePlatform("granted");
    const adapter = createNotificationAdapter(platform);
    expect(await adapter.optIn(bad)).toEqual({ ok: false, error: failure });
    expect(platform.requestPermission).not.toHaveBeenCalled();
    expect(adapter.settings()).toEqual({ enabled: false });
  });

  it("counts the message length as people see it (60 emoji are 60 characters)", async () => {
    const adapter = createNotificationAdapter(fakePlatform("granted"));
    const message = "👍🏽".repeat(60);
    expect(await adapter.optIn({ time: "07:05", message })).toEqual({ ok: true, value: { enabled: true, reminder: { time: "07:05", message } } });
  });

  it("switches off in one step and cancels what was scheduled", async () => {
    const platform = fakePlatform("granted");
    const adapter = createNotificationAdapter(platform);
    unwrap(await adapter.optIn(choice));
    expect(await adapter.optOut()).toEqual({ enabled: false });
    expect(platform.cancelAll).toHaveBeenCalledTimes(1);
    expect(adapter.settings()).toEqual({ enabled: false });
  });
});

describe("mediaAdapter (motion and sound only when the person wants them)", () => {
  const mediaQuery = (matches: boolean) => {
    const listeners = new Set<(event: { readonly matches: boolean }) => void>();
    return {
      matches,
      listeners,
      addEventListener: (_type: "change", listener: (event: { readonly matches: boolean }) => void) => {
        listeners.add(listener);
      },
      removeEventListener: (_type: "change", listener: (event: { readonly matches: boolean }) => void) => {
        listeners.delete(listener);
      },
      fire: (next: boolean) => {
        for (const listener of listeners) {
          listener({ matches: next });
        }
      },
    };
  };

  it("detects prefers-reduced-motion", () => {
    const asked: string[] = [];
    expect(
      detectReducedMotion((query) => {
        asked.push(query);
        return mediaQuery(true);
      }),
    ).toBe(true);
    expect(asked).toEqual([REDUCED_MOTION_QUERY]);
    expect(detectReducedMotion(() => mediaQuery(false))).toBe(false);
  });

  it("assumes reduced motion when it cannot tell (the calm side)", () => {
    expect(detectReducedMotion(null)).toBe(true);
    expect(detectReducedMotion()).toBe(true);
  });

  it("follows changes to the setting until unsubscribed", () => {
    const query = mediaQuery(false);
    const seen: boolean[] = [];
    const stop = watchReducedMotion((reduced) => seen.push(reduced), () => query);
    query.fire(true);
    stop();
    query.fire(false);
    expect(seen).toEqual([true]);
    expect(query.listeners.size).toBe(0);
  });

  it("never autoplays and stays silent until sound is switched on", () => {
    for (const kind of ["video", "audio", "animation"] as const) {
      const plan = planPlayback(kind, { reducedMotion: false });
      expect([plan.autoplay, plan.muted, plan.loop], kind).toEqual([false, true, false]);
    }
    expect(planPlayback("audio", { reducedMotion: false, soundEnabled: true }).muted).toBe(false);
    expect(planPlayback("video", { reducedMotion: false, soundEnabled: true }).autoplay).toBe(false);
    expect(planPlayback("video", { reducedMotion: false }).captions).toBe(true);
  });

  it("shows a still picture instead of an animation when motion is reduced", () => {
    expect(planPlayback("animation", { reducedMotion: true }).showStill).toBe(true);
    expect(planPlayback("animation", { reducedMotion: false }).showStill).toBe(false);
  });

  it("applies the plan to a media element", () => {
    const element = { autoplay: true, muted: false, defaultMuted: false, loop: true };
    applyPlaybackPlan(element, planPlayback("video", { reducedMotion: false }));
    expect(element).toEqual({ autoplay: false, muted: true, defaultMuted: true, loop: false });
  });
});

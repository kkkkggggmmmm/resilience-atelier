/**
 * 当事者版「オーダーメイド・スキルアップ・スタジオ」V1 α メインワークスペース
 * （spec/SPEC-patient-skill-studio.md 第 2〜6 節）。
 * - 空間 1：今すぐポケット（無入力 30 秒 Aha・If-Then・私を支えるもの・診察一行・支援先導線）
 * - 空間 2：今日のスタジオ（任意の 3 ギア・5 棚＋8 テーマ・4 メディア適材適所・条件ミックス・TIER_3 厳格隔離）
 * - 空間 3：アトリエの棚（壊れない蓄積・履歴・オプトイン通知・平文/暗号化書き出し・2 ステップ全削除・任意 E2E 同期）
 */
import { useEffect, useId, useMemo, useRef, useState, type ReactNode, type Ref } from "react";
import type { FetchLike } from "../adapters/conferenceTransport.ts";
import type { NotificationPlatform } from "../adapters/notificationAdapter.ts";
import { createPersistAdapter, type PersistAdapter } from "../adapters/persistAdapter.ts";
import { createIndexedDbStorage, type StorageAdapter } from "../adapters/storageAdapter.ts";
import { createLocalVaultSyncTransport, type SyncTransport } from "../adapters/syncAdapter.ts";
import { PATIENT_SHELF_LABELS, PATIENT_SHELVES, type PatientShelf } from "../shared/ontology.ts";
import { IconExpand, IconLeaf } from "../shell/icons.tsx";
import { SHELF_COUNTS } from "../shell/ontologyData.ts";
import type { PatientSpace, PatientStateSnapshot, StudioGear } from "./model/types.ts";
import { PATIENT_TONES } from "./patientData.ts";
import { PocketSpace } from "./pocket/PocketSpace.tsx";
import { INITIAL_PERSIST_STATUS, type PersistStatus } from "./shelf/PersistNote.tsx";
import { totalRecords } from "./shelf/ReplaceRecordsConfirm.tsx";
import { EMPTY_SHELF_SESSION_MEMORY, type ShelfSessionMemory } from "./shelf/sessionMemory.ts";
import { ShelfSpace, type ClearAllOutcome } from "./shelf/ShelfSpace.tsx";
import {
  clearPatientState,
  createEmptyPatientState,
  fingerprintPatientState,
  PATIENT_STORAGE_NAMESPACE,
  readStoredPatientState,
  recordRecoverySession,
  savePatientState,
} from "./store/patientStore.ts";
import { describeNotSaved, FAILURE_SHOWN_NEAR_ACTION, type SaveOutcome, type SaveRequestOptions } from "./store/saveOutcome.ts";
import { StudioSpace, type WelcomeRestState } from "./studio/StudioSpace.tsx";
import { evaluateWelcomeBack } from "./studio/welcomeBack.ts";
import { WelcomeBackBanner } from "./studio/WelcomeBackBanner.tsx";

export interface PatientWorkspaceProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly themeControl?: ReactNode;
  readonly onOpenSupport: () => void;
  readonly routeSpace?: PatientSpace;
  readonly routeModuleId?: string;
  readonly onRouteChange?: (space: PatientSpace, moduleId?: string) => void;
  readonly storage?: StorageAdapter;
  readonly syncTransport?: SyncTransport;
  /** 「この端末の記録を消さないで」とブラウザに頼む手続き。省略時はブラウザのもの（A-8）。 */
  readonly persistence?: PersistAdapter;
  readonly notificationPlatform?: NotificationPlatform;
  readonly now?: () => number;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
  readonly footer?: ReactNode;
}

/** 保存の直前に、別のタブが先に記録を更新していたと分かったときの知らせ（なぜ読み込み直したか）。 */
const STALE_RELOADED_NOTICE = "別のタブ（または別のウィンドウ）で記録が更新されていました。上書きせずに、最新の記録を読み込みました。";

const shelfCountLabel = (shelf: PatientShelf): string =>
  `${shelf === "care_safety" ? "相談の準備" : "工夫"} ${String(SHELF_COUNTS[shelf])} 件`;

const SPACE_TABS: readonly { readonly id: PatientSpace; readonly prefix: string; readonly suffix: string }[] = [
  { id: "pocket", prefix: "1. 今すぐ", suffix: "ポケット" },
  { id: "studio", prefix: "2. 今日の", suffix: "スタジオ" },
  { id: "shelf", prefix: "3. アトリエ", suffix: "の棚" },
];

export function PatientWorkspace({
  headingRef,
  themeControl,
  onOpenSupport,
  routeSpace,
  routeModuleId,
  onRouteChange,
  storage: providedStorage,
  syncTransport: providedSync,
  persistence: providedPersistence,
  notificationPlatform,
  now = () => Date.now(),
  reducedMotionOverride,
  rephraseEndpoint,
  rephraseFetchImpl,
  footer,
}: PatientWorkspaceProps) {
  const titleId = useId();
  const shelvesId = useId();

  const defaultStorage = useMemo(
    () => (providedStorage === undefined ? createIndexedDbStorage({ namespace: PATIENT_STORAGE_NAMESPACE }) : providedStorage),
    [providedStorage],
  );
  const syncVaultStorage = useMemo(
    () => (providedSync === undefined ? createIndexedDbStorage({ namespace: "patient-sync-preview" }) : undefined),
    [providedSync],
  );
  const syncTransport = useMemo(
    () => providedSync ?? createLocalVaultSyncTransport(syncVaultStorage ?? defaultStorage),
    [providedSync, syncVaultStorage, defaultStorage],
  );
  const persistence = useMemo(() => providedPersistence ?? createPersistAdapter(), [providedPersistence]);

  const [state, setState] = useState<PatientStateSnapshot>(() => createEmptyPatientState(now()));
  const [storageWarning, setStorageWarning] = useState("");
  const [space, setSpace] = useState<PatientSpace>(routeSpace ?? "pocket");
  // スタジオをこの回だけ決まったギアで開くとき（「すこし休む」など）の指定。タブから開くときは空で、前回のギアから始める（C-8）
  const [studioGearSeed, setStudioGearSeed] = useState<StudioGear | undefined>(undefined);
  const [studioShelfSeed, setStudioShelfSeed] = useState<PatientShelf | undefined>(undefined);
  // おかえり画面の「今日は休む」で付けた休む記録の書き込み（書き終わってから、スタジオの先頭で「記録しました」と伝える・B-12）
  const [studioWelcomeRest, setStudioWelcomeRest] = useState<WelcomeRestState | undefined>(undefined);
  const [studioModuleSeed, setStudioModuleSeed] = useState<string | undefined>(routeModuleId);
  const [studioKey, setStudioKey] = useState(0);
  const [showWelcomeBack, setShowWelcomeBack] = useState(false);
  const [clinicOpenRequestCount, setClinicOpenRequestCount] = useState(0);
  // 一度だけ出すリカバリキー・暗号化バックアップ・開いた同期は、この起動中だけメモリに置く（保存しない）。
  // 空間を移っても消えないよう、ここで持つ（B-9）。
  const [shelfMemory, setShelfMemory] = useState<ShelfSessionMemory>(EMPTY_SHELF_SESSION_MEMORY);

  const nowRef = useRef(now);
  nowRef.current = now;

  // 2 つのタブで同じ記録を開いたとき、古いタブの保存が新しい記録を黙って上書きしないようにする（A-6）。
  // - knownStoredRef：このタブが最後に端末から読んだ、または書いた記録の目印
  // - saveChainRef：読み直しと保存を 1 本の列に並べ、途中で混ざらないようにする
  // - baseGenerationRef：画面の記録を端末の最新に入れ替えたら 1 つ進め、入れ替える前の記録から作った保存は書かない
  const knownStoredRef = useRef<string | undefined>(undefined);
  const saveChainRef = useRef<Promise<void>>(Promise.resolve());
  const baseGenerationRef = useRef(0);
  const [staleNotice, setStaleNotice] = useState("");

  // 「この端末の記録を消さないで」とブラウザに頼んだ結果（A-8）。棚に出す。
  // persistAskedRef は、同じ起動中に自動で二度頼まないための印（state の更新を待たずに立てる）。
  const [persistStatus, setPersistStatus] = useState<PersistStatus>(INITIAL_PERSIST_STATUS);
  const persistAskedRef = useRef(false);

  // 外部ハッシュ・ブラウザ戻る操作と同期
  useEffect(() => {
    if (routeSpace !== undefined && routeSpace !== space) {
      setSpace(routeSpace);
      if (routeSpace !== "studio") {
        setStudioGearSeed(undefined);
      }
    }
  }, [routeSpace, space]);

  useEffect(() => {
    if (routeModuleId !== studioModuleSeed) {
      setStudioModuleSeed(routeModuleId);
    }
  }, [routeModuleId, studioModuleSeed]);

  useEffect(() => {
    let active = true;
    const loadJob = async (): Promise<void> => {
      const res = await readStoredPatientState(defaultStorage, nowRef.current());
      if (!active) {
        return;
      }
      if (!res.ok) {
        setStorageWarning("この環境では端末への自動保存ができません。ページを閉じると入力が消えるため、必要な一文は紙やメモへ控えてください。");
        return;
      }
      const loaded = res.value ?? createEmptyPatientState(nowRef.current());
      const welcome = evaluateWelcomeBack(loaded.lastVisitAt, nowRef.current());
      if (welcome.shouldShow) {
        setShowWelcomeBack(true);
      }
      const stamped: PatientStateSnapshot = { ...loaded, lastVisitAt: nowRef.current() };
      // 読み込む前の画面から作った保存は書かない（端末の記録を、空の画面で上書きしない）
      baseGenerationRef.current += 1;
      knownStoredRef.current = fingerprintPatientState(res.value);
      setState(stamped);
      const saved = await savePatientState(defaultStorage, stamped);
      if (saved.ok) {
        knownStoredRef.current = fingerprintPatientState(stamped);
      }
    };
    saveChainRef.current = saveChainRef.current.then(loadJob).catch(() => undefined);
    return () => {
      active = false;
    };
  }, [defaultStorage]);

  // いまの扱いを確かめる（たずねる画面は出ない）
  useEffect(() => {
    let active = true;
    void persistence.check().then((result) => {
      if (active) {
        setPersistStatus((prev) => ({ ...prev, state: result }));
      }
    });
    return () => {
      active = false;
    };
  }, [persistence]);

  // ほかのタブから戻ってきたら、端末の最新を読み直す（先に気づけば、上書きの食い違い自体が起きにくい）
  useEffect(() => {
    const refreshJob = async (): Promise<void> => {
      if (knownStoredRef.current === undefined) {
        return;
      }
      const latest = await readStoredPatientState(defaultStorage, nowRef.current());
      if (!latest.ok) {
        return;
      }
      const latestFingerprint = fingerprintPatientState(latest.value);
      if (latestFingerprint === knownStoredRef.current) {
        return;
      }
      knownStoredRef.current = latestFingerprint;
      baseGenerationRef.current += 1;
      setState(latest.value ?? createEmptyPatientState(nowRef.current()));
      setStaleNotice("別のタブ（または別のウィンドウ）で更新された記録を読み込みました。");
    };
    const onReturn = (): void => {
      if (document.visibilityState === "hidden") {
        return;
      }
      saveChainRef.current = saveChainRef.current.then(refreshJob).catch(() => undefined);
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
    };
  }, [defaultStorage]);

  const enqueueStorageJob = (job: () => Promise<void>): void => {
    saveChainRef.current = saveChainRef.current.then(job).catch(() => undefined);
  };

  // 消さないよう頼む。押した操作の中から呼ぶ（Firefox は、許可をたずねる画面を出すことがある）。
  const requestPersistence = (): void => {
    persistAskedRef.current = true;
    setPersistStatus((prev) => ({ ...prev, asking: true }));
    void persistence.request().then((result) => {
      setPersistStatus({ state: result, asked: true, asking: false });
    });
  };

  // 保存の列の中で、1 回分の記録を端末へ書く。書けたか、なぜ書かなかったかを返す
  const writeCommitted = async (
    stamped: PatientStateSnapshot,
    generation: number,
    options: SaveRequestOptions | undefined,
  ): Promise<SaveOutcome> => {
    if (generation !== baseGenerationRef.current) {
      // 画面を端末の最新に入れ替える前の記録から作った保存なので、書かない
      return "reloaded";
    }
    // 保存の直前に読み直す。別のタブが先に書いていたら、上書きせずに最新を読み込み、そう伝える
    const latest = await readStoredPatientState(defaultStorage, nowRef.current());
    if (latest.ok && knownStoredRef.current !== undefined) {
      const latestFingerprint = fingerprintPatientState(latest.value);
      if (latestFingerprint !== knownStoredRef.current) {
        knownStoredRef.current = latestFingerprint;
        baseGenerationRef.current += 1;
        setState(latest.value ?? createEmptyPatientState(nowRef.current()));
        // 押した場所の近くで「保存していません。もう一度」と伝える操作なら、上の知らせは、なぜ（別のタブ）だけを言う
        setStaleNotice(
          options?.failureShownNearAction === true
            ? STALE_RELOADED_NOTICE
            : `${STALE_RELOADED_NOTICE}いまの操作は保存していないので、もう一度お願いします。`,
        );
        return "reloaded";
      }
    }
    const res = await savePatientState(defaultStorage, stamped);
    if (!res.ok) {
      const outcome: SaveOutcome = res.error === "quota_exceeded" ? "storage_full" : "write_failed";
      // 押した場所の近くで伝える操作なら、ページ上の帯には同じ文を重ねない（1 回の失敗は 1 回だけ伝える）
      if (options?.failureShownNearAction !== true) {
        setStorageWarning(describeNotSaved(outcome));
      }
      return outcome;
    }
    knownStoredRef.current = fingerprintPatientState(stamped);
    setStorageWarning("");
    setStaleNotice("");
    return "saved";
  };

  // 画面の記録をすぐ変え、端末への書き込みを保存の列に並べる。
  // 返す約束（Promise）は書き込みが終わってから結果を渡すので、「控えました ✓」などはその結果を見てから出す（保存の前に「済んだ」と言わない）。
  // 書けなかったとき：添え書き failureShownNearAction のある操作は、押した場所の近くで伝える。ない操作は、ページ上の帯で伝える。
  const commitState = (next: PatientStateSnapshot, options?: SaveRequestOptions): Promise<SaveOutcome> => {
    const stamped: PatientStateSnapshot = { ...next, lastVisitAt: nowRef.current() };
    const generation = baseGenerationRef.current;
    // 記録を新しく残したとき（この起動中に一度だけ）、消さないようブラウザに頼む（A-8）。
    // 公式の勧め（web.dev）どおり、大事なものを残した操作の中で頼み、ページを開いただけでは頼まない。断られたら、この起動中は自動では頼み直さない。
    if (!persistAskedRef.current && persistStatus.state === "not_persisted" && totalRecords(stamped) > totalRecords(state)) {
      requestPersistence();
    }
    setState(stamped);
    return new Promise<SaveOutcome>((resolve) => {
      enqueueStorageJob(async () => {
        try {
          resolve(await writeCommitted(stamped, generation, options));
        } catch {
          resolve("write_failed");
        }
      });
    });
  };

  // 「端末の記録をすべて消す」：記録に加えて、この端末の中の同期用暗号化コピーも消し、開いた同期と一度だけのキーを閉じる（A-3）。
  // 消せたものだけを返し、画面はそれだけを書く。保存の列に並べ、消す前の記録から作った保存が後から書き戻さないようにする。
  const handleClearAllLocal = (): Promise<ClearAllOutcome> => {
    setShelfMemory(EMPTY_SHELF_SESSION_MEMORY);
    baseGenerationRef.current += 1;
    return new Promise<ClearAllOutcome>((resolve) => {
      enqueueStorageJob(async () => {
        try {
          const cleared = await clearPatientState(defaultStorage);
          const vaults = await syncTransport.clearLocalVaults();
          if (cleared.ok) {
            knownStoredRef.current = fingerprintPatientState(undefined);
            setState(createEmptyPatientState(nowRef.current()));
            setStaleNotice("");
          }
          resolve({ recordsCleared: cleared.ok, syncCopiesRemoved: vaults.ok ? vaults.value : undefined });
        } catch {
          resolve({ recordsCleared: false, syncCopiesRemoved: undefined });
        }
      });
    });
  };

  const scrollToTop = (): void => {
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
  };

  const selectSpace = (nextSpace: PatientSpace): void => {
    setSpace(nextSpace);
    if (nextSpace !== "studio") {
      setStudioModuleSeed(undefined);
      setStudioGearSeed(undefined);
    }
    onRouteChange?.(nextSpace, undefined);
    scrollToTop();
  };

  const openStudioWith = (gear: StudioGear, shelf?: PatientShelf, welcomeRest?: WelcomeRestState): void => {
    setStudioGearSeed(gear);
    setStudioShelfSeed(shelf);
    setStudioWelcomeRest(welcomeRest);
    setStudioModuleSeed(undefined);
    setStudioKey((k) => k + 1);
    setSpace("studio");
    onRouteChange?.("studio", undefined);
    scrollToTop();
  };

  const toneCopy = PATIENT_TONES.tones[state.preferences.tone];
  const safetyCopy = PATIENT_TONES.safetyLocked;

  return (
    <section className="page patient-studio" aria-labelledby={titleId}>
      <div className="page-head">
        <div className="page-head__row">
          <h1 id={titleId} ref={headingRef} tabIndex={-1}>
            当事者向け
          </h1>
          <div className="patient-btn-row">
            {state.clinicLine !== undefined && space === "pocket" ? (
              <button
                type="button"
                className="patient-btn patient-btn--primary clinic-top-shortcut"
                onClick={() => {
                  setClinicOpenRequestCount((c) => c + 1);
                }}
              >
                <IconExpand />
                診察で見せる
              </button>
            ) : null}
            {themeControl}
          </div>
        </div>
        {/* ページの説明と「まだ確認前」の断りは、1 行の折りたたみにまとめる（B-4：共通のかたまりは 1 か所に）。
            閉じていても「医学の確認は、まだ」は見出しの行で読める。 */}
        <details className="patient-review-disclosure">
          <summary>このページについて（医学の確認は、まだです）</summary>
          <p className="patient-review-note">{toneCopy.homeLead}</p>
          <p className="patient-review-note">
            教材・仕組みの図・場面の下書きは、どれもまだ、医学の専門家による確認（医学レビュー）と、実際に読む人での確かめを受けていません。診断や治療の代わりにはなりません。
          </p>
        </details>
      </div>

      {storageWarning !== "" ? (
        <p className="patient-error" role="alert">
          {storageWarning}
        </p>
      ) : null}

      {staleNotice !== "" ? (
        <div className="patient-status patient-status--notice stale-notice" role="status">
          <span>{staleNotice}</span>
          <button
            type="button"
            className="patient-btn"
            onClick={() => {
              setStaleNotice("");
            }}
          >
            わかりました
          </button>
        </div>
      ) : null}

      {showWelcomeBack ? (
        <WelcomeBackBanner
          safetyCopy={safetyCopy}
          onOpenPocket={() => {
            setShowWelcomeBack(false);
            selectSpace("pocket");
          }}
          onQuickView={() => {
            setShowWelcomeBack(false);
            openStudioWith("tune");
          }}
          onRest={() => {
            setShowWelcomeBack(false);
            // 押した 1 回で、休んだ記録を付ける（移った先でもう一度押さなくてよい・B-12）。
            // 「記録しました」は書き終わってから出す。途中でほかの開き方をしたら、遅れて届いた結果は使わない
            const recording = commitState(recordRecoverySession(state, "", nowRef.current()), FAILURE_SHOWN_NEAR_ACTION);
            openStudioWith("recovery", undefined, "pending");
            void recording.then((outcome) => {
              setStudioWelcomeRest((current) => (current === "pending" ? outcome : current));
            });
          }}
        />
      ) : null}

      <nav className="space-nav" aria-label="当事者スタジオの 3 空間">
        {SPACE_TABS.map((tab) => {
          const active = space === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              className={active ? "space-nav__btn is-active" : "space-nav__btn"}
              aria-current={active ? "page" : undefined}
              onClick={() => {
                selectSpace(tab.id);
              }}
            >
              {tab.prefix}
              <wbr />
              {tab.suffix}
            </button>
          );
        })}
      </nav>

      {space === "pocket" ? (
        <PocketSpace
          state={state}
          toneCopy={toneCopy}
          clinicOpenRequestCount={clinicOpenRequestCount}
          onStateChange={commitState}
          onOpenSupport={onOpenSupport}
          onQuickRest={() => {
            openStudioWith("recovery");
          }}
        />
      ) : null}

      {space === "studio" ? (
        <StudioSpace
          key={studioKey}
          state={state}
          toneCopy={toneCopy}
          safetyCopy={safetyCopy}
          {...(studioGearSeed === undefined ? {} : { initialGear: studioGearSeed })}
          {...(studioShelfSeed === undefined ? {} : { initialShelf: studioShelfSeed })}
          {...(studioWelcomeRest === undefined ? {} : { welcomeRest: studioWelcomeRest })}
          {...(studioModuleSeed === undefined ? {} : { controlledModuleId: studioModuleSeed })}
          onModuleChange={(modId) => {
            setStudioModuleSeed(modId);
            onRouteChange?.("studio", modId);
          }}
          onStateChange={commitState}
          onOpenSupport={onOpenSupport}
          {...(reducedMotionOverride === undefined ? {} : { reducedMotionOverride })}
          rephraseEndpoint={rephraseEndpoint}
          {...(rephraseFetchImpl === undefined ? {} : { rephraseFetchImpl })}
        />
      ) : null}

      {space === "shelf" ? (
        <ShelfSpace
          state={state}
          toneCopy={toneCopy}
          syncTransport={syncTransport}
          {...(notificationPlatform === undefined ? {} : { notificationPlatform })}
          onStateChange={commitState}
          onClearAllLocal={handleClearAllLocal}
          sessionMemory={shelfMemory}
          onSessionMemoryChange={setShelfMemory}
          persistStatus={persistStatus}
          onRequestPersist={requestPersistence}
        />
      ) : null}

      {/* 「5 つの棚」の一覧は、ポケットの下にだけ出す。スタジオには同じ棚の絞り込みがあり、棚の画面では重複になるため（B-4） */}
      {space === "pocket" ? (
        <section className="patient-shelves-overview" aria-labelledby={shelvesId}>
          <div className="section-head">
            <h2 id={shelvesId}>アトリエの 5 つの棚</h2>
            <p className="patient-note">目的から直接スタジオの棚を開けます（治療相談・安全計画は相談の準備専用）。</p>
          </div>
          <ul className="shelf-list shelf-list--compact" aria-labelledby={shelvesId}>
            {PATIENT_SHELVES.map((shelf) => (
              <li className="shelf" key={shelf}>
                <button
                  type="button"
                  className="shelf__button"
                  onClick={() => {
                    openStudioWith("practice", shelf);
                  }}
                >
                  <span className="shelf__name">
                    <IconLeaf className="shelf__mark" />
                    {PATIENT_SHELF_LABELS[shelf]}
                  </span>
                  <span className="shelf__count">{shelfCountLabel(shelf)}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {footer}
    </section>
  );
}

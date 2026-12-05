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
import { createIndexedDbStorage, type StorageAdapter } from "../adapters/storageAdapter.ts";
import { createLocalVaultSyncTransport, type SyncTransport } from "../adapters/syncAdapter.ts";
import { PATIENT_SHELF_LABELS, PATIENT_SHELVES, type PatientShelf } from "../shared/ontology.ts";
import { IconExpand, IconLeaf } from "../shell/icons.tsx";
import { SHELF_COUNTS } from "../shell/ontologyData.ts";
import type { PatientSpace, PatientStateSnapshot, StudioGear } from "./model/types.ts";
import { PATIENT_TONES } from "./patientData.ts";
import { PocketSpace } from "./pocket/PocketSpace.tsx";
import { ShelfSpace } from "./shelf/ShelfSpace.tsx";
import { clearPatientState, createEmptyPatientState, loadPatientState, savePatientState } from "./store/patientStore.ts";
import { StudioSpace } from "./studio/StudioSpace.tsx";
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
  readonly notificationPlatform?: NotificationPlatform;
  readonly now?: () => number;
  readonly reducedMotionOverride?: boolean;
  readonly rephraseEndpoint?: string | undefined;
  readonly rephraseFetchImpl?: FetchLike;
  readonly footer?: ReactNode;
}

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
    () => (providedStorage === undefined ? createIndexedDbStorage({ namespace: "patient-studio" }) : providedStorage),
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

  const [state, setState] = useState<PatientStateSnapshot>(() => createEmptyPatientState(now()));
  const [storageWarning, setStorageWarning] = useState("");
  const [space, setSpace] = useState<PatientSpace>(routeSpace ?? "pocket");
  const [studioGearSeed, setStudioGearSeed] = useState<StudioGear>("practice");
  const [studioShelfSeed, setStudioShelfSeed] = useState<PatientShelf | undefined>(undefined);
  const [studioModuleSeed, setStudioModuleSeed] = useState<string | undefined>(routeModuleId);
  const [studioKey, setStudioKey] = useState(0);
  const [showWelcomeBack, setShowWelcomeBack] = useState(false);
  const [clinicOpenRequestCount, setClinicOpenRequestCount] = useState(0);

  const nowRef = useRef(now);
  nowRef.current = now;

  // 外部ハッシュ・ブラウザ戻る操作と同期
  useEffect(() => {
    if (routeSpace !== undefined && routeSpace !== space) {
      setSpace(routeSpace);
    }
  }, [routeSpace, space]);

  useEffect(() => {
    if (routeModuleId !== studioModuleSeed) {
      setStudioModuleSeed(routeModuleId);
    }
  }, [routeModuleId, studioModuleSeed]);

  useEffect(() => {
    let active = true;
    void loadPatientState(defaultStorage, nowRef.current()).then((res) => {
      if (!active) {
        return;
      }
      if (!res.ok) {
        setStorageWarning("この環境では端末への自動保存ができません。ページを閉じると入力が消えるため、必要な一文は紙やメモへ控えてください。");
        return;
      }
      const loaded = res.value;
      const welcome = evaluateWelcomeBack(loaded.lastVisitAt, nowRef.current());
      if (welcome.shouldShow) {
        setShowWelcomeBack(true);
      }
      const stamped: PatientStateSnapshot = { ...loaded, lastVisitAt: nowRef.current() };
      setState(stamped);
      void savePatientState(defaultStorage, stamped);
    });
    return () => {
      active = false;
    };
  }, [defaultStorage]);

  const commitState = (next: PatientStateSnapshot): void => {
    const stamped: PatientStateSnapshot = { ...next, lastVisitAt: nowRef.current() };
    setState(stamped);
    void savePatientState(defaultStorage, stamped).then((res) => {
      if (!res.ok) {
        setStorageWarning(
          res.error === "quota_exceeded"
            ? "端末の保存容量がいっぱいのため保存できませんでした。不要な記録を整理するか書き出してください。"
            : "この環境では端末内へ保存できませんでした。必要な一文は紙やメモへ控えてください。",
        );
      } else {
        setStorageWarning("");
      }
    });
  };

  const handleClearAllLocal = async (): Promise<void> => {
    const res = await clearPatientState(defaultStorage);
    const fresh = createEmptyPatientState(nowRef.current());
    setState(fresh);
    if (!res.ok) {
      setStorageWarning("端末保存領域の初期化に失敗しました。ブラウザの設定からサイトデータ削除もお試しください。");
    }
  };

  const scrollToTop = (): void => {
    const scroller = document.scrollingElement ?? document.documentElement;
    scroller.scrollTop = 0;
  };

  const selectSpace = (nextSpace: PatientSpace): void => {
    setSpace(nextSpace);
    if (nextSpace !== "studio") {
      setStudioModuleSeed(undefined);
    }
    onRouteChange?.(nextSpace, undefined);
    scrollToTop();
  };

  const openStudioWith = (gear: StudioGear, shelf?: PatientShelf): void => {
    setStudioGearSeed(gear);
    setStudioShelfSeed(shelf);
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
            当事者向け<span className="status-chip">V1 α</span>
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
        <p className="lead">{toneCopy.homeLead}</p>
        <details className="patient-review-disclosure">
          <summary>医学レビュー・読者観察：未実施（NOT_RUN）</summary>
          <p className="patient-review-note">
            すべての教材・仕組み図・場面草案は独立医学レビューおよび状態別読者観察が未実施（NOT_RUN）です。診断や治療の代わりにはなりません。
          </p>
        </details>
      </div>

      {storageWarning !== "" ? (
        <p className="patient-error" role="alert">
          {storageWarning}
        </p>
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
            openStudioWith("recovery");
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
          initialGear={studioGearSeed}
          {...(studioShelfSeed === undefined ? {} : { initialShelf: studioShelfSeed })}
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
        />
      ) : null}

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

      {footer}
    </section>
  );
}

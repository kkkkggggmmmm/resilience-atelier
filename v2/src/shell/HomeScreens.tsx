/**
 * 当事者向け（Phase 4: V1 α）・医療者向け（Phase 3: V1 β 準備版）のホーム接続口。
 * - 両者のデータは一切接続せず、共通オントロジーの読込確認フッターだけを添える
 *   （当事者向けでは、アドレスに ?dev=1 を付けたときだけ。開発者向けの言葉を当事者に見せない・B-1）。
 * - 医療者向けワークスペース（全 10 症例・根拠台帳約 315 kB）は React.lazy() で遅延読込し、
 *   当事者モバイル起動時の初期 JS 転送量を軽く保つ（PWA SW は引き続き全チャンクをオフライン保存）。
 * - 医療者版の「1 文字キーの近道」の入／切は、ここで覚えて渡す（医療者版のコードは保存領域に触れない）。
 */
import { lazy, Suspense, useState, type ReactNode, type Ref } from "react";
import type { StudyStep } from "../clinician/views/CaseStudyView.tsx";
import type { SyntheticCaseId } from "../clinician/model/types.ts";
import type { PatientSpace } from "../patient/model/types.ts";
import { PatientWorkspace } from "../patient/PatientWorkspace.tsx";
import { isDevNoteRequested } from "./devNote.ts";
import { readKeyShortcutsEnabled, storeKeyShortcutsEnabled } from "./keyShortcuts.ts";
import { OntologyStatus } from "./OntologyStatus.tsx";

const LazyClinicianWorkspace = lazy(() =>
  import("../clinician/views/ClinicianWorkspace.tsx").then((mod) => ({ default: mod.ClinicianWorkspace })),
);

export interface HomeScreenProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly themeControl?: ReactNode;
  readonly routeCaseId?: SyntheticCaseId | undefined;
  readonly routeStep?: StudyStep | undefined;
  readonly onClinicianRouteChange?: (caseId: SyntheticCaseId | undefined, step?: StudyStep) => void;
}

export interface PatientHomeProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
  readonly themeControl?: ReactNode;
  readonly onOpenSupport: () => void;
  readonly routeSpace?: PatientSpace | undefined;
  readonly routeModuleId?: string | undefined;
  readonly onPatientRouteChange?: (space: PatientSpace, moduleId?: string) => void;
}

const rawEndpoint: unknown = import.meta.env["VITE_CONFERENCE_ENDPOINT"];
const CONFERENCE_ENDPOINT: string | undefined =
  typeof rawEndpoint === "string" && rawEndpoint.trim() !== "" ? rawEndpoint.trim() : undefined;

const rawRephraseEndpoint: unknown = import.meta.env["VITE_PATIENT_REPHRASE_ENDPOINT"];
const REPHRASE_ENDPOINT: string | undefined =
  typeof rawRephraseEndpoint === "string" && rawRephraseEndpoint.trim() !== "" ? rawRephraseEndpoint.trim() : undefined;

export function PatientHome({
  headingRef,
  themeControl,
  onOpenSupport,
  routeSpace,
  routeModuleId,
  onPatientRouteChange,
}: PatientHomeProps) {
  return (
    <PatientWorkspace
      headingRef={headingRef}
      themeControl={themeControl}
      onOpenSupport={onOpenSupport}
      rephraseEndpoint={REPHRASE_ENDPOINT}
      {...(routeSpace === undefined ? {} : { routeSpace })}
      {...(routeModuleId === undefined ? {} : { routeModuleId })}
      {...(onPatientRouteChange === undefined ? {} : { onRouteChange: onPatientRouteChange })}
      footer={isDevNoteRequested() ? <OntologyStatus /> : undefined}
    />
  );
}

export function ClinicianHome({ headingRef, themeControl, routeCaseId, routeStep, onClinicianRouteChange }: HomeScreenProps) {
  const [keyShortcutsEnabled, setKeyShortcutsEnabled] = useState<boolean>(() => readKeyShortcutsEnabled());
  return (
    <Suspense
      fallback={
        <div className="lazy-loading" role="status" aria-live="polite">
          医療者・支援者向けの症例教材を読み込んでいます…
        </div>
      }
    >
      <LazyClinicianWorkspace
        headingRef={headingRef}
        themeControl={themeControl}
        conferenceEndpoint={CONFERENCE_ENDPOINT}
        {...(routeCaseId === undefined ? {} : { routeCaseId })}
        {...(routeStep === undefined ? {} : { routeStep })}
        {...(onClinicianRouteChange === undefined ? {} : { onRouteChange: onClinicianRouteChange })}
        keyShortcutsEnabled={keyShortcutsEnabled}
        onKeyShortcutsChange={(enabled) => {
          setKeyShortcutsEnabled(enabled);
          storeKeyShortcutsEnabled(enabled);
        }}
        footer={<OntologyStatus />}
      />
    </Suspense>
  );
}

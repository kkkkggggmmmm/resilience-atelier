/**
 * 当事者向け（Phase 4: V1 α）・医療者向け（Phase 3: V1 β 準備版）のホーム接続口。
 * 両者のデータは一切接続せず、共通オントロジーの読込確認フッターだけを添える。
 */
import type { Ref } from "react";
import { ClinicianWorkspace } from "../clinician/views/ClinicianWorkspace.tsx";
import { PatientWorkspace } from "../patient/PatientWorkspace.tsx";
import { OntologyStatus } from "./OntologyStatus.tsx";

export interface HomeScreenProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
}

export interface PatientHomeProps extends HomeScreenProps {
  readonly onOpenSupport: () => void;
}

const rawEndpoint: unknown = import.meta.env["VITE_CONFERENCE_ENDPOINT"];
const CONFERENCE_ENDPOINT: string | undefined =
  typeof rawEndpoint === "string" && rawEndpoint.trim() !== "" ? rawEndpoint.trim() : undefined;

const rawRephraseEndpoint: unknown = import.meta.env["VITE_PATIENT_REPHRASE_ENDPOINT"];
const REPHRASE_ENDPOINT: string | undefined =
  typeof rawRephraseEndpoint === "string" && rawRephraseEndpoint.trim() !== "" ? rawRephraseEndpoint.trim() : undefined;

export function PatientHome({ headingRef, onOpenSupport }: PatientHomeProps) {
  return (
    <PatientWorkspace
      headingRef={headingRef}
      onOpenSupport={onOpenSupport}
      rephraseEndpoint={REPHRASE_ENDPOINT}
      footer={<OntologyStatus />}
    />
  );
}

export function ClinicianHome({ headingRef }: HomeScreenProps) {
  return <ClinicianWorkspace headingRef={headingRef} conferenceEndpoint={CONFERENCE_ENDPOINT} footer={<OntologyStatus />} />;
}

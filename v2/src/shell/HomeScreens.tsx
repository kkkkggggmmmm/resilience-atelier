/**
 * 当事者向け・医療者向けのホーム（Phase 1 のプレースホルダ）。Phase 2・4 の機能はまだ作らない。
 */
import { useId, type Ref } from "react";
import { PATIENT_SHELF_LABELS, PATIENT_SHELVES } from "../shared/ontology.ts";
import { OntologyStatus } from "./OntologyStatus.tsx";

export interface HomeScreenProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
}

export function PatientHome({ headingRef }: HomeScreenProps) {
  const titleId = useId();
  const shelvesId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h1 id={titleId} ref={headingRef} tabIndex={-1}>
        当事者向け（準備中）
      </h1>
      <p>暮らしの工夫を、目的から選べる 5 つの棚にまとめる予定です。この開発版では、まだ練習や保存はできません。</p>
      <h2 id={shelvesId}>アトリエの 5 つの棚</h2>
      <ul className="shelf-list" aria-labelledby={shelvesId}>
        {PATIENT_SHELVES.map((shelf) => (
          <li key={shelf}>{PATIENT_SHELF_LABELS[shelf]}</li>
        ))}
      </ul>
      <OntologyStatus />
    </section>
  );
}

export function ClinicianHome({ headingRef }: HomeScreenProps) {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId}>
      <h1 id={titleId} ref={headingRef} tabIndex={-1}>
        医療者・支援者向け（準備中）
      </h1>
      <p>
        代表 10 症例の見立て教材（基準軸と 5 層のレンズ）は、次の段階（Phase 2）で加えます。症例はすべて完全な合成症例で、実在の患者の記録は扱いません。
      </p>
      <OntologyStatus />
    </section>
  );
}

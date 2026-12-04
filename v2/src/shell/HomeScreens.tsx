/**
 * 当事者向け・医療者向けのホーム（Phase 1 のプレースホルダ）。Phase 2・4 の機能はまだ作らない。
 * 「準備中」は見出しの言葉ではなくラベルで示し、棚には実際のデータから数えた件数を添える。
 */
import { useId, type Ref } from "react";
import { ClinicianWorkspace } from "../clinician/views/ClinicianWorkspace.tsx";
import { PATIENT_SHELF_LABELS, PATIENT_SHELVES, type PatientShelf } from "../shared/ontology.ts";
import { IconLeaf } from "./icons.tsx";
import { OntologyStatus } from "./OntologyStatus.tsx";
import { SHELF_COUNTS } from "./ontologyData.ts";

export interface HomeScreenProps {
  readonly headingRef: Ref<HTMLHeadingElement>;
}

const rawEndpoint: unknown = import.meta.env["VITE_CONFERENCE_ENDPOINT"];
const CONFERENCE_ENDPOINT: string | undefined =
  typeof rawEndpoint === "string" && rawEndpoint.trim() !== "" ? rawEndpoint.trim() : undefined;

/** 棚に収められた数。治療相談・安全計画の棚は、練習ではなく相談の準備なので呼び方を変える。 */
const shelfCountLabel = (shelf: PatientShelf): string =>
  `${shelf === "care_safety" ? "相談の準備" : "工夫"} ${String(SHELF_COUNTS[shelf])} 件`;

export function PatientHome({ headingRef }: HomeScreenProps) {
  const titleId = useId();
  const shelvesId = useId();
  return (
    <section className="page" aria-labelledby={titleId}>
      <div className="page-head">
        <h1 id={titleId} ref={headingRef} tabIndex={-1}>
          当事者向け<span className="status-chip">準備中</span>
        </h1>
        <p className="lead">暮らしの工夫を、目的から選べる 5 つの棚にまとめています。この開発版では、まだ練習や保存はできません。</p>
      </div>
      <section aria-labelledby={shelvesId}>
        <div className="section-head">
          <h2 id={shelvesId}>アトリエの 5 つの棚</h2>
        </div>
        <ul className="shelf-list" aria-labelledby={shelvesId}>
          {PATIENT_SHELVES.map((shelf) => (
            <li className="shelf" key={shelf}>
              <span className="shelf__name">
                <IconLeaf className="shelf__mark" />
                {PATIENT_SHELF_LABELS[shelf]}
              </span>
              <span className="shelf__count">{shelfCountLabel(shelf)}</span>
            </li>
          ))}
        </ul>
      </section>
      <OntologyStatus />
    </section>
  );
}

export function ClinicianHome({ headingRef }: HomeScreenProps) {
  return <ClinicianWorkspace headingRef={headingRef} conferenceEndpoint={CONFERENCE_ENDPOINT} footer={<OntologyStatus />} />;
}

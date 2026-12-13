/**
 * 記録を丸ごと置き換える前の確かめ（A-6）。
 * 復元・引き継ぎは、いまこの端末にある記録をすべて置き換える。黙って置き換えず、
 * いまの記録と読み込む記録の数を並べて見せ、「置き換える」を押したときだけ置き換える。
 * いまの記録が空なら、失うものがないので確かめずに読み込む（hasAnyRecords で判断する）。
 */
import { ConfirmCard } from "../ConfirmCard.tsx";
import type { PatientStateSnapshot } from "../model/types.ts";

export interface RecordCounts {
  readonly ifThen: number;
  readonly resources: number;
  readonly clinicLine: boolean;
  readonly recovery: number;
  readonly mixes: number;
}

export function countRecords(state: PatientStateSnapshot): RecordCounts {
  return {
    ifThen: state.pocketItems.length,
    resources: state.personalResources.length,
    clinicLine: state.clinicLine !== undefined,
    recovery: state.recoveryRecords.length,
    mixes: state.triedMixes.length,
  };
}

/** 記録の数の合計（診察で見せる一行は、あれば 1 と数える。表示の好みなどの設定は数えない）。 */
export function totalRecords(state: PatientStateSnapshot): number {
  const counts = countRecords(state);
  return counts.ifThen + counts.resources + counts.recovery + counts.mixes + (counts.clinicLine ? 1 : 0);
}

/** 置き換えると失う記録があるか（表示の好みなどの設定は数えない）。 */
export function hasAnyRecords(state: PatientStateSnapshot): boolean {
  return totalRecords(state) > 0;
}

export function describeRecordCounts(counts: RecordCounts): string {
  return [
    `If-Then ${String(counts.ifThen)} 文`,
    `私を支えるもの ${String(counts.resources)} 件`,
    `診察で見せる一行 ${counts.clinicLine ? "あり" : "なし"}`,
    `休んだ記録 ${String(counts.recovery)} 回`,
    `試した条件ミックス ${String(counts.mixes)} 通り`,
  ].join("・");
}

export interface ReplaceRecordsConfirmProps {
  readonly current: PatientStateSnapshot;
  readonly incoming: PatientStateSnapshot;
  /** 何から読み込むか（例：「暗号化バックアップ」「「komorebi-01」の同期データ」） */
  readonly sourceLabel: string;
  readonly onConfirm: () => void;
  readonly onCancel: () => void;
}

export function ReplaceRecordsConfirm({ current, incoming, sourceLabel, onConfirm, onCancel }: ReplaceRecordsConfirmProps) {
  return (
    <ConfirmCard
      title={`いまの記録を、${sourceLabel}の記録に置き換えますか`}
      confirmLabel="置き換える"
      cancelLabel="やめる（いまの記録を残す）"
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <dl className="confirm-card__counts">
        <div>
          <dt>いまこの端末にある記録（置き換えると消えます）</dt>
          <dd>{describeRecordCounts(countRecords(current))}</dd>
        </div>
        <div>
          <dt>読み込む記録</dt>
          <dd>{describeRecordCounts(countRecords(incoming))}</dd>
        </div>
      </dl>
      <p className="patient-note">
        置き換えると、いまの記録は戻せません。残したいときは、先に「やめる」を押して、「端末の記録を書き出す」で控えを取ってください。
      </p>
    </ConfirmCard>
  );
}

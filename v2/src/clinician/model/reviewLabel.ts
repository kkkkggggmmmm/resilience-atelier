/**
 * 医学レビュー・読者観察の状態（reviewStatus）を、画面の札と案内の文にする。
 * 札を固定の文字で書かず、データから出す（レビューが済んで APPROVED になれば、札も自動で変わる）。
 * APPROVED には確認日と確認者の役割の記録が要る（contentCheck の C10）。記録がないときも「済み」だけを出し、日付を作らない。
 */
import type { ContentReviewStatus } from "./caseTypes.ts";

/** 医学レビューの札（例：「医学レビュー未実施」「医学レビュー済み（2027-01-15・独立精神科専門医）」）。 */
export function medicalReviewLabel(status: ContentReviewStatus): string {
  switch (status.medicalReview) {
    case "NOT_RUN":
      return "医学レビュー未実施";
    case "IN_REVIEW":
      return "医学レビュー中";
    case "APPROVED": {
      const record = status.medicalReviewRecord;
      return record === undefined ? "医学レビュー済み" : `医学レビュー済み（${record.reviewedOn}・${record.reviewerRole}）`;
    }
  }
}

/** 症例一覧の上に出す、全症例のレビュー状況の 1 文（件数はデータから数える）。 */
export function reviewSummaryText(statuses: readonly ContentReviewStatus[]): string {
  const total = statuses.length;
  const count = (pick: (status: ContentReviewStatus) => boolean): number => statuses.filter(pick).length;
  const medicalNotRun = count((status) => status.medicalReview === "NOT_RUN");
  const medicalInReview = count((status) => status.medicalReview === "IN_REVIEW");
  const medicalApproved = count((status) => status.medicalReview === "APPROVED");
  const readerNotRun = count((status) => status.readerCheck === "NOT_RUN");
  const readerObserved = total - readerNotRun;

  if (medicalNotRun === total && readerNotRun === total) {
    return `全 ${String(total)} 症例とも、独立した精神科専門医による医学レビューと読者観察は未実施です。`;
  }
  const medical = `医学レビュー：済み ${String(medicalApproved)}・レビュー中 ${String(medicalInReview)}・未実施 ${String(medicalNotRun)}`;
  const reader = `読者観察：実施済み ${String(readerObserved)}・未実施 ${String(readerNotRun)}`;
  return `全 ${String(total)} 症例のうち、${medical}／${reader}。`;
}

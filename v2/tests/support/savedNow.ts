// 画面の部品だけを試すときの、保存の代役。端末への書き込みがすぐ終わった（saved）ことにする。
// 本物の保存（PatientWorkspace）は、書き終わってから結果を返す。知らせはその結果を見てから出るので、
// この代役を使うテストでも、知らせは押した直後ではなく、書き込みのあと（findBy・waitFor）で確かめる。
import { vi } from "vitest";
import type { PatientStateSnapshot } from "../../src/patient/model/types.ts";
import type { SaveOutcome } from "../../src/patient/store/saveOutcome.ts";

export const savedNow = (): Promise<SaveOutcome> => Promise.resolve("saved");

/** 記録を変える手続き（onStateChange）の代役。呼ばれた記録を残し、書き込みはすぐ終わったことにする。 */
export const stateChangeStub = () => vi.fn<(next: PatientStateSnapshot) => Promise<SaveOutcome>>(savedNow);

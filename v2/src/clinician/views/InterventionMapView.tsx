/**
 * Step 5: 構造化介入マップ（spec/SPEC-clinician-formulation-os.md 第 4.3 節）。
 * - 層ごとの確認事項・対応する当事者版モジュール（読み取り専用の共通オントロジー詳細展開付き）・
 *   姉妹アプリ（空行をコンパクト圧縮）・見直し観察条件を整理する。
 * - 症例検討会用の 1 クリック印刷ボタンを備える。
 */
import { useState } from "react";
import { requestPrint } from "../../adapters/externalLinkAdapter.ts";
import type { RiskTier } from "../../shared/ontology.ts";
import { SHARED_MODULES_BY_ID, SISTER_APPS_BY_ID } from "../clinicianData.ts";
import { LAYER_LABELS, type SyntheticCase } from "../model/caseTypes.ts";

export interface InterventionMapViewProps {
  readonly syntheticCase: SyntheticCase;
}

const RISK_TIER_LABELS: Readonly<Record<RiskTier, string>> = {
  TIER_1_SELF_SKILL: "日常セルフスキル（TIER_1）",
  TIER_2_CONDITIONAL_SKILL: "条件付きスキル（TIER_2）",
  TIER_3_CONSULT_SAFETY_ONLY: "相談・安全のみ（TIER_3・練習不可）",
};

export function InterventionMapView({ syntheticCase }: InterventionMapViewProps) {
  const [printNote, setPrintNote] = useState("");
  const rows = [...syntheticCase.interventionMap].sort((a, b) => a.priority - b.priority);

  return (
    <section className="intervention-map" aria-label="構造化介入マップ">
      <div className="intervention-map__bar">
        <p className="intervention-map__note">
          予後予測や処方シミュレーションは行いません。見立てた層ごとに、確認事項・当事者版モジュール・姉妹アプリ・見直し条件を整理しています。
        </p>
        <button
          type="button"
          className="secondary-btn"
          onClick={() => {
            const res = requestPrint();
            setPrintNote(res === "requested" ? "" : "この環境では印刷できません。画面の項目を参照してください。");
          }}
        >
          症例見立てを印刷する
        </button>
      </div>
      {printNote !== "" ? (
        <p className="catalog-note" role="status">
          {printNote}
        </p>
      ) : null}

      <ol className="intervention-rows">
        {rows.map((row, index) => {
          const layerInfo = LAYER_LABELS[row.layer];
          const isBaseline = row.layer === "baseline_clinical";
          const hasSisterApps = row.sisterAppIds.length > 0;
          return (
            <li
              key={`${row.layer}-${String(index)}`}
              className={isBaseline ? "intervention-row intervention-row--baseline" : "intervention-row"}
            >
              <header className="intervention-row__head">
                <span className="priority-chip">優先 {row.priority}</span>
                <h3>
                  {layerInfo.short}：{layerInfo.name}
                </h3>
              </header>

              <div className={hasSisterApps ? "intervention-grid" : "intervention-grid intervention-grid--compact"}>
                <div className="intervention-col">
                  <h4>1. まず除外・確認すべき医学事項</h4>
                  <ul>
                    {row.ruleOutFirst.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                </div>

                <div className="intervention-col">
                  <h4>2. 対応する当事者版モジュール</h4>
                  {row.patientModuleIds.length === 0 ? (
                    <p className="intervention-empty">該当なし</p>
                  ) : (
                    <ul className="module-ref-list">
                      {row.patientModuleIds.map((moduleId) => {
                        const mod = SHARED_MODULES_BY_ID.get(moduleId);
                        if (mod === undefined) {
                          return <li key={moduleId}>{moduleId}</li>;
                        }
                        return (
                          <li key={moduleId} className={`module-ref module-ref--${mod.riskTier}`}>
                            <span className="module-ref__tier">{RISK_TIER_LABELS[mod.riskTier]}</span>
                            <strong className="module-ref__title">{mod.patientCopy.headline}</strong>
                            <span className="module-ref__note">合わない条件：{mod.patientCopy.whenNotToUse}</span>
                            <details className="module-ref__inspector">
                              <summary>当事者へ渡す一文・仕組みと反証条件を確認</summary>
                              <div className="module-ref__details">
                                <p>
                                  <strong>作用の仕組み：</strong>
                                  {mod.clinicianSpec.mechanismSummary}
                                </p>
                                <p>
                                  <strong>反証・見直し条件：</strong>
                                  {mod.clinicianSpec.falsificationCheck}
                                </p>
                                <p>
                                  <strong>当事者版の一文例：</strong>「{mod.patientCopy.oneLiners.join("」「")}」
                                </p>
                              </div>
                            </details>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className={hasSisterApps ? "intervention-col" : "intervention-col intervention-col--quiet"}>
                  <h4>3. 姉妹アプリ（実践トレーニング）</h4>
                  {!hasSisterApps ? (
                    <p className="intervention-empty">この層では接続なし</p>
                  ) : (
                    <ul className="sister-ref-list">
                      {row.sisterAppIds.map((appId) => {
                        const app = SISTER_APPS_BY_ID.get(appId);
                        if (app === undefined) {
                          return <li key={appId}>{appId}</li>;
                        }
                        return (
                          <li key={appId} className="sister-ref">
                            <div className="sister-ref__head">
                              <strong>{app.displayName}</strong>
                              <span className="review-chip">{app.launchUrl === undefined ? "未稼働・参照ラベルのみ" : "独立アプリ"}</span>
                            </div>
                            <p className="sister-ref__desc">{app.description}</p>
                            <p className="sister-ref__boundary">{app.boundaryNotice}</p>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>

                <div className="intervention-col">
                  <h4>4. 見立てを見直す観察条件</h4>
                  <p className="intervention-revise">{row.reviseWhen}</p>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

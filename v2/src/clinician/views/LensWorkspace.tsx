/**
 * Step 3: マルチレンズ見立てワークスペース（spec/SPEC-clinician-formulation-os.md 第 3〜4 節）。
 * - 第 1〜5 層のタブ（WAI-ARIA tablist、矢印キー・Home・End で移動）
 * - 2 層並列比較の切り替え
 * - 全レンズの必須 5 項目＋証拠水準バッジ（色＋記号＋文言）＋L3/L4 の競合仮説＋動的図解の文脈起動
 */
import { useId, useRef, useState, type KeyboardEvent } from "react";
import { externalLinkProps } from "../../adapters/externalLinkAdapter.ts";
import { MechanismDiagram } from "../animations/MechanismDiagram.tsx";
import { ANIMATIONS_BY_ID, EVIDENCE_SOURCES_BY_ID } from "../clinicianData.ts";
import {
  EVIDENCE_LABELS,
  LAYER_LABELS,
  LENS_LAYERS,
  type CaseFact,
  type CaseLens,
  type LensLayer,
  type SyntheticCase,
} from "../model/caseTypes.ts";

export interface SelfCheckReflection {
  readonly selectedRuleOutLabels: readonly string[];
  readonly selectedLayers: readonly LensLayer[];
}

export interface LensWorkspaceProps {
  readonly syntheticCase: SyntheticCase;
  readonly reflection?: SelfCheckReflection | undefined;
}

function LensCardView({ lens, factMap }: { readonly lens: CaseLens; readonly factMap: ReadonlyMap<string, CaseFact> }) {
  const [openDiagrams, setOpenDiagrams] = useState<ReadonlySet<string>>(() => new Set());
  const evidence = EVIDENCE_LABELS[lens.evidenceLevel];
  const layerLabel = LAYER_LABELS[lens.layer];

  const toggleDiagram = (id: string): void => {
    setOpenDiagrams((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <article className="lens-card">
      <header className="lens-card__head">
        <div className="lens-card__meta">
          <span className="layer-chip">
            {layerLabel.short}：{layerLabel.name}
          </span>
          <span className={`evidence-badge evidence-badge--${lens.evidenceLevel}`}>
            <span className="evidence-badge__code">{evidence.badge}</span>
            <span>{evidence.name}</span>
          </span>
        </div>
        <h4>{lens.discipline}</h4>
        <p className="evidence-rule">{evidence.rule}</p>
      </header>

      <dl className="lens-fields">
        <div className="lens-field">
          <dt>1. このレンズで見えること</dt>
          <dd>{lens.summary}</dd>
        </div>

        <div className="lens-field">
          <dt>2. 根拠となる症例事実</dt>
          <dd>
            <ul className="grounded-facts">
              {lens.groundedFactIds.map((id) => (
                <li key={id}>
                  <span className="fact-tag">{id}</span>
                  <span>{factMap.get(id)?.text ?? ""}</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>

        <div className="lens-field">
          <dt>3. 反証条件と次の一問</dt>
          <dd>
            <p className="lens-field__para">
              <strong>反証条件：</strong>
              {lens.falsificationCheck}
            </p>
            <p className="lens-field__para">
              <strong>次に確かめる一問：</strong>
              {lens.nextQuestion}
            </p>
          </dd>
        </div>

        {lens.competingHypothesis !== undefined ? (
          <div className="lens-field lens-field--competing">
            <dt>競合する代替仮説（{evidence.badge} 必須）</dt>
            <dd>{lens.competingHypothesis}</dd>
          </div>
        ) : null}

        <div className="lens-field lens-field--caution">
          <dt>4. 決めつけない注意（このレンズの限界）</dt>
          <dd>{lens.doNotOverclaim}</dd>
        </div>

        <div className="lens-field">
          <dt>5. 証拠水準と出典（{lens.sourceIds.length} 件）</dt>
          <dd>
            <ul className="source-list">
              {lens.sourceIds.map((id) => {
                const source = EVIDENCE_SOURCES_BY_ID.get(id);
                if (source === undefined) {
                  return null;
                }
                return (
                  <li key={id}>
                    <a {...externalLinkProps(source.url)}>
                      {source.title}（{source.publisher}, {source.year}）（外部サイト）
                    </a>
                    <p className="source-scope">{source.checkScope}（確認日: {source.checkedOn}）</p>
                  </li>
                );
              })}
            </ul>
          </dd>
        </div>
      </dl>

      {lens.animationIds !== undefined && lens.animationIds.length > 0 ? (
        <div className="lens-diagrams">
          {lens.animationIds.map((animId) => {
            const def = ANIMATIONS_BY_ID.get(animId);
            if (def === undefined) {
              return null;
            }
            const isOpen = openDiagrams.has(animId);
            return (
              <div className="lens-diagram-slot" key={animId}>
                <button
                  type="button"
                  className="diagram-toggle-btn"
                  aria-expanded={isOpen}
                  onClick={() => {
                    toggleDiagram(animId);
                  }}
                >
                  {isOpen ? `模式図を閉じる：${def.title}` : `模式図を開く：${def.title}`}
                </button>
                {isOpen ? <MechanismDiagram definition={def} /> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </article>
  );
}

export function LensWorkspace({ syntheticCase, reflection }: LensWorkspaceProps) {
  const compareSelectId = useId();
  const compareHeadingId = useId();
  const tabBaseId = useId();
  const [activeLayer, setActiveLayer] = useState<LensLayer>(LENS_LAYERS[0] ?? "L1_body_pharma");
  const [compareLayer, setCompareLayer] = useState<LensLayer | "">("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const factMap = new Map(syntheticCase.facts.map((fact) => [fact.id, fact]));
  const lensesFor = (layer: LensLayer): readonly CaseLens[] => syntheticCase.lenses.filter((lens) => lens.layer === layer);

  const selectLayerByIndex = (nextIndex: number): void => {
    const normalized = (nextIndex + LENS_LAYERS.length) % LENS_LAYERS.length;
    const nextLayer = LENS_LAYERS[normalized];
    if (nextLayer === undefined) {
      return;
    }
    setActiveLayer(nextLayer);
    if (compareLayer === nextLayer) {
      setCompareLayer("");
    }
    tabRefs.current[normalized]?.focus();
  };

  const handleTabKeyDown = (index: number, event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === "ArrowRight") {
      event.preventDefault();
      selectLayerByIndex(index + 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      selectLayerByIndex(index - 1);
    } else if (event.key === "Home") {
      event.preventDefault();
      selectLayerByIndex(0);
    } else if (event.key === "End") {
      event.preventDefault();
      selectLayerByIndex(LENS_LAYERS.length - 1);
    }
  };

  const activeLenses = lensesFor(activeLayer);
  const compareLenses = compareLayer === "" ? [] : lensesFor(compareLayer);
  const hasReflection =
    reflection !== undefined && (reflection.selectedRuleOutLabels.length > 0 || reflection.selectedLayers.length > 0);

  return (
    <div className="lens-workspace">
      {hasReflection ? (
        <section className="reflection-box" aria-label="セルフチェックのメモ">
          <h3>最初に気になった点（採点なし・見比べ用）</h3>
          {reflection.selectedRuleOutLabels.length > 0 ? (
            <p>
              <strong>除外・確認したい項目：</strong>
              {reflection.selectedRuleOutLabels.join("／")}
            </p>
          ) : null}
          {reflection.selectedLayers.length > 0 ? (
            <p>
              <strong>気になった維持層：</strong>
              {reflection.selectedLayers.map((layer) => `${LAYER_LABELS[layer].short}（${LAYER_LABELS[layer].name}）`).join("／")}
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="lens-toolbar">
        <div className="lens-tablist" role="tablist" aria-label="5 層のレンズ">
          {LENS_LAYERS.map((layer, index) => {
            const selected = layer === activeLayer;
            const info = LAYER_LABELS[layer];
            return (
              <button
                key={layer}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={`${tabBaseId}-tab-${layer}`}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={`${tabBaseId}-panel-${layer}`}
                tabIndex={selected ? 0 : -1}
                onClick={() => {
                  setActiveLayer(layer);
                  if (compareLayer === layer) {
                    setCompareLayer("");
                  }
                }}
                onKeyDown={(event) => {
                  handleTabKeyDown(index, event);
                }}
              >
                <span className="lens-tab__short">{info.short}</span>
                <span className="lens-tab__name">{info.name}</span>
              </button>
            );
          })}
        </div>

        <div className="compare-picker">
          <label htmlFor={compareSelectId}>別の層と並べて比較</label>
          <select
            id={compareSelectId}
            value={compareLayer}
            onChange={(event) => {
              const next = event.target.value as LensLayer | "";
              setCompareLayer(next);
            }}
          >
            <option value="">1 層だけ表示</option>
            {LENS_LAYERS.filter((layer) => layer !== activeLayer).map((layer) => (
              <option key={layer} value={layer}>
                {LAYER_LABELS[layer].short}：{LAYER_LABELS[layer].name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className={compareLayer !== "" ? "lens-columns lens-columns--split" : "lens-columns"}>
        <div
          id={`${tabBaseId}-panel-${activeLayer}`}
          role="tabpanel"
          aria-labelledby={`${tabBaseId}-tab-${activeLayer}`}
          className="lens-column"
        >
          {activeLenses.map((lens) => (
            <LensCardView key={lens.id} lens={lens} factMap={factMap} />
          ))}
        </div>

        {compareLayer !== "" ? (
          <section className="lens-column lens-column--compare" aria-labelledby={compareHeadingId}>
            <h3 id={compareHeadingId} className="compare-heading">
              比較する層：{LAYER_LABELS[compareLayer].short}（{LAYER_LABELS[compareLayer].name}）
            </h3>
            {compareLenses.map((lens) => (
              <LensCardView key={lens.id} lens={lens} factMap={factMap} />
            ))}
          </section>
        ) : null}
      </div>

      <section className="forbidden-leaps" aria-label="この症例でしてはいけない解釈の飛躍">
        <h3>この症例で、してはいけない解釈の飛躍</h3>
        <ul>
          {syntheticCase.forbiddenLeaps.map((leap) => (
            <li key={leap}>{leap}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

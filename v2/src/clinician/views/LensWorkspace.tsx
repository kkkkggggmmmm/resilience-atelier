/**
 * Step 3: マルチレンズ見立てワークスペース（spec/SPEC-clinician-formulation-os.md 第 3〜4 節）。
 * - 冒頭に 5 層俯瞰マトリクス（主要層・証拠水準 L1〜L4・模式図の有無・Step 2 着目層・1 クリック 2 層比較）を配置。
 * - 第 1〜5 層のタブ（WAI-ARIA tablist、矢印キー・Home・End で移動）と 2 層並列比較。
 * - 全 F01〜F14 事実タグをクリック照会可能にし、Step 間の往復でも選択層と比較状態を保持する。
 * - レンズの図解は 2 種類。animationIds は「この症例に当てはめて読む図」、contrastAnimationIds は
 *   「この症例には当てはめない例」で、入口の文・ボタン・開いた図の頭の 3 か所でそう示す（B-14）。
 * - 表示中の層と比較する層には、どちらにも h3 の見出しを置く（レンズカード h4 の親になる）。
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
import { FactTagButton } from "./FactTagButton.tsx";

export interface SelfCheckReflection {
  readonly selectedRuleOutLabels: readonly string[];
  readonly selectedLayers: readonly LensLayer[];
}

export interface LensWorkspaceProps {
  readonly syntheticCase: SyntheticCase;
  readonly reflection?: SelfCheckReflection | undefined;
  readonly controlledActiveLayer?: LensLayer;
  readonly onActiveLayerChange?: (layer: LensLayer) => void;
  readonly controlledCompareLayer?: LensLayer | "";
  readonly onCompareLayerChange?: (layer: LensLayer | "") => void;
  readonly onInspectFact?: (factId: string) => void;
}

function LensCardView({
  lens,
  factMap,
  onInspectFact,
}: {
  readonly lens: CaseLens;
  readonly factMap: ReadonlyMap<string, CaseFact>;
  readonly onInspectFact?: (factId: string) => void;
}) {
  const [openDiagrams, setOpenDiagrams] = useState<ReadonlySet<string>>(() => new Set());
  const noteBaseId = useId();
  const evidence = EVIDENCE_LABELS[lens.evidenceLevel];
  const diagramSlots = [
    ...(lens.animationIds ?? []).map((id) => ({ id, contrast: false })),
    ...(lens.contrastAnimationIds ?? []).map((id) => ({ id, contrast: true })),
  ];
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
                  <FactTagButton
                    factId={id}
                    fact={factMap.get(id)}
                    {...(onInspectFact === undefined ? {} : { onInspectFact })}
                  />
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

      {diagramSlots.length > 0 ? (
        <div className="lens-diagrams">
          {diagramSlots.map(({ id: animId, contrast }) => {
            const def = ANIMATIONS_BY_ID.get(animId);
            if (def === undefined) {
              return null;
            }
            const isOpen = openDiagrams.has(animId);
            const noteId = `${noteBaseId}-${animId}`;
            const label = contrast
              ? isOpen
                ? `当てはめない例の模式図を閉じる：${def.title}`
                : `当てはめない例として模式図を開く：${def.title}`
              : isOpen
                ? `模式図を閉じる：${def.title}`
                : `模式図を開く：${def.title}`;
            return (
              <div className={contrast ? "lens-diagram-slot lens-diagram-slot--contrast" : "lens-diagram-slot"} key={animId}>
                {contrast ? (
                  <p className="lens-diagram-slot__note" id={noteId}>
                    この症例には当てはめない例として置いた図です（理由は「4. 決めつけない注意」）。
                  </p>
                ) : null}
                <button
                  type="button"
                  className="diagram-toggle-btn"
                  aria-expanded={isOpen}
                  {...(contrast ? { "aria-describedby": noteId } : {})}
                  onClick={() => {
                    toggleDiagram(animId);
                  }}
                >
                  {label}
                </button>
                {isOpen ? <MechanismDiagram definition={def} contrast={contrast} /> : null}
              </div>
            );
          })}
        </div>
      ) : null}
    </article>
  );
}

export function LensWorkspace({
  syntheticCase,
  reflection,
  controlledActiveLayer,
  onActiveLayerChange,
  controlledCompareLayer,
  onCompareLayerChange,
  onInspectFact,
}: LensWorkspaceProps) {
  const compareSelectId = useId();
  const compareHeadingId = useId();
  const tabBaseId = useId();
  const [localActiveLayer, setLocalActiveLayer] = useState<LensLayer>(LENS_LAYERS[0] ?? "L1_body_pharma");
  const [localCompareLayer, setLocalCompareLayer] = useState<LensLayer | "">("");
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const activeLayer = controlledActiveLayer ?? localActiveLayer;
  const compareLayer = controlledCompareLayer ?? localCompareLayer;

  const setActiveLayer = (next: LensLayer): void => {
    setLocalActiveLayer(next);
    onActiveLayerChange?.(next);
  };
  const setCompareLayer = (next: LensLayer | ""): void => {
    setLocalCompareLayer(next);
    onCompareLayerChange?.(next);
  };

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

      {/* 5 層俯瞰マトリクス：全層の証拠水準・主要層・模式図有無を一望して即ジャンプ／並べて比較 */}
      <section className="formulation-matrix" aria-label="5 層の見立て俯瞰マップ">
        <div className="formulation-matrix__head">
          <h3>5 層俯瞰マップ（基準軸を土台に見比べる）</h3>
          <span className="catalog-note">クリックで層を開く／「比較」で 2 層並列へ</span>
        </div>
        <div className="formulation-matrix__grid">
          {LENS_LAYERS.map((layer) => {
            const info = LAYER_LABELS[layer];
            const layerLenses = lensesFor(layer);
            const isKey = syntheticCase.keyLayers.includes(layer);
            const isReflected = reflection?.selectedLayers.includes(layer) ?? false;
            const hasDiagram = layerLenses.some((item) => (item.animationIds?.length ?? 0) > 0);
            const hasContrastDiagram = layerLenses.some((item) => (item.contrastAnimationIds?.length ?? 0) > 0);
            const badges = [...new Set(layerLenses.map((item) => EVIDENCE_LABELS[item.evidenceLevel].badge))];
            const isActive = activeLayer === layer;
            const isComparing = compareLayer === layer;
            return (
              <div
                key={layer}
                className={
                  isActive
                    ? "matrix-cell is-active"
                    : isComparing
                      ? "matrix-cell is-comparing"
                      : isKey
                        ? "matrix-cell is-key"
                        : "matrix-cell"
                }
              >
                <div className="matrix-cell__top">
                  <strong>{info.short}</strong>
                  <span className="matrix-cell__badges">
                    {badges.map((code) => (
                      <span key={code} className="matrix-code-pill">
                        {code}
                      </span>
                    ))}
                  </span>
                </div>
                <p className="matrix-cell__name">{info.name}</p>
                <div className="matrix-cell__flags">
                  {isKey ? <span className="matrix-flag matrix-flag--key">主要層</span> : null}
                  {isReflected ? <span className="matrix-flag matrix-flag--self">着目層</span> : null}
                  {hasDiagram ? <span className="matrix-flag">模式図あり</span> : null}
                  {!hasDiagram && hasContrastDiagram ? <span className="matrix-flag">当てはめない例の図あり</span> : null}
                </div>
                <div className="matrix-cell__actions">
                  <button
                    type="button"
                    className="matrix-action-btn"
                    onClick={() => {
                      setActiveLayer(layer);
                      if (compareLayer === layer) {
                        setCompareLayer("");
                      }
                    }}
                  >
                    {isActive ? "表示中" : "開く"}
                  </button>
                  {!isActive ? (
                    <button
                      type="button"
                      className="matrix-action-btn matrix-action-btn--sub"
                      aria-pressed={isComparing}
                      onClick={() => {
                        setCompareLayer(isComparing ? "" : layer);
                      }}
                    >
                      {isComparing ? "比較解除" : "比較"}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      </section>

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
          <h3 className="compare-heading">
            表示中の層：{LAYER_LABELS[activeLayer].short}（{LAYER_LABELS[activeLayer].name}）
          </h3>
          {activeLenses.map((lens) => (
            <LensCardView
              key={lens.id}
              lens={lens}
              factMap={factMap}
              {...(onInspectFact === undefined ? {} : { onInspectFact })}
            />
          ))}
        </div>

        {compareLayer !== "" ? (
          <section className="lens-column lens-column--compare" aria-labelledby={compareHeadingId}>
            <h3 id={compareHeadingId} className="compare-heading">
              比較する層：{LAYER_LABELS[compareLayer].short}（{LAYER_LABELS[compareLayer].name}）
            </h3>
            {compareLenses.map((lens) => (
              <LensCardView
                key={lens.id}
                lens={lens}
                factMap={factMap}
                {...(onInspectFact === undefined ? {} : { onInspectFact })}
              />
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

/**
 * 医療者版の内容検査（validate:content）の本体。spec/SPEC-clinician-formulation-os.md 第 3・4.3・5・6.5 節。
 * 症例・根拠台帳・動的図解・共通オントロジー（当事者モジュールと姉妹アプリ）をまとめて受け取り、
 * 形 → 意味のルール（C1〜C10）→ 網羅の順に検査する。ルールの一覧は contentIssues.ts の CONTENT_RULES。
 */
import { parseModuleFile, parseSisterAppFile } from "../../shared/parse.ts";
import type { SisterAppRegistry } from "../../shared/ontology.ts";
import { validateInterventionMapRefs } from "../../shared/validators.ts";
import {
  ANIMATION_IDS,
  FACT_SECTION_LABELS,
  FACT_SECTIONS,
  L1_SOURCE_KINDS,
  LAYER_LABELS,
  LENS_LAYERS,
  type AnimationDefinition,
  type BaselineItem,
  type ContentReviewStatus,
  type EvidenceSource,
  type SyntheticCase,
} from "./caseTypes.ts";
import { findClinicalGuardHits, GUARD_KIND_LABELS } from "./clinicalGuard.ts";
import { contentIssue, type ContentIssue } from "./contentIssues.ts";
import { interventionRowsOf, parseAnimationFile, parseCaseFile, parseSourceFile } from "./parseContent.ts";
import { SAFETY_FIRST_CASE_IDS, SYNTHETIC_CASE_IDS, type SyntheticCaseId } from "./types.ts";

/** Phase 2（V1a）の 5 症例。 */
export const V1A_CASE_IDS = ["C-01", "C-02", "C-03", "C-04", "C-05"] as const satisfies readonly SyntheticCaseId[];
/** Phase 3（V1b）の 5 症例。 */
export const V1B_CASE_IDS = ["C-06", "C-07", "C-08", "C-09", "C-10"] as const satisfies readonly SyntheticCaseId[];
/** V1 全 10 症例（V1a + V1b）。 */
export const V1_CASE_IDS = SYNTHETIC_CASE_IDS;

export interface ContentSources {
  /** data/clinician/cases/ の各ファイル（ファイル名と、JSON として読んだ中身） */
  readonly cases: readonly { readonly fileName: string; readonly raw: unknown }[];
  readonly sources: unknown;
  readonly animations: unknown;
  /** data/shared/modules.json（介入マップの参照先） */
  readonly modules: unknown;
  /** data/shared/sister-apps.json（介入マップの参照先） */
  readonly sisterApps: unknown;
}

export interface CaseSummary {
  readonly id: SyntheticCaseId;
  readonly workingTitle: string;
  readonly batch: "V1a" | "V1b";
  readonly facts: number;
  readonly lenses: number;
  readonly topics: number;
  readonly medicalReview: ContentReviewStatus["medicalReview"];
  readonly readerCheck: ContentReviewStatus["readerCheck"];
}

export interface ContentSummary {
  readonly cases: readonly CaseSummary[];
  readonly sources: number;
  readonly animations: number;
  readonly requiredCaseIds: readonly SyntheticCaseId[];
}

export interface ContentReport {
  readonly issues: readonly ContentIssue[];
  readonly summary: ContentSummary;
  readonly cases: readonly SyntheticCase[];
  readonly sources: readonly EvidenceSource[];
  readonly animations: readonly AnimationDefinition[];
}

export interface ContentCheckOptions {
  /** そろっていなければならない症例（既定: V1a の 5 症例） */
  readonly requiredCaseIds?: readonly SyntheticCaseId[];
}

// ------------------------------------------------------------------ 補助
const FACT_MENTION = /F\d{2}/gu;
const PLACEHOLDER = /todo|tbd|未記入|あとで書く|ダミー|xxx/iu;
const MIN_REQUIRED_TEXT = 8;
/** ID そのものを並べる項目（参照の検査は別にしているので、文中の事実 ID の検査からは外す） */
const ID_FIELD = /(?:^facts\[\d+\]\.id|[fF]actIds\[\d+\])$/u;

/** 値の中のすべての文字列を、場所（パス）と一緒に取り出す。 */
function* textsOf(value: unknown, path: string): Generator<readonly [path: string, text: string]> {
  if (typeof value === "string") {
    yield [path, value];
    return;
  }
  if (Array.isArray(value)) {
    const list: unknown[] = value;
    for (const [index, item] of list.entries()) {
      yield* textsOf(item, `${path}[${String(index)}]`);
    }
    return;
  }
  if (typeof value === "object" && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      yield* textsOf(item, path === "" ? key : `${path}.${key}`);
    }
  }
}

/** 処方に関する記述（C7）と診断の断定（C8）。症例の事実（facts）は既往の記述として「〜と診断された」を書けるので C8 から外す。 */
function guardIssues(target: string, value: unknown, rootPath: string): ContentIssue[] {
  const issues: ContentIssue[] = [];
  for (const [path, text] of textsOf(value, rootPath)) {
    const isFact = /^facts\[\d+\]/u.test(path);
    for (const hit of findClinicalGuardHits(text)) {
      if (hit.kind === "diagnostic_certainty") {
        if (!isFact) {
          issues.push(contentIssue("C8_NO_DIAGNOSTIC_CERTAINTY", target, path, `診断の確定・断定として読める書き方があります: 「${hit.matched}」`));
        }
        continue;
      }
      issues.push(contentIssue("C7_NO_PRESCRIBING", target, path, `${GUARD_KIND_LABELS[hit.kind]}が書かれています: 「${hit.matched}」（薬は種類名までにします）`));
    }
  }
  return issues;
}

function reviewIssues(target: string, review: ContentReviewStatus, path: string): ContentIssue[] {
  const issues: ContentIssue[] = [];
  if (review.medicalReview === "APPROVED" && review.medicalReviewRecord === undefined) {
    issues.push(contentIssue("C10_REVIEW_RECORD", target, `${path}.medicalReviewRecord`, "医学レビューを APPROVED にするには、確認日と確認者の役割の記録が必要です。"));
  }
  if (review.medicalReview === "NOT_RUN" && review.medicalReviewRecord !== undefined) {
    issues.push(contentIssue("C10_REVIEW_RECORD", target, `${path}.medicalReviewRecord`, "医学レビューが NOT_RUN なのに、実施の記録があります。"));
  }
  if (review.readerCheck === "OBSERVED" && review.readerCheckRecord === undefined) {
    issues.push(contentIssue("C10_REVIEW_RECORD", target, `${path}.readerCheckRecord`, "読者観察を OBSERVED にするには、観察日と参加者（人数・属性）の記録が必要です。"));
  }
  if (review.readerCheck === "NOT_RUN" && review.readerCheckRecord !== undefined) {
    issues.push(contentIssue("C10_REVIEW_RECORD", target, `${path}.readerCheckRecord`, "読者観察が NOT_RUN なのに、実施の記録があります。"));
  }
  return issues;
}

// ------------------------------------------------------------------ 症例ごとの検査
interface CaseContext {
  readonly sourceKinds: ReadonlyMap<string, EvidenceSource["kind"]>;
  /** animations.json が読めなかったときは undefined（参照の検査を見送る） */
  readonly animationIds: ReadonlySet<string> | undefined;
  readonly registry: SisterAppRegistry | undefined;
  readonly modules: Parameters<typeof validateInterventionMapRefs>[1] | undefined;
}

function checkCase(syntheticCase: SyntheticCase, context: CaseContext): ContentIssue[] {
  const target = syntheticCase.id;
  const issues: ContentIssue[] = [];
  const expectedBatch = (V1A_CASE_IDS as readonly SyntheticCaseId[]).includes(syntheticCase.id) ? "V1a" : "V1b";
  if (syntheticCase.batch !== expectedBatch) {
    issues.push(
      contentIssue("SCHEMA", target, "batch", `${target} の batch は ${expectedBatch} にします（いま ${syntheticCase.batch}）。`),
    );
  }
  const factIds = new Set(syntheticCase.facts.map((fact) => fact.id));
  const unknownFacts = (path: string, ids: readonly string[]): void => {
    ids.forEach((id, index) => {
      if (!factIds.has(id)) {
        issues.push(contentIssue("C2_FACT_GROUNDING", target, `${path}[${String(index)}]`, `事実「${id}」は症例の facts にありません（書かれていない事実を補わない）。`));
      }
    });
  };

  // C2: 基準軸
  const baselineGroups = ["symptoms", "course", "differentials", "safety"] as const;
  for (const group of baselineGroups) {
    syntheticCase.baseline[group].forEach((item: BaselineItem, index) => {
      const path = `baseline.${group}[${String(index)}]`;
      unknownFacts(`${path}.factIds`, item.factIds);
      if (item.status === "observed" && item.factIds.length === 0) {
        issues.push(contentIssue("C2_FACT_GROUNDING", target, `${path}.factIds`, "症例に書かれていること（observed）には、根拠の事実 ID が少なくとも 1 つ必要です。"));
      }
    });
  }

  // C3: 基準軸の出典
  syntheticCase.baseline.sourceIds.forEach((id, index) => {
    if (!context.sourceKinds.has(id)) {
      issues.push(contentIssue("C3_SOURCE_LEDGER", target, `baseline.sourceIds[${String(index)}]`, `出典「${id}」は根拠台帳にありません。`));
    }
  });

  // C1〜C4: レンズ
  syntheticCase.lenses.forEach((lens, index) => {
    const path = `lenses[${String(index)}]`;
    for (const key of ["summary", "falsificationCheck", "nextQuestion", "doNotOverclaim"] as const) {
      const value = lens[key];
      if (value.length < MIN_REQUIRED_TEXT || PLACEHOLDER.test(value)) {
        issues.push(contentIssue("C1_LENS_REQUIRED_FIVE", target, `${path}.${key}`, `必須項目「${key}」が仮の文や短すぎる文のままです。`));
      }
    }
    unknownFacts(`${path}.groundedFactIds`, lens.groundedFactIds);
    lens.sourceIds.forEach((id, sourceIndex) => {
      if (!context.sourceKinds.has(id)) {
        issues.push(contentIssue("C3_SOURCE_LEDGER", target, `${path}.sourceIds[${String(sourceIndex)}]`, `出典「${id}」は根拠台帳にありません。`));
      }
    });
    if (lens.evidenceLevel === "L1_GUIDELINE_RCT" && !lens.sourceIds.some((id) => L1_SOURCE_KINDS.some((kind) => context.sourceKinds.get(id) === kind))) {
      issues.push(contentIssue("C3_SOURCE_LEDGER", target, `${path}.sourceIds`, "L1 のレンズには、ガイドライン・系統的レビュー・RCT のどれかの出典が必要です。"));
    }
    if ((lens.evidenceLevel === "L3_WORKING_HYPOTHESIS" || lens.evidenceLevel === "L4_INTERPRETIVE_FRAME") && lens.competingHypothesis === undefined) {
      issues.push(contentIssue("C4_EVIDENCE_LEVEL_RULES", target, `${path}.competingHypothesis`, "L3・L4 のレンズには、競合する代替仮説（competingHypothesis）を併記します。"));
    }
    for (const key of ["animationIds", "contrastAnimationIds"] as const) {
      (lens[key] ?? []).forEach((id, animationIndex) => {
        if (context.animationIds !== undefined && !context.animationIds.has(id)) {
          issues.push(contentIssue("C6_REFERENCE_INTEGRITY", target, `${path}.${key}[${String(animationIndex)}]`, `図解「${id}」は animations.json にありません。`));
        }
      });
    }
    (lens.contrastAnimationIds ?? []).forEach((id, animationIndex) => {
      if (lens.animationIds?.includes(id) === true) {
        issues.push(
          contentIssue(
            "C6_REFERENCE_INTEGRITY",
            target,
            `${path}.contrastAnimationIds[${String(animationIndex)}]`,
            `図解「${id}」を、当てはめる図（animationIds）と当てはめない例（contrastAnimationIds）の両方に置いています。どちらか一方にします。`,
          ),
        );
      }
    });
  });

  // C2: カンファレンスの固定ディベート
  syntheticCase.conference.topics.forEach((topic, topicIndex) => {
    topic.fixedDebate.turns.forEach((turn, turnIndex) => {
      unknownFacts(`conference.topics[${String(topicIndex)}].fixedDebate.turns[${String(turnIndex)}].factIds`, turn.factIds);
    });
  });

  // C2: 文中の事実 ID（「（F03）」など）
  for (const [path, text] of textsOf(syntheticCase, "")) {
    if (ID_FIELD.test(path)) {
      continue;
    }
    for (const match of text.matchAll(FACT_MENTION)) {
      if (!factIds.has(match[0])) {
        issues.push(contentIssue("C2_FACT_GROUNDING", target, path, `文中の事実 ID「${match[0]}」は症例の facts にありません。`));
      }
    }
  }

  // C5: 基準軸の優先
  const expectedSafetyFirst = (SAFETY_FIRST_CASE_IDS as readonly SyntheticCaseId[]).includes(syntheticCase.id);
  if (syntheticCase.safetyFirst !== expectedSafetyFirst) {
    issues.push(
      contentIssue(
        "C5_BASELINE_PRIORITY",
        target,
        "safetyFirst",
        expectedSafetyFirst
          ? `${target} は安全・基準軸を最優先する症例です（safetyFirst: true）。`
          : `${target} は安全最優先症例の一覧（C-03・C-06・C-10）にありません（safetyFirst: false）。`,
      ),
    );
  }
  const firstPriority = Math.min(...syntheticCase.interventionMap.map((row) => row.priority));
  const firstRows = syntheticCase.interventionMap.filter((row) => row.priority === firstPriority);
  if (!firstRows.some((row) => row.layer === "baseline_clinical")) {
    issues.push(contentIssue("C5_BASELINE_PRIORITY", target, "interventionMap", "介入マップの第一優先には、基準軸（baseline_clinical）の行を置きます。"));
  }

  // C5・C6: 介入マップの参照先（共通オントロジーのルール 5 を使う）
  if (context.modules !== undefined && context.registry !== undefined) {
    for (const found of validateInterventionMapRefs(interventionRowsOf(syntheticCase), context.modules, context.registry)) {
      const rule = found.path.startsWith("interventionMap[") ? "C6_REFERENCE_INTEGRITY" : "C5_BASELINE_PRIORITY";
      issues.push(contentIssue(rule, found.target, found.path, found.message));
    }
    const audienceOf = new Map(context.registry.apps.map((app) => [app.appId, app.targetAudience]));
    syntheticCase.interventionMap.forEach((row, rowIndex) => {
      row.sisterAppIds.forEach((appId, appIndex) => {
        if (audienceOf.get(appId) === "patient") {
          issues.push(contentIssue("C6_REFERENCE_INTEGRITY", target, `interventionMap[${String(rowIndex)}].sisterAppIds[${String(appIndex)}]`, `姉妹アプリ「${appId}」は当事者向けで、医療者版の介入マップからはつなぎません。`));
        }
      });
    });
  }

  // C7・C8
  issues.push(...guardIssues(target, syntheticCase, ""));
  // C10
  issues.push(...reviewIssues(target, syntheticCase.reviewStatus, "reviewStatus"));

  // 網羅: 5 層・ブリーフの 5 区分・論点ごとの視点
  const lensLayers = new Set(syntheticCase.lenses.map((lens) => lens.layer));
  for (const layer of LENS_LAYERS) {
    if (!lensLayers.has(layer)) {
      issues.push(contentIssue("COVERAGE", target, "lenses", `${LAYER_LABELS[layer].short}（${LAYER_LABELS[layer].name}）のレンズがありません。全 5 層のレンズ枠をそろえます。`));
    }
  }
  const sections = new Set(syntheticCase.facts.map((fact) => fact.section));
  for (const section of FACT_SECTIONS) {
    if (!sections.has(section)) {
      issues.push(contentIssue("COVERAGE", target, "facts", `症例ブリーフの「${FACT_SECTION_LABELS[section]}」に当たる事実がありません。`));
    }
  }
  syntheticCase.conference.topics.forEach((topic, topicIndex) => {
    const perspectives = new Set(topic.fixedDebate.turns.map((turn) => turn.perspective));
    if (perspectives.size < 3) {
      issues.push(contentIssue("COVERAGE", target, `conference.topics[${String(topicIndex)}].fixedDebate.turns`, "固定ディベートには、少なくとも 3 つの異なる視点の発言が必要です。"));
    }
  });
  return issues;
}

// ------------------------------------------------------------------ 図解・出典
function checkAnimation(animation: AnimationDefinition, index: number, sourceKinds: ReadonlyMap<string, EvidenceSource["kind"]>): ContentIssue[] {
  const target = animation.id;
  const path = `animations[${String(index)}]`;
  const issues: ContentIssue[] = [];
  animation.params.forEach((param, paramIndex) => {
    const at = `${path}.params[${String(paramIndex)}]`;
    if (!(param.min < param.max)) {
      issues.push(contentIssue("C9_ANIMATION", target, at, "操作値の min は max より小さくします。"));
      return;
    }
    if (param.default < param.min || param.default > param.max) {
      issues.push(contentIssue("C9_ANIMATION", target, `${at}.default`, "操作値の初期値は min〜max の範囲に置きます。"));
    }
    if (param.step <= 0 || param.step > param.max - param.min) {
      issues.push(contentIssue("C9_ANIMATION", target, `${at}.step`, "操作値の刻み（step）は 0 より大きく、範囲より小さくします。"));
    }
  });
  if (!animation.modelNotice.includes("模式図")) {
    issues.push(contentIssue("C9_ANIMATION", target, `${path}.modelNotice`, "「説明用の模式図」であること（実データや個人の予測ではないこと）を明記します。"));
  }
  animation.sourceIds.forEach((id, sourceIndex) => {
    if (!sourceKinds.has(id)) {
      issues.push(contentIssue("C3_SOURCE_LEDGER", target, `${path}.sourceIds[${String(sourceIndex)}]`, `出典「${id}」は根拠台帳にありません。`));
    }
  });
  issues.push(...guardIssues(target, animation, path), ...reviewIssues(target, animation.reviewStatus, `${path}.reviewStatus`));
  return issues;
}

// ------------------------------------------------------------------ 全体
/** 医療者版の内容をまとめて検査する。 */
export function checkContent(input: ContentSources, options: ContentCheckOptions = {}): ContentReport {
  const requiredCaseIds = options.requiredCaseIds ?? V1_CASE_IDS;
  const issues: ContentIssue[] = [];

  const sourceFile = parseSourceFile(input.sources);
  issues.push(...sourceFile.issues);
  const sources = sourceFile.value?.sources ?? [];
  const sourceKinds = new Map(sources.map((source) => [source.id, source.kind]));

  const animationFile = parseAnimationFile(input.animations);
  issues.push(...animationFile.issues);
  const animations = animationFile.value?.animations ?? [];
  animations.forEach((animation, index) => {
    issues.push(...checkAnimation(animation, index, sourceKinds));
  });
  for (const id of ANIMATION_IDS) {
    if (animationFile.value !== undefined && !animations.some((animation) => animation.id === id)) {
      issues.push(contentIssue("COVERAGE", "animations.json", "animations", `動的図解「${id}」の定義がありません（第 5.2 節の 5 本）。`));
    }
  }

  const moduleFile = parseModuleFile(input.modules);
  const registryFile = parseSisterAppFile(input.sisterApps);
  if (moduleFile.issues.length > 0 || registryFile.issues.length > 0) {
    issues.push(contentIssue("SCHEMA", "data/shared", "", "共通オントロジー（modules.json・sister-apps.json）を読めません。先に validate:ontology で直してください。"));
  }
  const context: CaseContext = {
    sourceKinds,
    animationIds: animationFile.value === undefined ? undefined : new Set(animations.map((animation) => animation.id)),
    registry: registryFile.issues.length > 0 ? undefined : registryFile.value,
    modules: moduleFile.issues.length > 0 ? undefined : moduleFile.value.modules,
  };

  const cases: SyntheticCase[] = [];
  for (const file of input.cases) {
    const parsed = parseCaseFile(file.raw, file.fileName);
    issues.push(...parsed.issues);
    if (parsed.value === undefined) {
      continue;
    }
    if (cases.some((known) => known.id === parsed.value?.id)) {
      issues.push(contentIssue("SCHEMA", parsed.value.id, "id", `症例 ${parsed.value.id} が 2 つのファイルにあります。`));
      continue;
    }
    cases.push(parsed.value);
    issues.push(...checkCase(parsed.value, context));
  }
  cases.sort((a, b) => a.id.localeCompare(b.id));

  for (const id of requiredCaseIds) {
    if (!cases.some((known) => known.id === id) && !input.cases.some((file) => file.fileName === `${id}.json`)) {
      issues.push(contentIssue("COVERAGE", id, "", `症例 ${id} がありません。`));
    }
  }
  if (animationFile.value !== undefined && cases.length > 0) {
    const referenced = new Set(
      cases.flatMap((known) => known.lenses.flatMap((lens) => [...(lens.animationIds ?? []), ...(lens.contrastAnimationIds ?? [])])),
    );
    for (const id of ANIMATION_IDS) {
      if (!referenced.has(id)) {
        issues.push(contentIssue("COVERAGE", id, "", `動的図解「${id}」が、どの症例のレンズからも起動されません（文脈起動）。`));
      }
    }
  }

  return {
    issues,
    summary: {
      cases: cases.map((known) => ({
        id: known.id,
        workingTitle: known.workingTitle,
        batch: known.batch,
        facts: known.facts.length,
        lenses: known.lenses.length,
        topics: known.conference.topics.length,
        medicalReview: known.reviewStatus.medicalReview,
        readerCheck: known.reviewStatus.readerCheck,
      })),
      sources: sources.length,
      animations: animations.length,
      requiredCaseIds,
    },
    cases,
    sources,
    animations,
  };
}

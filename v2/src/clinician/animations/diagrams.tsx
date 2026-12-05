/**
 * 医療者版の動的図解 5 本の SVG 描画と、操作値の意味を文章で伝える説明文（spec/SPEC-clinician-formulation-os.md 第 5.2 節）。
 * - 5 本すべての SVG が「全スライダー値（SmokeDetector の cost 含む）」と「全段階（activeStep 0〜3）」へ
 *   実際に幾何学的に反応する（テストハーネス H3 で検証）。
 * - 文字はモバイル幅でも読めるサイズ（13〜14px）と CSS トークンのみを使用し、色＋形＋文字で色覚多様性に対応。
 */
import type { AnimationId } from "../model/caseTypes.ts";

export interface DiagramProps {
  readonly id: AnimationId;
  readonly values: Readonly<Record<string, number>>;
  readonly activeStep: number;
  readonly staticMode: boolean;
}

const val = (values: Readonly<Record<string, number>>, key: string, fallback: number): number => values[key] ?? fallback;

/** 操作値の現在位置が仕組みにどう効くかを、読み上げ環境でも伝わる平易な文で返す。 */
export function describeAnimationState(id: AnimationId, values: Readonly<Record<string, number>>): string {
  switch (id) {
    case "anim-avoidance-loop": {
      const relief = val(values, "relief", 7);
      const discount = val(values, "discount", 5);
      const loopStrength =
        relief >= 7
          ? "直後の安堵が大きく、確認・回避のループが強く維持されやすい状態です。"
          : relief >= 4
            ? "直後の安堵が中程度で、場面によって確認・回避が繰り返されやすい状態です。"
            : "直後の安堵は小さく、回避による負の強化は弱めです。";
      const futureNote =
        discount >= 7
          ? "先の結果（疲弊や学習機会の喪失）を軽く見やすいため、目先の安堵が優先されやすい傾きです。"
          : "先の結果も視野に入りやすい状態です。";
      return `安堵の大きさ ${String(relief)}/10・先の結果を軽く見る傾き ${String(discount)}/10。${loopStrength}${futureNote}`;
    }
    case "anim-friction-energy": {
      const energy = val(values, "energy", 4);
      const friction = val(values, "friction", 6);
      const diff = energy - friction;
      const outcome =
        diff >= 2
          ? "エネルギーが摩擦を大きく上回り、行動を始めやすい状態です。"
          : diff >= 0
            ? "エネルギーが摩擦をわずかに上回り、条件が整えば始められる状態です。"
            : "エネルギーが摩擦を下回っており、意志の問題ではなく「始める段差」を越えにくい状態です。";
      return `使えるエネルギー ${String(energy)}/10・始めるための摩擦 ${String(friction)}/10。${outcome}`;
    }
    case "anim-smoke-detector": {
      const threshold = val(values, "threshold", 3);
      const cost = val(values, "cost", 8);
      const balance =
        threshold <= 3
          ? "しきい値が低く、誤報は増える一方で見逃しを最小限に抑える設定です。"
          : threshold <= 6
            ? "しきい値が中間で、誤報と見逃しの両方が適度に起きる設定です。"
            : "しきい値が高く、誤報は減りますが本物の危険を見逃すリスクが上がります。";
      const costNote =
        cost >= 7
          ? "見逃しの損失が大きいため、最適しきい値（破線）が低い側へ強く引き寄せられます。"
          : "見逃しの損失が小さめのときは、最適しきい値が中庸寄りへ移ります。";
      return `警報のしきい値 ${String(threshold)}/10・見逃しの損失 ${String(cost)}/10。${balance}${costNote}`;
    }
    case "anim-med-vs-function": {
      const burden = val(values, "burden", 6);
      const support = val(values, "support", 4);
      const balance =
        burden >= 7 && support <= 4
          ? "副作用の負担が重く生活の支えが少ないため、継続と生活機能のバランスが崩れやすい状態です。"
          : support >= 7
            ? "生活を支える手立てが厚く、負担を言葉にしながら釣り合いを探りやすい状態です。"
            : "症状の安定・副作用の負担・生活の支えを並べて評価する局面です。";
      return `副作用の負担 ${String(burden)}/10・生活の支え ${String(support)}/10。${balance}薬の判断は主治医との話し合いで行います。`;
    }
    case "anim-defense-projection": {
      const threat = val(values, "threat", 7);
      const check = val(values, "check", 1);
      const clarity =
        check >= 2
          ? "相手の心を言葉で確かめる回数が増え、思い込みと実際のずれが見えやすくなっています。"
          : threat >= 7
            ? "感じている脅威が強く、観察事実と相手への推測（投影）が混ざりやすい状態です。"
            : "脅威は中程度で、観察事実と推測を切り分ける余地がある状態です。";
      return `感じている脅威 ${String(threat)}/10・言葉で確かめる回数 ${String(check)}/3。${clarity}`;
    }
  }
}

function AvoidanceLoopSvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const relief = val(values, "relief", 7);
  const discount = val(values, "discount", 5);
  const strokeWidth = 1.5 + relief * 0.35;
  const barWidth = Math.round(16 + discount * 10);
  const highlight = (step: number): string => (!staticMode && activeStep === step ? "var(--ai-wash)" : "var(--sheet)");
  const stepBorder = (step: number, fallback: string): string => (!staticMode && activeStep === step ? "var(--ai)" : fallback);

  return (
    <svg className="diagram-svg" viewBox="0 0 360 212" role="img" aria-label="回避と安堵のループの模式図">
      <rect x="10" y="14" width="148" height="58" rx="8" fill={highlight(0)} stroke={stepBorder(0, "var(--ink)")} strokeWidth={!staticMode && activeStep === 0 ? 2.5 : 1.5} />
      <text x="84" y="38" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">1. 不安の上昇</text>
      <text x="84" y="58" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">失敗の予期</text>

      <rect x="202" y="14" width="148" height="58" rx="8" fill={highlight(1)} stroke={stepBorder(1, "var(--ai)")} strokeWidth={!staticMode && activeStep === 1 ? 2.5 : 1.5} />
      <text x="276" y="38" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">2. 確認・回避</text>
      <text x="276" y="58" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">安堵 {relief}/10</text>

      <rect x="202" y="132" width="148" height="64" rx="8" fill={highlight(2)} stroke="var(--kohaku)" strokeWidth={strokeWidth} />
      <text x="276" y="156" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">3. 短い安堵</text>
      <text x="276" y="178" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">強化 {relief}/10</text>

      <rect x="10" y="132" width="148" height="64" rx="8" fill={highlight(3)} stroke={stepBorder(3, "var(--rule-strong)")} strokeWidth={!staticMode && activeStep === 3 ? 2.5 : 1.5} strokeDasharray="4 3" />
      <text x="84" y="154" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">4. 学習機会減</text>
      <rect x="24" y="168" width="120" height="12" rx="4" fill="var(--rule)" />
      <rect x="24" y="168" width={barWidth} height="12" rx="4" fill="var(--kohaku)" />

      <path d="M 158 43 L 196 43" stroke="var(--ink)" strokeWidth="2" />
      <polygon points="194,38 202,43 194,48" fill="var(--ink)" />
      <path d="M 276 72 L 276 126" stroke="var(--ai)" strokeWidth={strokeWidth} />
      <polygon points="271,124 276,132 281,124" fill="var(--ai)" />
      <path d="M 202 164 L 164 164" stroke="var(--kohaku)" strokeWidth={strokeWidth} />
      <polygon points="166,159 158,164 166,169" fill="var(--kohaku)" />
      <path d="M 84 132 L 84 78" stroke="var(--rule-strong)" strokeWidth="2" strokeDasharray="4 3" />
      <polygon points="79,80 84,72 89,80" fill="var(--rule-strong)" />
    </svg>
  );
}

function FrictionEnergySvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const energy = val(values, "energy", 4);
  const friction = val(values, "friction", 6);
  const energyHeight = Math.round(energy * 11);
  const frictionHeight = Math.round(friction * 11);
  const canStart = energy >= friction;
  const focus = (step: number): boolean => !staticMode && activeStep === step;

  return (
    <svg className="diagram-svg" viewBox="0 0 360 198" role="img" aria-label="摩擦とエネルギーの模式図">
      <line x1="20" y1="146" x2="340" y2="146" stroke="var(--rule-strong)" strokeWidth="1.5" />
      <rect
        x="42"
        y={146 - energyHeight}
        width="74"
        height={energyHeight}
        rx="5"
        fill="var(--koke)"
        stroke={focus(0) || focus(1) ? "var(--ink)" : "none"}
        strokeWidth={focus(0) || focus(1) ? 2.5 : 0}
        opacity={focus(1) ? 0.72 : 0.96}
      />
      <text x="79" y="168" textAnchor="middle" fill="var(--ink)" fontSize="13" fontWeight="700">余力 {energy}/10</text>

      <rect
        x="146"
        y={146 - frictionHeight}
        width="74"
        height={frictionHeight}
        rx="5"
        fill="var(--kohaku)"
        stroke={focus(2) || focus(3) ? "var(--ink)" : "none"}
        strokeWidth={focus(2) || focus(3) ? 2.5 : 0}
        opacity={focus(3) ? 0.72 : 0.96}
      />
      <text x="183" y="168" textAnchor="middle" fill="var(--ink)" fontSize="13" fontWeight="700">摩擦 {friction}/10</text>

      <line
        x1="34"
        y1={146 - frictionHeight}
        x2="232"
        y2={146 - frictionHeight}
        stroke="var(--kohaku)"
        strokeWidth={focus(2) ? 2.5 : 1.5}
        strokeDasharray="5 3"
      />

      <rect
        x="244"
        y="34"
        width="104"
        height="88"
        rx="8"
        fill={focus(0) ? "var(--ai-wash)" : canStart ? "var(--ai-wash)" : "var(--kohaku-wash)"}
        stroke={focus(2) || focus(3) ? "var(--ink)" : canStart ? "var(--ai)" : "var(--kohaku)"}
        strokeWidth={focus(2) || focus(3) ? 2.5 : 1.5}
      />
      <text x="296" y="70" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">
        {canStart ? "越えられる" : "届きにくい"}
      </text>
      <text x="296" y="96" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">
        {focus(3) ? "段差を下げる" : canStart ? "始めやすい" : "環境調整へ"}
      </text>
    </svg>
  );
}

function SmokeDetectorSvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const threshold = val(values, "threshold", 3);
  const cost = val(values, "cost", 8);
  const thresholdX = Math.round(64 + threshold * 23);
  // 見逃し損失 cost が大きいほど最適しきい値が左（低い側）へ移動する幾何学的連動
  const optimalX = Math.round(256 - cost * 17);
  const falseAlarmRatio = Math.max(5, Math.min(95, (10 - threshold) * 9 + 5));
  const missRatio = Math.max(5, Math.min(95, threshold * 9 + 5));
  const missHazardHeight = Math.round(14 + cost * 6.5);
  const focus = (step: number): boolean => !staticMode && activeStep === step;

  return (
    <svg className="diagram-svg" viewBox="0 0 360 218" role="img" aria-label="煙探知器の原理の模式図">
      <line x1="20" y1="138" x2="340" y2="138" stroke="var(--rule-strong)" strokeWidth="1.5" />
      <path d="M 28 138 Q 112 28 196 138" fill="var(--ai-wash)" stroke="var(--ai)" strokeWidth={focus(0) ? 3 : 2} />
      <path d="M 164 138 Q 248 28 332 138" fill="var(--hi-wash)" stroke="var(--hi)" strokeWidth={focus(2) ? 3 : 2} />

      {/* 見逃し損失の重み（cost スライダーで高さと最適破線が直接変化） */}
      <rect
        x="296"
        y={138 - missHazardHeight}
        width="28"
        height={missHazardHeight}
        rx="4"
        fill="var(--hi)"
        opacity={focus(2) ? 0.95 : 0.72}
      />
      <text x="310" y={Math.max(24, 132 - missHazardHeight)} textAnchor="middle" fill="var(--hi)" fontSize="13" fontWeight="700">
        損{cost}
      </text>

      {/* cost に応じた理論上の最適しきい値線 */}
      <line
        x1={optimalX}
        y1="40"
        x2={optimalX}
        y2="138"
        stroke="var(--kohaku)"
        strokeWidth={focus(2) || focus(3) ? 3 : 2}
        strokeDasharray="3 3"
      />
      <text x={optimalX} y="154" textAnchor="middle" fill="var(--kohaku)" fontSize="13" fontWeight="700">
        推奨目安
      </text>

      <text x="92" y="48" textAnchor="middle" fill="var(--ink)" fontSize="13" fontWeight="700">安全な場面</text>
      <text x="234" y="48" textAnchor="middle" fill="var(--ink)" fontSize="13" fontWeight="700">本物の危険</text>

      {/* 現在の警報しきい値線 */}
      <line
        x1={thresholdX}
        y1="24"
        x2={thresholdX}
        y2="140"
        stroke="var(--ink)"
        strokeWidth={focus(1) ? 3.5 : 2.5}
        strokeDasharray="6 3"
      />
      <text x={thresholdX} y="18" textAnchor="middle" fill="var(--ink)" fontSize="13" fontWeight="700">
        しきい値 {threshold}
      </text>

      <rect
        x="20"
        y="166"
        width="320"
        height="42"
        rx="6"
        fill={focus(3) ? "var(--ai-wash)" : "var(--paper)"}
        stroke={focus(3) ? "var(--ai)" : "var(--rule)"}
        strokeWidth="1.5"
      />
      <text x="30" y="184" fill="var(--ink)" fontSize="13" fontWeight="700">
        誤報目安 {falseAlarmRatio}% ／ 見逃し目安 {missRatio}%
      </text>
      <text x="30" y="202" fill="var(--ink-soft)" fontSize="13">
        見逃し損失の重み {cost}/10（高いほど低しきい値寄り）
      </text>
    </svg>
  );
}

function MedVsFunctionSvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const burden = val(values, "burden", 6);
  const support = val(values, "support", 4);
  const functionLevel = Math.max(1, Math.min(10, Math.round(5 - burden * 0.45 + support * 0.65)));
  const stabilityLevel = Math.max(2, Math.min(10, Math.round(8 - Math.max(0, burden - 6) * 0.6 + support * 0.2)));

  const rows = [
    { label: "症状の安定", score: stabilityLevel, color: "var(--ai)", step: 0 },
    { label: "副作用の負担", score: burden, color: "var(--kohaku)", step: 1 },
    { label: "生活の支え", score: support, color: "var(--koke)", step: 2 },
    { label: "生活の機能", score: functionLevel, color: "var(--ink)", step: 3 },
  ];

  return (
    <svg className="diagram-svg" viewBox="0 0 360 198" role="img" aria-label="副作用の負担と生活の機能の模式図">
      {rows.map((row, index) => {
        const y = 18 + index * 44;
        const width = Math.round(row.score * 17);
        const focused = !staticMode && activeStep === row.step;
        return (
          <g key={row.label}>
            {focused ? (
              <rect x="6" y={y - 6} width="348" height="36" rx="6" fill="var(--ai-wash)" stroke="var(--ai)" strokeWidth="1.5" />
            ) : null}
            <text x="14" y={y + 16} fill="var(--ink)" fontSize="14" fontWeight={focused ? "700" : "600"}>
              {row.label}
            </text>
            <rect x="136" y={y + 2} width="170" height="20" rx="5" fill="var(--rule)" />
            <rect x="136" y={y + 2} width={width} height="20" rx="5" fill={row.color} />
            <text x="346" y={y + 17} textAnchor="end" fill="var(--ink)" fontSize="14" fontWeight="700">
              {row.score}/10
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function DefenseProjectionSvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const threat = val(values, "threat", 7);
  const check = val(values, "check", 1);
  const fogOpacity = Math.max(0.14, Math.min(0.88, threat * 0.09 - check * 0.18 + 0.15));
  const focus = (step: number): boolean => !staticMode && activeStep === step;

  return (
    <svg className="diagram-svg" viewBox="0 0 360 202" role="img" aria-label="脅威と投影の層構造の模式図">
      <rect
        x="10"
        y="20"
        width="100"
        height="122"
        rx="8"
        fill={focus(0) ? "var(--ai-wash)" : "var(--sheet)"}
        stroke={focus(0) ? "var(--ai)" : "var(--ink)"}
        strokeWidth={focus(0) ? 2.5 : 1.5}
      />
      <text x="60" y="58" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">観察事実</text>
      <text x="60" y="84" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">起きた言動</text>
      <text x="60" y="108" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">事実 ID</text>

      <rect
        x="130"
        y="20"
        width="100"
        height="122"
        rx="8"
        fill="var(--kohaku-wash)"
        stroke={focus(1) || focus(2) ? "var(--ink)" : "var(--kohaku)"}
        strokeWidth={focus(1) || focus(2) ? 3 : 2}
        fillOpacity={fogOpacity}
      />
      <text x="180" y="58" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">内的モデル</text>
      <text x="180" y="84" textAnchor="middle" fill="var(--ink)" fontSize="13">脅威 {threat}/10</text>
      <text x="180" y="108" textAnchor="middle" fill="var(--ink)" fontSize="13">確認 {check}/3</text>

      <rect
        x="250"
        y="20"
        width="100"
        height="122"
        rx="8"
        fill={focus(3) ? "var(--ai-wash)" : "var(--sheet)"}
        stroke={focus(3) ? "var(--ai)" : "var(--rule-strong)"}
        strokeWidth={focus(3) ? 2.5 : 1.5}
        strokeDasharray="4 3"
      />
      <text x="300" y="58" textAnchor="middle" fill="var(--ink)" fontSize="14" fontWeight="700">相手の意図</text>
      <text x="300" y="84" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">未確認領域</text>
      <text x="300" y="108" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">{check >= 2 ? "確認中" : "推測先行"}</text>

      <path d="M 110 81 L 128 81" stroke="var(--ink)" strokeWidth={focus(1) ? 3 : 2} />
      <path d="M 230 81 L 248 81" stroke="var(--kohaku)" strokeWidth={focus(2) || focus(3) ? 3 : 2} strokeDasharray={check >= 2 ? "0" : "4 3"} />
      <text x="180" y="176" textAnchor="middle" fill="var(--ink-soft)" fontSize="13">
        {check >= 2 ? "事実と推測のずれを言葉で確認中" : "脅威が強いほど中央の霧が濃くなる"}
      </text>
    </svg>
  );
}

export function DiagramSvg(props: DiagramProps) {
  switch (props.id) {
    case "anim-avoidance-loop":
      return <AvoidanceLoopSvg {...props} />;
    case "anim-friction-energy":
      return <FrictionEnergySvg {...props} />;
    case "anim-smoke-detector":
      return <SmokeDetectorSvg {...props} />;
    case "anim-med-vs-function":
      return <MedVsFunctionSvg {...props} />;
    case "anim-defense-projection":
      return <DefenseProjectionSvg {...props} />;
  }
}

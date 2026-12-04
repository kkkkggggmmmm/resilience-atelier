/**
 * 医療者版の動的図解 5 本の SVG 描画と、操作値の意味を文章で伝える説明文（spec/SPEC-clinician-formulation-os.md 第 5.2 節）。
 * すべて説明用の模式図であり、実データや個人の予測ではない。
 * 色は CSS トークン（--ink, --ai, --koke, --kohaku, --hi, --rule, --sheet）だけを使い、
 * 昼・夜・印刷のいずれでもコントラストを保ち、形と文字の両方で区別できる設計にする。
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
      const costNote = cost >= 7 ? "見逃しの損失が大きい環境では、低いしきい値側へ調整されやすくなります。" : "";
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

  return (
    <svg className="diagram-svg" viewBox="0 0 360 190" role="img" aria-label="回避と安堵のループの模式図">
      <rect x="12" y="16" width="144" height="48" rx="8" fill={highlight(0)} stroke="var(--ink)" strokeWidth="1.5" />
      <text x="84" y="38" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">1. 不安の上昇</text>
      <text x="84" y="54" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">失敗の予期が高まる</text>

      <rect x="204" y="16" width="144" height="48" rx="8" fill={highlight(1)} stroke="var(--ai)" strokeWidth="1.5" />
      <text x="276" y="38" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">2. 確認・回避</text>
      <text x="276" y="54" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">直後の安堵: {relief}/10</text>

      <rect x="204" y="122" width="144" height="52" rx="8" fill={highlight(2)} stroke="var(--kohaku)" strokeWidth={strokeWidth} />
      <text x="276" y="144" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">3. 短い安堵（強化）</text>
      <text x="276" y="162" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">線の太さ＝強まりやすさ</text>

      <rect x="12" y="122" width="144" height="52" rx="8" fill={highlight(3)} stroke="var(--rule-strong)" strokeWidth="1.5" strokeDasharray="4 3" />
      <text x="84" y="142" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">4. 学習機会の喪失</text>
      <rect x="24" y="152" width="120" height="10" rx="3" fill="var(--rule)" />
      <rect x="24" y="152" width={barWidth} height="10" rx="3" fill="var(--kohaku)" />

      <path d="M 156 40 L 198 40" stroke="var(--ink)" strokeWidth="2" markerEnd="none" />
      <polygon points="196,35 204,40 196,45" fill="var(--ink)" />
      <path d="M 276 64 L 276 116" stroke="var(--ai)" strokeWidth={strokeWidth} />
      <polygon points="271,114 276,122 281,114" fill="var(--ai)" />
      <path d="M 204 148 L 162 148" stroke="var(--kohaku)" strokeWidth={strokeWidth} />
      <polygon points="164,143 156,148 164,153" fill="var(--kohaku)" />
      <path d="M 84 122 L 84 70" stroke="var(--rule-strong)" strokeWidth="2" strokeDasharray="4 3" />
      <polygon points="79,72 84,64 89,72" fill="var(--rule-strong)" />
    </svg>
  );
}

function FrictionEnergySvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const energy = val(values, "energy", 4);
  const friction = val(values, "friction", 6);
  const energyHeight = Math.round(energy * 11);
  const frictionHeight = Math.round(friction * 11);
  const canStart = energy >= friction;

  return (
    <svg className="diagram-svg" viewBox="0 0 360 180" role="img" aria-label="摩擦とエネルギーの模式図">
      <line x1="28" y1="142" x2="332" y2="142" stroke="var(--rule-strong)" strokeWidth="1.5" />
      <rect x="58" y={142 - energyHeight} width="72" height={energyHeight} rx="4" fill="var(--koke)" opacity={!staticMode && activeStep === 1 ? 0.75 : 0.95} />
      <text x="94" y="160" textAnchor="middle" fill="var(--ink)" fontSize="11" fontWeight="700">エネルギー ({energy})</text>

      <rect x="166" y={142 - frictionHeight} width="72" height={frictionHeight} rx="4" fill="var(--kohaku)" opacity={!staticMode && activeStep === 3 ? 0.75 : 0.95} />
      <text x="202" y="160" textAnchor="middle" fill="var(--ink)" fontSize="11" fontWeight="700">開始摩擦 ({friction})</text>

      <line x1="48" y1={142 - frictionHeight} x2="250" y2={142 - frictionHeight} stroke="var(--kohaku)" strokeWidth="1.5" strokeDasharray="4 3" />

      <rect x="260" y="42" width="84" height="72" rx="8" fill={canStart ? "var(--ai-wash)" : "var(--kohaku-wash)"} stroke={canStart ? "var(--ai)" : "var(--kohaku)"} strokeWidth="1.5" />
      <text x="302" y="72" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">{canStart ? "越えられる" : "届きにくい"}</text>
      <text x="302" y="92" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">{canStart ? "開始しやすい" : "段差を下げる"}</text>
    </svg>
  );
}

function SmokeDetectorSvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const threshold = val(values, "threshold", 3);
  const cost = val(values, "cost", 8);
  const thresholdX = Math.round(70 + threshold * 22);
  const falseAlarmRatio = Math.max(5, Math.min(95, (10 - threshold) * 9 + 5));
  const missRatio = Math.max(5, Math.min(95, threshold * 9 + 5));

  return (
    <svg className="diagram-svg" viewBox="0 0 360 185" role="img" aria-label="煙探知器の原理の模式図">
      <line x1="24" y1="128" x2="336" y2="128" stroke="var(--rule-strong)" strokeWidth="1.5" />
      <path d="M 32 128 Q 115 24 198 128" fill="var(--ai-wash)" stroke="var(--ai)" strokeWidth="2" />
      <path d="M 160 128 Q 245 24 328 128" fill="var(--hi-wash)" stroke="var(--hi)" strokeWidth="2" />

      <text x="95" y="44" textAnchor="middle" fill="var(--ink)" fontSize="11" fontWeight="700">安全な場面</text>
      <text x="260" y="44" textAnchor="middle" fill="var(--ink)" fontSize="11" fontWeight="700">本物の危険</text>

      <line x1={thresholdX} y1="22" x2={thresholdX} y2="136" stroke="var(--ink)" strokeWidth={!staticMode && activeStep === 1 ? 3 : 2} strokeDasharray="5 3" />
      <text x={thresholdX} y="16" textAnchor="middle" fill="var(--ink)" fontSize="10" fontWeight="700">しきい値 {threshold}</text>

      <text x="24" y="152" fill="var(--ink-soft)" fontSize="10">誤報の目安（模式）: 高← {falseAlarmRatio}%</text>
      <text x="24" y="170" fill="var(--ink-soft)" fontSize="10">見逃しの目安（模式）: {missRatio}% ・ 見逃し損失の重み: {cost}/10</text>
    </svg>
  );
}

function MedVsFunctionSvg({ values, activeStep, staticMode }: Omit<DiagramProps, "id">) {
  const burden = val(values, "burden", 6);
  const support = val(values, "support", 4);
  const functionLevel = Math.max(1, Math.min(10, Math.round(5 - burden * 0.45 + support * 0.65)));
  const stabilityLevel = Math.max(2, Math.min(10, Math.round(8 - Math.max(0, burden - 6) * 0.6 + support * 0.2)));

  const rows = [
    { label: "症状の安定（模式）", score: stabilityLevel, color: "var(--ai)", step: 0 },
    { label: "副作用の負担（模式）", score: burden, color: "var(--kohaku)", step: 1 },
    { label: "生活の支え（模式）", score: support, color: "var(--koke)", step: 3 },
    { label: "生活の機能（模式）", score: functionLevel, color: "var(--ink)", step: 3 },
  ];

  return (
    <svg className="diagram-svg" viewBox="0 0 360 185" role="img" aria-label="副作用の負担と生活の機能の模式図">
      {rows.map((row, index) => {
        const y = 24 + index * 38;
        const width = Math.round(row.score * 18);
        const focused = !staticMode && activeStep === row.step;
        return (
          <g key={row.label}>
            <text x="12" y={y + 13} fill="var(--ink)" fontSize="11" fontWeight={focused ? "700" : "400"}>
              {row.label}
            </text>
            <rect x="148" y={y} width="180" height="18" rx="4" fill="var(--rule)" />
            <rect x="148" y={y} width={width} height="18" rx="4" fill={row.color} />
            <text x="336" y={y + 13} textAnchor="end" fill="var(--ink)" fontSize="11" fontWeight="700">
              {row.score}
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
  const fogOpacity = Math.max(0.12, Math.min(0.88, (threat * 0.09) - (check * 0.18) + 0.15));

  return (
    <svg className="diagram-svg" viewBox="0 0 360 180" role="img" aria-label="脅威と投影の層構造の模式図">
      <rect x="14" y="28" width="96" height="114" rx="8" fill={!staticMode && activeStep === 0 ? "var(--ai-wash)" : "var(--sheet)"} stroke="var(--ink)" strokeWidth="1.5" />
      <text x="62" y="64" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">観察事実</text>
      <text x="62" y="86" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">起きた言動</text>
      <text x="62" y="106" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">事実 ID</text>

      <rect x="132" y="28" width="96" height="114" rx="8" fill="var(--kohaku-wash)" stroke="var(--kohaku)" strokeWidth="2" fillOpacity={fogOpacity} />
      <text x="180" y="62" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">内的モデル</text>
      <text x="180" y="84" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">脅威: {threat}/10</text>
      <text x="180" y="104" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">確かめ: {check}/3</text>

      <rect x="250" y="28" width="96" height="114" rx="8" fill={!staticMode && activeStep >= 3 ? "var(--ai-wash)" : "var(--sheet)"} stroke="var(--rule-strong)" strokeWidth="1.5" strokeDasharray="4 3" />
      <text x="298" y="64" textAnchor="middle" fill="var(--ink)" fontSize="12" fontWeight="700">相手の意図</text>
      <text x="298" y="86" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">未確認の領域</text>
      <text x="298" y="106" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">{check >= 2 ? "言葉で確認中" : "推測が先行"}</text>

      <path d="M 110 85 L 128 85" stroke="var(--ink)" strokeWidth="2" />
      <path d="M 228 85 L 246 85" stroke="var(--kohaku)" strokeWidth="2" strokeDasharray={check >= 2 ? "0" : "4 3"} />
      <text x="180" y="164" textAnchor="middle" fill="var(--ink-soft)" fontSize="10">
        {check >= 2 ? "事実と推測のずれを確かめやすい状態" : "脅威が強いほど中央の霧（投影）が濃くなる模式"}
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

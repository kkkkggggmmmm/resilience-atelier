/**
 * Step 4: 多視点カンファレンス（spec/SPEC-clinician-formulation-os.md 第 4.2 節）。
 * - 学習者は論点を選ぶだけ（自由記述欄は置かない）。
 * - 4 つの臨床的立場を色＋記号＋ラベルで視覚区別し、「全発言一覧」と「1 発言ずつ読む」を切替可能。
 * - F01〜F14 の参照事実タグをクリック照会可能にし、論点選択と応答を Step 往復でも保持する。
 */
import { useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { requestConferenceDebate, type ConferenceResponse } from "../conference/client.ts";
import {
  EVIDENCE_LABELS,
  PERSPECTIVE_LABELS,
  TOPIC_KIND_LABELS,
  type ConferencePerspective,
  type ConferenceTopic,
  type SyntheticCase,
} from "../model/caseTypes.ts";
import { medicalReviewLabel } from "../model/reviewLabel.ts";
import { FactTagButton } from "./FactTagButton.tsx";

const PERSPECTIVE_MARK: Readonly<Record<ConferencePerspective, string>> = {
  symptom_pharma: "◆",
  behavior_economics: "▲",
  dynamic_development: "■",
  evolution_health: "●",
};

export interface ConferencePanelProps {
  readonly syntheticCase: SyntheticCase;
  readonly endpoint?: string | undefined;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
  readonly controlledTopicId?: string;
  readonly onTopicIdChange?: (topicId: string) => void;
  readonly controlledResponses?: Readonly<Record<string, ConferenceResponse>>;
  readonly onResponsesChange?: (next: Readonly<Record<string, ConferenceResponse>>) => void;
  readonly onInspectFact?: (factId: string) => void;
}

export function ConferencePanel({
  syntheticCase,
  endpoint,
  timeoutMs,
  fetchImpl,
  controlledTopicId,
  onTopicIdChange,
  controlledResponses,
  onResponsesChange,
  onInspectFact,
}: ConferencePanelProps) {
  const topics = syntheticCase.conference.topics;
  const [localTopicId, setLocalTopicId] = useState<string>(topics[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [localResponses, setLocalResponses] = useState<Readonly<Record<string, ConferenceResponse>>>({});
  const [stepByStep, setStepByStep] = useState(false);
  const [visibleTurnCount, setVisibleTurnCount] = useState(1);

  const selectedTopicId = controlledTopicId ?? localTopicId;
  const responsesByTopic = controlledResponses ?? localResponses;

  const setSelectedTopicId = (nextId: string): void => {
    setLocalTopicId(nextId);
    onTopicIdChange?.(nextId);
    setVisibleTurnCount(1);
  };

  const activeTopic: ConferenceTopic | undefined = topics.find((item) => item.id === selectedTopicId) ?? topics[0];
  if (activeTopic === undefined) {
    return null;
  }

  const factMap = new Map(syntheticCase.facts.map((fact) => [fact.id, fact]));
  const currentResponse = responsesByTopic[activeTopic.id];
  const debate = currentResponse?.debate ?? activeTopic.fixedDebate;
  const hasEndpoint = endpoint !== undefined && endpoint.trim() !== "";
  const shownTurns = stepByStep ? debate.turns.slice(0, visibleTurnCount) : debate.turns;

  const handleAskAi = async (): Promise<void> => {
    setLoading(true);
    try {
      const result = await requestConferenceDebate({
        syntheticCase,
        topic: activeTopic,
        endpoint,
        ...(timeoutMs === undefined ? {} : { timeoutMs }),
        ...(fetchImpl === undefined ? {} : { fetchImpl }),
      });
      const merged = { ...responsesByTopic, [activeTopic.id]: result };
      setLocalResponses(merged);
      onResponsesChange?.(merged);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="conference-panel">
      <div className="topic-picker" role="group" aria-label="論点を選ぶ">
        {topics.map((topic) => {
          const active = topic.id === activeTopic.id;
          return (
            <button
              key={topic.id}
              type="button"
              className={active ? "topic-btn is-active" : "topic-btn"}
              aria-pressed={active}
              onClick={() => {
                setSelectedTopicId(topic.id);
              }}
            >
              <span className="topic-btn__kind">{TOPIC_KIND_LABELS[topic.kind]}</span>
              <span className="topic-btn__question">{topic.question}</span>
            </button>
          );
        })}
      </div>

      <div className="conference-status" role="status" aria-live="polite">
        <p className="conference-status__badge">
          {currentResponse?.source === "ai"
            ? "AI 応答（検証ゲート通過・医学レビュー未実施）"
            : `固定ディベート（${medicalReviewLabel(syntheticCase.reviewStatus)}）`}
        </p>
        <p className="conference-status__note">
          {currentResponse?.notice ??
            (hasEndpoint
              ? "固定ディベートを表示しています。必要なら「AI に別の視点を聞く」で検証ゲート付きの応答を試せます。"
              : "AI 中継サーバーは未接続のため、固定ディベートを表示しています。")}
        </p>
        <div className="conference-status__actions">
          {hasEndpoint ? (
            <button
              type="button"
              className="conference-ask-btn"
              disabled={loading}
              onClick={() => {
                void handleAskAi();
              }}
            >
              {loading ? "確認中…" : "AI に別の視点を聞く"}
            </button>
          ) : null}
          <button
            type="button"
            className="case-filter-btn"
            aria-pressed={stepByStep}
            onClick={() => {
              setStepByStep((prev) => !prev);
              setVisibleTurnCount(1);
            }}
          >
            {stepByStep ? "全発言を一覧表示する" : "1 発言ずつ順に読む"}
          </button>
        </div>
      </div>

      <ol className="debate-turns" aria-label="各視点からの発言">
        {shownTurns.map((turn, index) => {
          const evidence = EVIDENCE_LABELS[turn.evidenceLevel];
          return (
            <li
              className={`debate-turn debate-turn--${turn.perspective}`}
              key={`${turn.perspective}-${String(index)}`}
            >
              <div className="debate-turn__head">
                <strong className={`perspective-chip perspective-chip--${turn.perspective}`}>
                  <span aria-hidden="true">{PERSPECTIVE_MARK[turn.perspective]}</span>
                  <span>{PERSPECTIVE_LABELS[turn.perspective]}</span>
                </strong>
                <span className={`evidence-badge evidence-badge--${turn.evidenceLevel}`}>
                  <span className="evidence-badge__code">{evidence.badge}</span>
                  <span>{evidence.name}</span>
                </span>
              </div>
              <p className="debate-turn__statement">{turn.statement}</p>
              <div className="debate-turn__facts">
                <span className="debate-turn__label">参照事実：</span>
                {turn.factIds.map((id) => (
                  <FactTagButton
                    key={id}
                    factId={id}
                    fact={factMap.get(id)}
                    {...(onInspectFact === undefined ? {} : { onInspectFact })}
                  />
                ))}
              </div>
              <p className="debate-turn__falsification">
                <strong>反証の目安：</strong>
                {turn.falsificationCheck}
              </p>
            </li>
          );
        })}
      </ol>

      {stepByStep && visibleTurnCount < debate.turns.length ? (
        <div className="step-actions">
          <button
            type="button"
            className="primary-btn"
            onClick={() => {
              setVisibleTurnCount((prev) => Math.min(debate.turns.length, prev + 1));
            }}
          >
            次の立場の発言を読む（{visibleTurnCount}/{debate.turns.length}）
          </button>
        </div>
      ) : null}

      <div className="conference-summary-grid">
        <section className="conference-box">
          <h3>視点どうしの対立点</h3>
          <ul>
            {debate.tensions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
        <section className="conference-box">
          <h3>反証のために次に確かめる問い</h3>
          <ul>
            {debate.nextQuestions.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  );
}

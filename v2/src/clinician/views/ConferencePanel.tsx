/**
 * Step 4: 多視点カンファレンス（spec/SPEC-clinician-formulation-os.md 第 4.2 節）。
 * - 学習者は論点を選ぶだけ（自由記述欄は置かない）。
 * - 既定ビルドでは固定ディベート（医学レビュー未実施）を表示する。
 * - VITE_CONFERENCE_ENDPOINT が設定されている場合のみ「AI に別の視点を聞く」を表示し、
 *   応答は必ずクライアント側検証ゲートを通し、異常・時間切れ時は理由を添えて固定ディベートへ切り替える。
 */
import { useState } from "react";
import type { FetchLike } from "../../adapters/conferenceTransport.ts";
import { requestConferenceDebate, type ConferenceResponse } from "../conference/client.ts";
import {
  EVIDENCE_LABELS,
  PERSPECTIVE_LABELS,
  TOPIC_KIND_LABELS,
  type ConferenceTopic,
  type SyntheticCase,
} from "../model/caseTypes.ts";

export interface ConferencePanelProps {
  readonly syntheticCase: SyntheticCase;
  readonly endpoint?: string | undefined;
  readonly timeoutMs?: number;
  readonly fetchImpl?: FetchLike;
}

export function ConferencePanel({ syntheticCase, endpoint, timeoutMs, fetchImpl }: ConferencePanelProps) {
  const topics = syntheticCase.conference.topics;
  const [selectedTopicId, setSelectedTopicId] = useState<string>(topics[0]?.id ?? "");
  const [loading, setLoading] = useState(false);
  const [responsesByTopic, setResponsesByTopic] = useState<Readonly<Record<string, ConferenceResponse>>>({});

  const activeTopic: ConferenceTopic | undefined = topics.find((item) => item.id === selectedTopicId) ?? topics[0];
  if (activeTopic === undefined) {
    return null;
  }

  const factMap = new Map(syntheticCase.facts.map((fact) => [fact.id, fact.text]));
  const currentResponse = responsesByTopic[activeTopic.id];
  const debate = currentResponse?.debate ?? activeTopic.fixedDebate;
  const hasEndpoint = endpoint !== undefined && endpoint.trim() !== "";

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
      setResponsesByTopic((prev) => ({ ...prev, [activeTopic.id]: result }));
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
          {currentResponse?.source === "ai" ? "AI 応答（検証ゲート通過・医学レビュー未実施）" : "固定ディベート（医学レビュー未実施）"}
        </p>
        <p className="conference-status__note">
          {currentResponse?.notice ??
            (hasEndpoint
              ? "固定ディベートを表示しています。必要なら「AI に別の視点を聞く」で検証ゲート付きの応答を試せます。"
              : "AI 中継サーバーは未接続のため、固定ディベート（医学レビュー未実施）を表示しています。")}
        </p>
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
      </div>

      <ol className="debate-turns" aria-label="各視点からの発言">
        {debate.turns.map((turn, index) => {
          const evidence = EVIDENCE_LABELS[turn.evidenceLevel];
          return (
            <li className="debate-turn" key={`${turn.perspective}-${String(index)}`}>
              <div className="debate-turn__head">
                <strong className="perspective-chip">{PERSPECTIVE_LABELS[turn.perspective]}</strong>
                <span className={`evidence-badge evidence-badge--${turn.evidenceLevel}`}>
                  <span className="evidence-badge__code">{evidence.badge}</span>
                  <span>{evidence.name}</span>
                </span>
              </div>
              <p className="debate-turn__statement">{turn.statement}</p>
              <div className="debate-turn__facts">
                <span className="debate-turn__label">参照事実：</span>
                {turn.factIds.map((id) => (
                  <span className="fact-tag" key={id} title={factMap.get(id)}>
                    {id}
                  </span>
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

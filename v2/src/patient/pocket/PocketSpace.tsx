/**
 * 空間 1：今すぐポケット（spec/SPEC-patient-skill-studio.md 第 2 節・第 3 節）。
 * - 余力ゼロ〜低でも無入力・1 タップで使える定型一文（初回 30 秒 Aha）と保存済み If-Then（推奨最大 3 枠）。
 * - 「私を支えるもの（PersonalResource）」は origin: "personal_resource" を明示ラベルで視覚区別し、外部へ送信しない。
 * - 「診察で見せる一行」と「支援先」への 1 タップ導線を常設する。
 */
import { useId, useState } from "react";
import { PERSONAL_RESOURCE_KINDS, type PersonalResourceKind } from "../../shared/ontology.ts";
import { RECOMMENDED_POCKET_PIN_LIMIT, type PatientStateSnapshot, type ToneVariantCopy } from "../model/types.ts";
import { PATIENT_SCENARIOS, PERSONAL_RESOURCE_KIND_LABELS } from "../patientData.ts";
import {
  addPersonalResource,
  clearClinicLine,
  removePersonalResource,
  removePocketItem,
  saveClinicLine,
  togglePocketPin,
  upsertPocketItem,
} from "../store/patientStore.ts";
import { ClinicLineCard } from "./ClinicLineCard.tsx";

export interface PocketSpaceProps {
  readonly state: PatientStateSnapshot;
  readonly toneCopy: ToneVariantCopy;
  readonly onStateChange: (next: PatientStateSnapshot) => void;
  readonly onOpenSupport: () => void;
}

export function PocketSpace({ state, toneCopy, onStateChange, onOpenSupport }: PocketSpaceProps) {
  const pocketHeadingId = useId();
  const resourceHeadingId = useId();
  const ifId = useId();
  const thenId = useId();
  const tagId = useId();
  const resKindId = useId();
  const resTitleId = useId();
  const resWhenId = useId();
  const resAltId = useId();

  const [ifText, setIfText] = useState("");
  const [thenText, setThenText] = useState("");
  const [settingTag, setSettingTag] = useState("");
  const [resKind, setResKind] = useState<PersonalResourceKind>("joy");
  const [resTitle, setResTitle] = useState("");
  const [resWhen, setResWhen] = useState("");
  const [resAlt, setResAlt] = useState("");
  const [resError, setResError] = useState("");
  const [feedback, setFeedback] = useState("");

  const pinnedItems = state.pocketItems.filter((item) => item.pinnedInPocket);

  return (
    <div className="patient-space">
      <div className="patient-space__intro">
        <p>{toneCopy.pocketIntro}</p>
        <button type="button" className="patient-btn patient-btn--urgent-outline" onClick={onOpenSupport}>
          つらい・危ないときは支援先へ（119・110・相談窓口）
        </button>
      </div>

      {feedback !== "" ? (
        <p className="patient-status patient-status--notice" role="status">
          {feedback}
        </p>
      ) : null}

      <section className="patient-section" aria-labelledby={pocketHeadingId}>
        <div className="section-head">
          <h2 id={pocketHeadingId}>If-Then ポケット（手元の 1〜{RECOMMENDED_POCKET_PIN_LIMIT} 文）</h2>
          <p className="patient-note">
            「もし［場面］なら、まず［一手］」を 3 件まで手元に留めておけます。3 件を超えた分は消えずに「アトリエの棚」へ静かに移ります。
          </p>
        </div>

        {pinnedItems.length > 0 ? (
          <ul className="pocket-list">
            {pinnedItems.map((item) => (
              <li key={item.id} className="pocket-item">
                <div className="pocket-item__meta">
                  <span className="patient-chip">{item.origin === "own" ? "自分の言葉" : "アトリエの見本から"}</span>
                  {item.settingTag !== undefined ? <span className="patient-chip">{item.settingTag}</span> : null}
                </div>
                <p className="pocket-item__if">
                  <strong>もし：</strong>
                  {item.ifCondition}
                </p>
                <p className="pocket-item__then">
                  <strong>まず：</strong>
                  {item.thenAction}
                </p>
                <div className="patient-btn-row">
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      onStateChange(togglePocketPin(state, item.id));
                      setFeedback("「アトリエの棚」へしまいました（消えていません）。");
                    }}
                  >
                    棚へしまう
                  </button>
                  <button
                    type="button"
                    className="patient-btn"
                    onClick={() => {
                      onStateChange(removePocketItem(state, item.id));
                    }}
                  >
                    消す
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <div className="starter-box">
            <p className="patient-note">まだ登録がなくても、そのまま使える定型の一文です。気に入ったものを 1 タップでポケットへ残せます。</p>
            <ul className="pocket-list">
              {PATIENT_SCENARIOS.starterPocketLines.map((starter) => (
                <li key={starter.id} className="pocket-item pocket-item--starter">
                  <div className="pocket-item__meta">
                    <span className="patient-chip">アトリエの見本（即用）</span>
                    <span className="patient-chip">{starter.settingTag}</span>
                  </div>
                  <p className="pocket-item__if">
                    <strong>もし：</strong>
                    {starter.ifCondition}
                  </p>
                  <p className="pocket-item__then">
                    <strong>まず：</strong>
                    {starter.thenAction}
                  </p>
                  <button
                    type="button"
                    className="patient-btn patient-btn--primary"
                    onClick={() => {
                      onStateChange(
                        upsertPocketItem(state, {
                          origin: "module_derived",
                          sourceModuleId: starter.sourceModuleId,
                          ifCondition: starter.ifCondition,
                          thenAction: starter.thenAction,
                          settingTag: starter.settingTag,
                          pinnedInPocket: true,
                        }),
                      );
                      setFeedback("ポケットへ残しました。");
                    }}
                  >
                    ポケットへ残す
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <details className="patient-details">
          <summary>自分の言葉で If-Then を 1 文追加する</summary>
          <form
            className="patient-form"
            onSubmit={(event) => {
              event.preventDefault();
              if (ifText.trim() === "" || thenText.trim() === "") {
                return;
              }
              onStateChange(
                upsertPocketItem(state, {
                  origin: "own",
                  ifCondition: ifText,
                  thenAction: thenText,
                  settingTag,
                  pinnedInPocket: true,
                }),
              );
              setIfText("");
              setThenText("");
              setSettingTag("");
              setFeedback("自分の If-Then をポケットへ追加しました。");
            }}
          >
            <div className="patient-field">
              <label htmlFor={ifId}>もし（場面・条件）</label>
              <input
                id={ifId}
                type="text"
                value={ifText}
                placeholder="例：職場で急に日付を聞かれたら"
                onChange={(event) => {
                  setIfText(event.target.value);
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={thenId}>まず（一手）</label>
              <input
                id={thenId}
                type="text"
                value={thenText}
                placeholder="例：確認して、午後にお返事します。と伝える"
                onChange={(event) => {
                  setThenText(event.target.value);
                }}
              />
            </div>
            <div className="patient-field">
              <label htmlFor={tagId}>条件ラベル（任意）</label>
              <input
                id={tagId}
                type="text"
                value={settingTag}
                placeholder="例：電話／声が出しにくいとき"
                onChange={(event) => {
                  setSettingTag(event.target.value);
                }}
              />
            </div>
            <button type="submit" className="patient-btn patient-btn--primary">
              自分の If-Then を保存する
            </button>
          </form>
        </details>
      </section>

      <section className="patient-section" aria-labelledby={resourceHeadingId}>
        <div className="section-head">
          <h2 id={resourceHeadingId}>私を支えるもの（PersonalResource）</h2>
          <p className="patient-note">
            あなたがもともと持っている曲・場所・人・習慣の控えです。アトリエの教材とは別枠で扱い、医療者版・外部 AI・姉妹アプリへは一切送りません。
          </p>
        </div>

        {state.personalResources.length > 0 ? (
          <ul className="resource-list">
            {state.personalResources.map((res) => (
              <li key={res.id} className="resource-card">
                <div className="pocket-item__meta">
                  <span className="patient-chip patient-chip--personal">自分の工夫・端末内のみ</span>
                  <span className="patient-chip">{PERSONAL_RESOURCE_KIND_LABELS[res.kind]}</span>
                </div>
                <p className="resource-card__title">{res.title}</p>
                <p className="resource-card__meta">助かるとき：{res.whenUseful}</p>
                {res.fallbackAlternative !== undefined ? (
                  <p className="resource-card__meta">使いにくい日の代わり：{res.fallbackAlternative}</p>
                ) : null}
                <button
                  type="button"
                  className="patient-btn"
                  onClick={() => {
                    onStateChange(removePersonalResource(state, res.id));
                  }}
                >
                  この支えを消す
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="patient-note">まだ登録はありません。好きな曲や落ち着くベンチなど、身近な支えを 1 つ残せます。</p>
        )}

        <form
          className="patient-form"
          onSubmit={(event) => {
            event.preventDefault();
            const added = addPersonalResource(state, {
              kind: resKind,
              title: resTitle,
              whenUseful: resWhen,
              fallbackAlternative: resAlt,
            });
            if (!added.ok) {
              setResError(added.error);
              return;
            }
            setResError("");
            setResTitle("");
            setResWhen("");
            setResAlt("");
            onStateChange(added.value);
            setFeedback("「私を支えるもの」を端末内に保存しました（外部へは送りません）。");
          }}
        >
          <div className="patient-field">
            <label htmlFor={resKindId}>種類</label>
            <select
              id={resKindId}
              value={resKind}
              onChange={(event) => {
                setResKind(event.target.value as PersonalResourceKind);
              }}
            >
              {PERSONAL_RESOURCE_KINDS.map((kind) => (
                <option key={kind} value={kind}>
                  {PERSONAL_RESOURCE_KIND_LABELS[kind]}
                </option>
              ))}
            </select>
          </div>
          <div className="patient-field">
            <label htmlFor={resTitleId}>支えの名前</label>
            <input
              id={resTitleId}
              type="text"
              value={resTitle}
              placeholder="例：好きな曲の一番だけ聴く／駅裏の静かなベンチ"
              onChange={(event) => {
                setResTitle(event.target.value);
              }}
            />
          </div>
          <div className="patient-field">
            <label htmlFor={resWhenId}>いつ・どんなときに助かるか</label>
            <input
              id={resWhenId}
              type="text"
              value={resWhen}
              placeholder="例：夕方に頭がいっぱいなとき"
              onChange={(event) => {
                setResWhen(event.target.value);
              }}
            />
          </div>
          <div className="patient-field">
            <label htmlFor={resAltId}>使いにくいときの代わり（任意）</label>
            <input
              id={resAltId}
              type="text"
              value={resAlt}
              placeholder="例：音がつらい日は窓の外を見る"
              onChange={(event) => {
                setResAlt(event.target.value);
              }}
            />
          </div>
          {resError !== "" ? (
            <p className="patient-error" role="alert">
              {resError}
            </p>
          ) : null}
          <button type="submit" className="patient-btn patient-btn--primary">
            支えを追加する
          </button>
        </form>
      </section>

      <ClinicLineCard
        {...(state.clinicLine === undefined ? {} : { clinicLine: state.clinicLine })}
        onSave={(text, note) => {
          onStateChange(saveClinicLine(state, text, note));
          setFeedback("「診察で見せる一行」を端末内に控えました。");
        }}
        onClear={() => {
          onStateChange(clearClinicLine(state));
          setFeedback("「診察で見せる一行」を消しました。");
        }}
      />
    </div>
  );
}

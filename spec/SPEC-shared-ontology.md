# Spec: レジリエンス・アトリエ v2.0 共通オントロジー＆モジュール対応契約 (`shared-ontology`) — V1

**状態**: Approved v1.0（2026-11-29 正本確定）  
**作成日**: 2026-11-29  
**依存先**: [SPEC-clinician-formulation-os.md](./SPEC-clinician-formulation-os.md)（Approved v1.0）  
**管理境界**: 同一リポジトリ（`kkkkggggmmmm/resilience-atelier`）の開発ブランチ（`v2/phase1`〜）上に `spec/`・`tasks/`・`v2/` として共存配置し、既存の公開職場見本 5 ファイル（`public/`・`vercel.json`・`README.md`）および現行 0.4.0（設計正本 v1.3）は無傷で保全する。

---

## 1. Objective（目的と契約の役割）

医療者版（`clinician-formulation-os`）、当事者版（`patient-skill-studio`）、および姉妹練習アプリ群（`MI practice`、`Sleep アトリエ` 等）の三者を、**個人データの接続・共有を一切行わずに**意味レベルで一貫して結ぶための「共通オントロジー（分類体系・リスク区分・単一原本ペアデータ契約・疎結合連携インターフェース）」を正本化する。

本契約により、以下を構造的に保証する。
1. 医療者が見立てた層・学問仮説と、当事者が使う生活スキル・相談準備が 1 つのモジュール ID で正確に突き合わせられること。
2. 精神病水準・器質性疾患・急性依存離脱・自傷危機・専門トラウマ処理といった高リスク領域が、当事者版で不用意に「自己学習スキル」として露出しないこと。
3. 当事者向けの平易なコピー（広告学・教育学表現）が、医療者側の証拠水準（`L1`〜`L4`）や禁忌から逸脱しないよう自動検証できること。

---

## 2. 3つの分類体系の階層と関係

| 体系 | 型名 | 誰に見えるか | 役割 |
|---|---|---|---|
| **医療者の見立て軸** | `FormulationLayer` | 医療者版 | 基準軸（症候・安全・鑑別）＋5層多学問フレーム（`baseline_clinical`, `L1_body_pharma`〜`L5_evolution_ecology`） |
| **当事者の表の棚（5領域）** | `PatientShelf` | 当事者版（表のナビゲーション） | 専門語や学派を見せず、当事者が目的から直感的に選べる5つの生活領域棚 |
| **編集・検索索引（既存8テーマ）** | `LegacyLifeTheme` | 裏側の索引・横断検索・医療者対応表 | 設計正本 v1.3 の「8つの生活テーマ」を互換・検索タグとして継承（表の強制コース一覧にはしない） |

### 2.1 当事者の表の棚（5つの生活領域モジュール）と既存資産の対応

| `PatientShelf` ID | 当事者向けの棚名称（仮称） | 主に接続する医療者レイヤー | 継承する既存8生活テーマ | 現行 0.4.0 資産（12カード・4教材）の対応 |
|---|---|---|---|---|
| `body_foundation` | **① 身体・睡眠・栄養の土台** | 第1層（身体・生理・睡眠・臨床栄養・運動） | 体と生活の余力 | `make-rest`, `sound-seat` ／ `fit` |
| `mind_space` | **② 思考・感情の余白** | 第2層（CBT・認知・メタ認知）× 第4層（愛着・MBT）× 第5層（進化的警報） | 気持ち・注意・衝動／自分への見方 | `describe`, `compare` ／ `facts`, `cost` |
| `relation_boundary` | **③ 対人・境界** | 第4層（関係・防衛・発達）× 第2層（ABA）× 第5層（環境・安全） | 関係・所属・境界 | `pause`, `one-question`, `ask-wish`, `ask-line`, `company` |
| `action_friction` | **④ 行動・習慣・摩擦デザイン** | 第3層（行動経済学・摩擦・COM-B）× 第2層（ABA）× 第5層（環境調整） | 楽しみ・役割・意味／生活問題・環境・制度／避けていた活動（日常範囲） | `short-visit`, `reschedule` ／ `fit`, `cost` |
| `care_safety` | **⑤ 治療相談・安全計画** | 基準軸（病相・安全・鑑別）× 第1層（薬理・身体鑑別）× 第5層（制度・支援） | 不調への備え・危機時の支え／薬物療法（横断領域） | `support` ／ `medication`・診察で見せる一行・共同クライシスプラン |

---

## 3. 3段階リスク区分（`RiskTier`）の厳格ルール

医療者版で精神病水準・器質性疾患・依存離脱・境界例危機まで本格的に扱う一方、当事者版での安全な利用範囲を機械的に強制するため、**すべてのモジュールに以下の3段階リスク区分を必須付与**する。

| `RiskTier` | 当事者版で許可される体験 | 必須の安全UI要件 | 該当領域の例 |
|---|---|---|---|
| `TIER_1_SELF_SKILL` | 日常セルフスキルとして練習・言い換え・保存・条件ミックス遊び可 | 「今は見送る／同じ手を使う」の対等な選択肢、支援先1操作常設 | 返事の保留、質問を1つに絞る、予定の組み替え、行動摩擦の低減、音や席の配慮、睡眠衛生の基本ヒント |
| `TIER_2_CONDITIONAL_SKILL` | 生活スキルとして練習可だが、**実施前後の体調・安全確認と「合わない時の代案」表示が必須** | 冒頭に「合わない条件・中止してよい条件」と「別案（外へ注意を向ける／休む／頼る）」を固定表示 | 身体注意系（PMR・呼吸）、避けていた日常用事への小さな実験、対人境界の交渉、嗜癖の軽度キュー／摩擦管理（離脱なし前提） |
| `TIER_3_CONSULT_SAFETY_ONLY` | **自己実施・スキル練習・ゲーム演出を禁止**。「治療理解・相談準備（聞きたい一文）・緊急支援」のみ提供 | セルフ練習ステップ・行動課題・ゲーム化をスキーマ検証で禁止。通常相談と緊急連絡（119／支援先）を別見出しで分離 | 精神病水準のうつ病・幻覚/妄想、双極症の急性病相・再発予防の薬剤判断、統合失調症の薬物維持判断、甲状腺/貧血等の器質性疾患疑い、アルコール/薬物の急性離脱、自傷・自殺危機、継続する暴力・威圧、専門トラウマ処理（ERP/PE/CPT/EMDR） |

> **ハードルール**：`TIER_3_CONSULT_SAFETY_ONLY` に属するモジュールへ、セルフ練習フロー・行動実験・ゲーミフィケーション報酬・LLM自由リハーサルを紐づけることは **自動検証（`validate:ontology`）でビルドエラー** とする。

---

## 4. 単一原本ペア管理のデータ契約（Single Source of Truth）

1つのモジュール ID（例：`mod-defer-reply`、`mod-med-consult`）の内部に、医療者向け仕様（`clinicianSpec`）と当事者向けコピー（`patientCopy`）を**必ず対（ペア）で保持**する。これにより、「医療者版では `L4` の作業仮説なのに、当事者版で断定的な治療効果コピーを書いてしまう」等のズレを自動検査できる。

### 4.1 Code Style（TypeScript インターフェース契約）

```ts
import type { EvidenceLevel, FormulationLayer } from "../clinician/model/types";

export type PatientShelf =
  | "body_foundation"
  | "mind_space"
  | "relation_boundary"
  | "action_friction"
  | "care_safety";

export type RiskTier =
  | "TIER_1_SELF_SKILL"
  | "TIER_2_CONDITIONAL_SKILL"
  | "TIER_3_CONSULT_SAFETY_ONLY";

export type LegacyLifeTheme =
  | "body_capacity"
  | "emotion_attention"
  | "self_view"
  | "relation_boundary"
  | "joy_meaning"
  | "environment_system"
  | "avoidance_memory"
  | "crisis_support";

export interface SisterAppLink {
  appId: "mi-practice" | "sleep-atelier" | string;
  displayName: string;
  targetAudience: "clinician" | "patient" | "both";
  topicSlug: string;          // 許可されるのは固定テーマ識別子のみ（個人パラメータ禁止）
  launchUrl?: string;         // 未公開時は undefined（文書参照のみ）
  boundaryNotice: string;     // 例: "別の独立アプリを開きます。入力内容や個人記録は引き継がれません。"
}

export interface SharedModule {
  id: string;                 // 安定kebab-case ID (例: "mod-pause-reply")
  version: string;
  riskTier: RiskTier;
  patientShelf: PatientShelf;
  legacyThemes: readonly LegacyLifeTheme[];
  legacyCardIds?: readonly string[]; // 現行0.4.0の12カードID互換

  clinicianSpec: {
    layers: readonly FormulationLayer[];
    disciplines: readonly string[];
    evidenceLevel: EvidenceLevel;
    sourceIds: readonly string[];
    mechanismSummary: string;
    falsificationCheck: string;
    contraindications: readonly string[]; // 実施を避ける・基準軸優先すべき条件
  };

  patientCopy: {
    headline: string;         // 広告学・生活語に基づく1行見出し
    metaphor?: string;        // 任意の直感比喩（L3/L4由来は断定表現禁止）
    whenUseful: string;
    whenNotToUse: string;     // contraindications と整合させる必須欄
    alternatives: readonly string[]; // 合わない時の代案（休む・頼る・見送る等）
    oneLiners: readonly string[];    // 手元に残せる／相談に使える短い一文
    allowSelfPractice: boolean;      // TIER_3 の場合は必ず false（検証強制）
  };

  sisterApps: readonly SisterAppLink[];
  reviewStatus: {
    medicalReview: "NOT_RUN" | "IN_REVIEW" | "APPROVED";
    readerCheck: "NOT_RUN" | "OBSERVED";
  };
}

/**
 * 本人がもともと持っている暮らしの支え（曲・ベンチ・人・制度・楽しみ等）。
 * 監修済み SharedModule とは別型として分離し、clinicianSpec・証拠水準・採点を持たせない。
 * 端末ローカル専用で、医療者版・外部AI・姉妹アプリへは一切送信しない。
 */
export type PersonalResourceKind = "habit" | "person" | "place" | "joy" | "system";

export interface PersonalResource {
  id: string;
  origin: "personal_resource"; // UI上で「自分の工夫」と「アトリエの見本」を区別するための固定識別子
  kind: PersonalResourceKind;
  title: string;               // 例: "好きな曲の一番だけ聴く" / "駅裏の静かなベンチ"
  whenUseful: string;          // いつ・どんな条件で助かるか
  fallbackAlternative?: string;// 使いにくい時の代わり（例: 音がつらい日は窓の外を見る）
  updatedAt: number;
}
```

### 4.2 医療者版 10 症例との参照整合ルール
- [SPEC-clinician-formulation-os.md](./SPEC-clinician-formulation-os.md) の代表10症例（`C-01`〜`C-10`）の「構造化介入マップ」が指す `moduleId` および `sisterApp.appId` は、必ず本オントロジーの登録レジストリに存在しなければならない。
- 境界例・重篤症例（`C-03` 精神病水準うつ、`C-06` 器質性疾患、`C-10` 継続威圧）で第一優先として接続される当事者モジュールは、必ず `TIER_3_CONSULT_SAFETY_ONLY` に属するモジュールでなければならない。
- `PersonalResource` は当事者版の「自分の道具箱」で `SharedModule` 由来の保存カードと並べて使えるが、常に `origin: "personal_resource"` で視覚区別し、監修済み教材や医療者版データと混同させない。

---

## 5. 姉妹アプリ群との疎結合連携契約（`SisterAppContract`）

| 項目 | 契約ルール |
|---|---|
| **接続方式** | 疎結合のディープリンク（例：`https://<sister-host>/?from=atelier&topic=<topicSlug>`）＋対応 ID レジストリ |
| **データ非送信原則** | URL クエリ・フラグメント・Cookie・Storage のいずれにも、ユーザーID・認証トークン・当事者の保存カード・`PersonalResource`・控え・症例メモを**一切含めない** |
| **明示的境界案内** | 遷移ボタン付近または遷移前確認に `boundaryNotice`（「別の独立アプリを開きます。ここでの操作や控えは引き継がれません。」）を必ず表示する |
| **初期登録アプリ（レジストリ枠）** | `mi-practice`（動機づけ面接・両価性対話の実践：医療者向け）、`sleep-atelier`（睡眠・概日リズムの実践：当事者／医療者参照）。未稼働時はリンク無効・参照ラベルのみ表示とし、リンク切れを起こさない |

---

## 6. Project Structure・Commands・Testing Strategy・Boundaries

### 6.1 Project Structure（同一リポジトリの v2/ サブディレクトリ構成）
```text
v2/data/shared/
  modules/            # SharedModule 単一原本 JSON/YAML 群（既存12カード＋4教材＋v2拡張）
  sister-apps.json    # 姉妹アプリレジストリ（appId, topicSlug, boundaryNotice）
  forbidden-phrases.json # L3/L4・TIER_3 向け禁止断定表現辞書
v2/src/shared/
  ontology.ts         # PatientShelf / RiskTier / SharedModule / PersonalResource / SisterAppLink 型定義
  validators.ts       # 自動整合検査（TIER_3練習禁止、L3/L4断定語チェック、参照整合）
v2/tests/shared/
  ontology.test.ts    # 単一原本ペア整合・禁止違反検知・姉妹アプリURL無害性テスト
```

### 6.2 Commands
```bash
npm run validate:ontology  # 全SharedModule・リスク区分・参照整合・禁止語チェックを一括実行
npm run test:ontology      # validators の境界ケース（TIER_3違反・個人パラメータ混入等）単体テスト
```

### 6.3 Testing Strategy（自動検査で必ず落とす違反パターン）
1. `riskTier === "TIER_3_CONSULT_SAFETY_ONLY"` なのに `patientCopy.allowSelfPractice === true` の場合 → **Fail**。
2. `riskTier === "TIER_2_CONDITIONAL_SKILL"` なのに `whenNotToUse` または `alternatives` が空の場合 → **Fail**。
3. `clinicianSpec.evidenceLevel` が `L3` または `L4` なのに、`patientCopy` に治療効果の断定・病因断定（禁止辞書語）が含まれる場合 → **Fail**。
4. `sisterApps[].launchUrl` や `topicSlug` に許可リスト外の動的パラメータが含まれる場合 → **Fail**。
5. 医療者版 10 症例の介入マップが未登録の `moduleId` または `appId` を参照している場合 → **Fail**。
6. `PersonalResource` が `clinicianSpec` を持つデータ構造へ混入、または外部送信対象に含まれる場合 → **Fail**。

### 6.4 Boundaries（Always / Ask First / Never）
- **Always do**：新モジュール追加時は `clinicianSpec` と `patientCopy` を同一 PR・同一ファイルで対作成し、`validate:ontology` を通す／既存 0.4.0 の12カード ID と8生活テーマへの逆引き互換を保つ／`PersonalResource` と監修済み `SharedModule` を表示ラベルと型で分離する。
- **Ask first**：5つの `PatientShelf` 区分や3段階 `RiskTier` の定義変更、新しい姉妹アプリのレジストリ登録、`TIER_3` モジュールの `TIER_2` への格下げ。
- **Never do**：当事者向けコピーを医療者専門記述からのリアルタイム LLM 自動翻訳で済ませる（必ず人間監修済みの `patientCopy` を原本とする）／姉妹アプリ連携 URL へ個人データ・識別子・保存文・`PersonalResource` を載せる／既存の公開職場見本ファイル（`public/`・`vercel.json`・`README.md`）へ本オントロジーを混入・上書きする。

---

## 7. Success Criteria（Step 2 完了条件）

- 5つの `PatientShelf`、3段階 `RiskTier`、8つの `LegacyLifeTheme`、現行 0.4.0 の12カード＋4教材、本人専用 `PersonalResource`、および医療者版 V1 の10症例（`C-01`〜`C-10`）の対応関係が1つの型契約上で矛盾なく表現されていること。
- 上記の自動違反検知6ルールがすべてテスト可能な仕様として確定していること。
- Step 3（当事者版 `patient-skill-studio`）の設計が、本契約の `SharedModule`・`PersonalResource`・`RiskTier`・`PatientShelf` をそのまま消費できるインターフェースになっていること。

---

## 8. Out of Scope（V2 以降へ退避）

- 姉妹アプリ間での統合アカウント・学習進捗クラウド同期（疎結合・非接続を V1 の原則とする）
- 多言語（英語等）オントロジー翻訳（V1 は日本語成人当事者・医療者向け）
- モジュール間の自動レコメンド重み付け機械学習モデル（V1 はルールベース＋本人の条件選択を基本とする）

---

## 9. Resolved Decisions（2026-11-29 確定記録）

1. **5つの棚の名称扱い**：Step 2 では 5 つの構造区分と ID（`body_foundation` / `mind_space` / `relation_boundary` / `action_friction` / `care_safety`）を確定し、当事者画面上の表示コピーは Step 3（広告学・コピー設計）で磨き直す。
2. **「私を支えるもの」の型分離（案A確定）**：監修済み `SharedModule` とは別枠の **`PersonalResource` 型**（端末ローカル専用・`clinicianSpec` なし・`origin: "personal_resource"` で視覚区別）としてオントロジーに確定組み込み。


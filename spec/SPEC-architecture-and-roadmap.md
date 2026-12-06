# Spec: レジリエンス・アトリエ v2.0 技術アーキテクチャ＆正式リリース・ロードマップ (`architecture-and-roadmap`) — V1

**状態**: Approved v1.1（2026-11-30 v1.0 確定 → 2026-12-05 設計方針改訂：Neon Serverless Postgres ＋ Passkey 優先・認証/復号鍵分離 ＋ 任意同期の別 Origin 分離候補を採用。実クラウド契約・接続・公開は引き続き Ask first / NOT_RUN）  
**作成日**: 2026-11-29（2026-12-05 v1.1 改訂）  
**依存先（すべて Approved v1.0）**:  
- [capability-map.md](./capability-map.md)  
- [SPEC-clinician-formulation-os.md](./SPEC-clinician-formulation-os.md)  
- [SPEC-shared-ontology.md](./SPEC-shared-ontology.md)  
- [SPEC-patient-skill-studio.md](./SPEC-patient-skill-studio.md)  
**関連設計正本（詳細仕様）**: [v2/docs/PRODUCTION_INFRA_DESIGN_DRAFT.md](../v2/docs/PRODUCTION_INFRA_DESIGN_DRAFT.md)  
**管理境界**: 同一リポジトリ（`kkkkggggmmmm/resilience-atelier`）上に `spec/`・`tasks/`・`v2/` を共存配置する。既存の公開職場見本（`main` の `README.md`・`vercel.json`・`public/` 5ファイル）および非公開完全版 0.4.0・図書館 H01・S02 改訂1 は無傷で保全する。

---

## 1. Objective（目的とリリース戦略）

Step 1〜3 で確定した **医療者版（見立てOS）・共通オントロジー・当事者版（スキルアップ・スタジオ）** を、少人数でも安全・低保守・持続可能な形で**日本国内での正式リリース**まで運ぶための技術アーキテクチャ、セキュリティ／法務境界、AI コストモデル、および垂直スライス型の段階的実装ロードマップを正本化する。

- **配信戦略**：**Web（PWA）ファースト ＋ モバイル展開対応**（URL 1つで即時起動・診察室利用に強い PWA を主戦場とし、将来 Capacitor 等で iOS／Android ストア配布へ移行可能なアダプタ分離構造をとる）。配信候補は Cloudflare Pages ＋ Access 候補（preview 別名・直 URL 遮断）。
- **リリース順序**：**医療者版先行リリース型**（完全合成症例のみで法務・安全リスク・DB 不要の医療者版を先に検証・公開し、次いでアカウントレスの当事者ローカル版、最後に十分な監査・実機検証を経たうえで既定無効の任意 E2E 同期を段階展開する）。

---

## 2. システム全体アーキテクチャ（マネージド構成・Origin 分離方針）

```mermaid
flowchart TB
  subgraph CLIENT["クライアント：Web / PWA（TypeScript + Vite + React / Capacitor対応 adapters/）"]
    direction LR
    CLI_UI["医療者版 UI（本番同期時は別Origin分離候補）<br/>10症例・5層レンズ・SVG図解・介入マップ"]
    PAT_UI["当事者版 UI（既定アカウントレス・ローカル完結）<br/>ポケット・3ギア・棚・条件ミックス・4種メディア"]
    LOCAL["ローカルファースト層<br/>Service Worker（/api・/auth非キャッシュ、オフライン支援先）<br/>IndexedDB ＋ Web Crypto v2 E2E暗号化"]
  end

  subgraph EDGE["配信・AI検証ゲート層（別Origin・権限分離）"]
    CDN["Cloudflare Pages ＋ Access候補<br/>静的PWA ＋ 監修済み動画・字幕・静止画CDN"]
    GW["独立 AI 中継（初期未接続 503・DB/Vault権限ゼロ）<br/>・スキーマ＆factId照合<br/>・危機語検知＆即遮断<br/>・レート制限＆キャッシュ<br/>・固定ビューへフォールバック"]
  end

  subgraph DATA["任意同期バックエンド（既定無効・当事者専用 Origin：Neon Serverless Postgres）"]
    AUTH["認証境界（メール不要 Passkey / WebAuthn UV必須）<br/>※認証 subject と復号鍵は完全分離"]
    API["独立同期 API（/api/v1・CSRF/Origin・強ETag CAS・冪等receipt）"]
    DB["Neon Serverless Postgres<br/>（非所有者 NOBYPASSRLS・全8テーブル FORCE RLS・永続tombstone）"]
    CTRL["独立復旧制御面<br/>（recovery_epoch・削除/最新世代台帳・復元DBと分離）"]
  end

  subgraph AI["外部AIモデル（初期未接続・学習利用オプトアウト契約・Ask first）"]
    LLM["構造化出力LLM<br/>（医療者カンファ／当事者言い換え）"]
    MUS["音楽生成API<br/>（任意拡張・初期は端末内Web Audio無音既定）"]
  end

  subgraph EXT["独立アプリ群（オントロジー/IDのみ再利用・データ/ID/鍵非共有）"]
    SIS["MI practice / Sleep アトリエ 等（実リンクは別ゲート）"]
  end

  CLIENT <--> CDN
  CLI_UI -.->|"Ask first接続後：完全合成症例ID＋論点のみ"| GW
  PAT_UI -.->|"Ask first接続後：明示確認済みの1文＋モジュールIDのみ"| GW
  PAT_UI <--> LOCAL
  LOCAL -.->|"任意同期有効化時のみ：KeyringV2＋EncryptedEnvelopeV2"| AUTH
  AUTH <--> API
  API <--> DB
  API <--> CTRL
  GW -.-> LLM
  GW -.-> MUS
  CLI_UI -.->|"topicSlugのみ"| SIS
  PAT_UI -.->|"topicSlugのみ"| SIS
```

### 2.1 モバイル展開（Capacitor）を見据えたフロント設計規律
ブラウザ依存 API を `src/adapters/` に完全隔離し、UI／ドメイン層から直接呼ばない。
- `storageAdapter`（IndexedDB / Capacitor Preferences）
- `cryptoAdapter`（Web Crypto API による PBKDF2-SHA256 鍵導出・AES-GCM-256 v1/v2 AAD 暗号化・ポータブル暗号化バックアップ）
- `syncAdapter`（ローカル専用プレビュー契約）と `remoteSyncAdapter`（リモート専用 `RemoteSyncTransport` 契約。既定未設定・分離設計）
- `notificationAdapter`（Web Push / 将来のローカル通知。デフォルト完全オフ）
- `mediaAdapter` / `audioPacerAdapter`（動画・WebVTT 字幕・既定無音のクライアント生成 Web Audio ペーサー・`prefers-reduced-motion` 検知）
- `externalLinkAdapter`（`tel:119`/`110`・姉妹アプリ疎結合ディープリンク・印刷）

---

## 3. セキュリティ・プライバシー・クライアント側 E2E 暗号化設計

1. **アカウントレス完全動作（ローカルファースト・既存同一 Origin 版の非破壊維持）**
   - 当事者版の全基本機能（If-Then ポケット、`PersonalResource`、アトリエの棚、診察で見せる一行、支援先控え、オフライン利用）は、初回からログイン不要で端末内 IndexedDB のみで完結する。既存の同一 Origin ローカル版（1 タップ切替・オフライン支援先）を破壊せず、任意同期は既定無効とする。
2. **任意同期時のゼロ知識 E2E 暗号化（Neon Serverless Postgres ＋ 独立同期 API）**
   - 機種変更引き継ぎを望む利用者のみ、メール不要の **Passkey（WebAuthn・UV 必須）優先**で任意認証を行う（メール不要 ≠ 個人情報ゼロ。認証復旧コード／予備認証器と 40 文字復号キーは完全分離）。
   - 認証 `subject` と端末内復号鍵 `SyncSession.dataKey` は別物とし、クライアント申告の `subject`／`accountId`／`nickname` を認可根拠にしない。
   - サーバー予約 `vaultId`、再利用不可 UUID `generation`、BIGINT 正の 10 進文字列 `revision`、長さプレフィックス正規符号化による **v2 AAD（PBKDF2-SHA256 600,000 回 ＋ AES-GCM-256）**、不透明強 ETag による 1 トランザクション CAS 更新・原子リセット・全セッション失効・冪等 receipt・永続 tombstone・独立復旧制御面（`recovery_epoch`）を備え、運営者も DB 管理者も中身を復号できない設計とする。
   - 競合（`412`）は両端末のローカル原本を保持し、手動比較・選択・再暗号化とする（無条件 last-write-wins 禁止）。
   - 鍵紛失時は同期開始時の 40 文字リカバリキーで復帰でき、両方紛失した場合もクラウド破棄＋新世代再初期化または端末ローカル継続が可能。
3. **医療者版 ⇔ 当事者版の物理的データ遮断 ＆ Origin 分離方針**
   - 医療者版モジュールから当事者用 IndexedDB ストア・同期アダプタ・同期テーブルへの参照を TypeScript/ESLint 境界テストと Neon PostgreSQL の非所有者 `NOBYPASSRLS` ＋全 8 テーブル `ENABLE + FORCE RLS` ＋複合テナント FK の双方で禁止する。
   - 本番で任意同期を有効化する際は、**当事者専用 Origin・医療者専用 Origin・既存公開見本・AI gateway を別 Origin／別配信権限に分離**し、`__Host-` 同期 Cookie と当事者私的ストアを当事者 Origin のみに隔離する。別 Origin への移行は利用者主導のポータブル暗号化エクスポート／インポートで行う。
4. **AI プロキシの厳格な非学習・非ログ原則（初期未接続）**
   - 外部 LLM は初期未接続（固定ディベート・固定候補で完全動作）とし、将来接続時もデータ学習オプトアウト契約済みの端点のみ採用する。AI gateway に当事者データ、同期 API 権限、DB 権限を一切渡さない。
   - リクエスト本文を永続ログに記録せず、正規化ルート・匿名メトリクスのみを残す。

---

## 4. AI 変動費・レート制限・持続可能性モデル

| 区分 | 含まれる機能 | 課金・制限の扱い |
|---|---|---|
| **完全無料コア**（変動費ゼロ） | 支援先（119/110・控え・印刷・オフライン）、If-Then ポケット、`PersonalResource`、診察で見せる一行、当事者 5 棚全モジュール、仕組みアニメ、監修済み短編動画、医療者 10 症例のマルチレンズ見立て・動的図解・監修済み固定ディベート・構造化介入マップ | **永続完全無料・上限なし**。危機や基本学習に課金壁を絶対に設けない。 |
| **AI 生成枠**（変動費発生） | 医療者「多視点カンファレンス LLM」、当事者「統制型 LLM 言い換え／条件ミックス動的応答」「パーソナル音楽生成」 | 匿名端末／任意アカウントごとに日次・月次レート上限を設定。医療者向け定型論点はサーバーキャッシュでコスト圧縮。上限到達時は**無料の固定ディベート／固定候補／既生成キャッシュへ無摩擦フォールバック**。 |
| **将来の持続財源**（V1.5〜正式運用） | 医療者向けの拡張 AI クレジット・追加症例パック（医療者 Pro 枠）、任意のサポーター支援枠、研究助成・機関導入 | 当事者の無料コアを一切制限せず、外部の任意支援・医療者向け付加価値で変動費を賄う。課金実装前には必ず承認ゲート（Ask First）を通す。 |

---

## 5. 正式リリースに向けた法務・医療倫理・公開ゲート

### 5.1 医療機器プログラム（SaMD）非該当性の設計担保
- **医療者版**：完全合成症例のみを扱う医学教育・自己研鑽ツールであり、実患者の診断・治療・処方決定の支援を行わない。
- **当事者版**：一般向けの心理教育・セルフケア・受診相談準備ツールであり、疾患の診断・治療・予防・再発予測・服薬増減判断を行わない（`TIER_3` は相談準備と緊急連絡先のみ）。
- **公開前必須確認**：一般正式リリース（β→GA）前に、医療法務・薬機法の専門家確認、利用規約・プライバシーポリシー（E2E 暗号化・外部 AI 送信範囲・非学習・削除権）・緊急連絡先出典および PMDA／学会ガイドライン確認日の最終点検を完了させる。

### 5.2 4 層検証ゲート（技術 PASS ≠ 医学承認 ≠ 読者理解 ≠ 公開）
すべてのリリース段階で、①自動技術テスト（型・スキーマ・フォールバック・危機遮断・WCAG 2.2 AA）、②独立精神科専門医による医学レビュー（P3 含む）、③対象者別の形成的読者観察（医療者群・状態別当事者群）、④実機・法務・コスト確認、の 4 状態を別欄で管理し、合算・混同しない。

---

## 6. 段階的実装ロードマップ（医療者版先行リリース・垂直スライス計画）

### 並走保全トラック（既存資産の維持）
- 公開職場見本（`kkkkggggmmmm/resilience-atelier` `003c7fb`）：N02 部分採用 → Claude U02 仕様 → R02／W02 を別系統で継続。
- 現行 0.4.0／図書館 U01：H01（独立医療者確認→読者観察）、S02 改訂1（通常版 P3 医学レビュー）、支援先 `110`/`119` 折り返し修正を非破壊で保全。

### v2.0 開発フェーズ（依存グラフ順・縦切り）

| Phase | スコープ（縦切り成果物） | 完了チェックポイント（Exit Gate） |
|---|---|---|
| **Phase 1：共通基盤＆オントロジー** | 同一リポジトリの開発ブランチ `v2/phase1` 内に `v2/` ワークスペース構築（Vite + TS + React + PWA + `adapters/`）。既存の `public/`・`vercel.json`・`README.md` は無傷保全。`shared-ontology` 型定義・既存 12 カード/4 教材/8 テーマ互換・`PersonalResource`・姉妹アプリレジストリ・`validate:ontology`（6 自動違反検知）および E2E 暗号化アダプタ・医療者/当事者データ分離 lint を実装。 | `typecheck` / `validate:ontology` / `test` / `build` 全 PASS。`git diff main -- public/ vercel.json README.md` が空。医療者・当事者間のデータ遮断ルールが CI で検証される。 |
| **Phase 2：医療者版 V1a（α）** | 代表 5 症例（`C-01`神経症、`C-02`境界例、`C-03`精神病水準うつ、`C-04`双極症、`C-05`統合失調症）、基準軸固定＋5 層マルチレンズ、動的図解 5 本（静止代替付き）、構造化介入マップ、Workers/Cloud Run のハイブリッド統制 LLM 検証ゲート＋固定フォールバックを実装。 | `validate:content`・捏造/障害フォールバック E2E PASS。**独立精神科専門医レビュー（V1a）** および **専攻医〜若手専門医 5 名目安の形成的観察** を通過。 |
| **Phase 3：医療者版 V1b → 医療者版 正式先行リリース** | V1b 5 症例（`C-06`器質性、`C-07`依存症・嗜癖、`C-08`発達障害、`C-09`生活機能回復期、`C-10`独立安全境界例）を追加。招待制βで実機・AI コスト・レート制限・法務文書を確認し、**🎯 医療者版を Web/PWA で正式先行リリース**。 | V1 全 10 症例の独立医学レビュー PASS、実機（iOS/Android/PC）・文字 200%・キーボード確認完了、利用規約・PP・SaMD 非該当整理完了。 |
| **Phase 4：当事者版 V1（α）** | 今すぐポケット（If-Then・`PersonalResource`・診察一行・支援先 1 操作）、おかえり設計、壊れない蓄積、3 ギア、条件ミックス遊び（全 55 ペア）、オプトイン通知、4 種メディア適材適所マッチング（アニメ・監修絵コンテ/動画・統制 LLM 言い換え/危機遮断・既定無音 Web Audio ペーサー）、3 トーンデータ構造（既定ミックス）、**Neon Serverless Postgres ＋ Web Crypto v2 E2E 暗号化任意同期基盤（既定無効）**を実装。 | `validate:patient`（`TIER_3` 隔離・危機遮断・禁止語 0 件）＋オフライン/E2E 暗号化/PostgreSQL RLS テスト PASS。**独立医学レビュー（P3 含む）** および **状態別当事者による形成的読者観察（トーン A/B/C 検証含む）** を通過。 |
| **Phase 5：当事者版 正式リリース ＆ モバイル展開** | 招待制βで実機・VoiceOver/TalkBack・AI コスト・誤読ゼロ・E2E 鍵復帰フロー・別 Origin 同期境界を検証し、**🎯 当事者版を Web/PWA で正式リリース**。運用実績に応じて Capacitor による iOS／Android ストア配布、および `MI practice`／`Sleep アトリエ` の実ディープリンクを開放。 | 当事者版の独立医学レビュー・実機・法務・コストゲート全通過。撤回条件（負担増・誤読・相談遅延）に該当しないことを確認。 |

---

## 7. Risks and Mitigations（主要リスクと軽減策）

| リスク | 影響度 | 軽減策 |
|---|---|---|
| **SaMD（医療機器）境界の誤解・逸脱** | High | 医療者版は完全合成症例固定、当事者版は `TIER_3` 自動隔離＋禁止コピー検査＋公開前の医療法務確認を必須ゲート化。 |
| **E2E 暗号化鍵の紛失によるデータ喪失** | Medium | ローカルファーストで端末に元データを保持しつつ、同期開始時にリカバリキー保管を明確案内。紛失時はクラウド破棄＋ローカルからの再同期導線を用意。 |
| **AI（LLM・音楽生成）の変動費急騰** | High | 固定ディベート・監修動画・仕組みアニメを無料コアとして完全分離し、AI 枠にはレート制限・定型キャッシュ・上限時の無料固定フォールバックを強制。 |
| **同一リポジトリでの公開職場見本（`public/`）破損・非公開評価資材混入** | High | `spec/`・`tasks/`・`v2/` に隔離し、既存の `public/`・`vercel.json`・`README.md` は無変更を自動チェック。非公開の評価票・採点票・患者私的記録はリポジトリへ一切投入しない。 |
| **多学問 10 症例＋動画/アニメ制作・医学レビューの遅延** | High | 医療者版を V1a（5 症例）→ V1b（5 症例）の 2 バッチに分け、まず V1a で縦切り検証・医学レビューを回してから V1b・当事者版へ進む。 |
| **iOS Safari における PWA オフライン・通知制約** | Medium | 支援先とポケットはオフラインキャッシュ＋「紙に控える・印刷」代替を常設。オプトイン通知の本格運用が必要になった段階で Capacitor ネイティブ展開へ移行。 |
| **ヘッダー 1 タップ切替による当事者の医療者領域誤進入・Origin 混線** | Medium | ローカル版は穏やかな戻り標識＋個人データ完全非接続を維持し、任意同期の本番有効化時は当事者専用 Origin・医療者専用 Origin・AI gateway を別 Origin へ分離する（v1.1 決定）。 |

---

## 8. Commands・Boundaries（運用共通契約）

```bash
# v2/ ディレクトリで実行する標準コマンド契約
npm run typecheck           # 全ワークスペース厳格型検査
npm run lint                # ESLint 警告 0 件
npm run validate:all        # validate:ontology + validate:content + validate:patient 一括実行
npm run test                # 全ユニット・境界・同期契約・UXハーネス H3 テスト
npm run verify:w02:pg       # 実ローカル PostgreSQL 16 RLS・複合 FK・合成復旧検証
npm run build               # PWA 本番ビルド（ソースマップ・機密非同梱）
npm run verify:dist         # 本番成果物・SW プリキャッシュ監査
npm run audit:ux            # Harness H1: 実ブラウザ UX 予算・遅延分割・診察室隔離監査
npm run audit:a11y          # Harness H2: WCAG 2.2 AA 実測コントラスト・CDP 色覚多様性監査
npm run test:e2e            # Playwright（狭幅・文字200%・無音・動きを減らす・オフライン・支援先119/110）
```

- **Always do**：新機能・新症例・新モジュールは `validate:all` と自動テストを通過させ、医学レビューと読者観察の状態を独立記録する／既存の `public/`・`vercel.json`・`README.md` への無断変更をゼロに保つ。
- **Ask first**：本番クラウド・API 課金アカウントの作成、有料枠（医療者 Pro 等）の導入、リポジトリ公開設定・デプロイ先（`vercel.json`）の変更、一般正式リリース・ストア申請。
- **Never do**：クライアント秘密鍵や私的データの平文サーバー保存／当事者データの AI 学習利用／非公開の評価問題・採点票・実患者記録のリポジトリ投入／検証未実施の医学・教育効果の断定。

---

## 9. Resolved Decisions（確定記録）

1. **開発リポジトリ構成（2026-11-30）**：リポジトリは分けず、既存リポジトリ `kkkkggggmmmm/resilience-atelier` 内に `spec/`・`tasks/`・`v2/` を共存配置し、既存の `public/`（公開職場見本）と `vercel.json`・`README.md` は無傷で保全する。
2. **技術スタックと実装体制（2026-11-30）**：技術スタックは TypeScript + Vite + React + PWA（Capacitor 対応）を維持し、Phase 1 の実装実行は AI モデル **Claude Fable 5.2**（Claude Code 等）で行う。
3. **Phase 1 引き渡し完了範囲（2026-11-30）**：確定した設計正本群（`spec/`）と Phase 1 詳細実装計画・タスク（`tasks/plan.md`・`tasks/todo.md`・`tasks/HANDOFF_FABLE_5_2.md`）を整備。
4. **安全同期・Origin 分離方針の改訂承認（2026-12-05・v1.1）**：ユーザー承認に基づき、任意同期の DB 基盤を **Neon Serverless Postgres（非所有者 `NOBYPASSRLS` ＋全 8 テーブル `FORCE RLS` ＋独立同期 API・制御面）**、認証を **メール不要 Passkey 優先（認証と復号鍵を完全分離）**、任意同期本番有効化時は **当事者・医療者・公開見本・AI gateway の別 Origin 分離**（既存ローカル同一 Origin 版は非破壊維持・同期既定無効・外部 LLM 初期未接続）とする推奨案（`A / A改 / A / A改`）を正式採用方針として整合した。実クラウド作成・課金・接続・公開および人間/実機/法務ゲートは引き続き未着手（`NOT_RUN`・磨き込み継続）。


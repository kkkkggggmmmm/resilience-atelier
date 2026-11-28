# 挿絵とアイコンの作り方

`public/` に入っている画像は、すべてこのフォルダのスクリプトから作り直せます。ページを見るだけ・配備するだけなら、ここは不要です。

## 挿絵（`public/img/`）

3 つの段階で作ります。

1. **場面を組む（`art/scene.py`、Blender）**　机・書類・手・鉛筆・電話を 3D で置きます。寸法は実物どおりのメートル単位です。「対面」（`face`）と「電話」（`phone`）は同じ机で、同僚の手と鉛筆があるか、電話があるかだけが違います。Blender には絵を仕上げさせず、「どこに何があるか」「その場所の固有の色」「光がどれだけ当たるか」「奥行きと面の向き」を別々の層（パス）として書き出させます。
2. **絵にする（`art/paint.py`）**　層を材料に、鉛筆と水彩の絵に組み立てます。色は紙の上の透明な塗りとして重ね、塗りの縁に絵の具がたまる様子、紙の目に沈む様子、影を別の薄い色で重ねる様子を計算します。輪郭は、物の境目・重なり・折れ目から拾って、鉛筆の線にします。線も塗りも少し揺らしてあり、線と塗りはわずかにずらしてあります。画面の端では塗りが先に終わり、線が少し残ります。
3. **書き出す（`art/build.py`）**　上の 2 つを両方の場面について実行し、ウェブ用の大きさと形式で `public/img/` に保存します。

2 枚の絵は乱数をすべて共有しています（筆むらも紙の目も同じ）。そのため机や書類は 1 画素単位でほぼ一致し、ページで切り替えると、手と電話だけが入れ替わって見えます。`tests/` の検査がこの一致を確かめます。

```bash
python3.13 -m venv .venv && . .venv/bin/activate
pip install -r tools/requirements.txt

python tools/art/build.py                      # 本番の画質。4 コアの CPU で 5 分ほど
python tools/art/build.py --width 1200 --samples 16 --work /tmp/draft --out /tmp/draft/out   # 下書き。20 秒ほど
```

GPU は不要です。途中の描画結果は `build/art/` に置かれます（Git には入れません）。

### よく変えるところ

| 変えたいこと | 場所 |
| --- | --- |
| 物の位置、カメラ、光の向き | `scene.py` の `build()` |
| 書類の罫線や日付欄 | `scene.py` の `form_texture()`。日付欄は青い枠（記入欄の網掛けの色）で、絵に文字や数字は入れません |
| 電話の画面 | `scene.py` の `phone_screen_texture()` |
| 鉛筆の先が指す場所 | `scene.py` の `on_paper(181, 78)`。書類の左上からのミリメートルです |
| 色の濃さ、筆むら、紙の目、線の太さ、端のぼかし | `paint.py` の `paint()` と `compose()` |
| 書き出す大きさ | `build.py` の `WIDTHS` |

### 手について

手は、MakeHuman の基本モデル（hm08）とその標準の骨組みから作っています。どちらも CC0（著作権を放棄して公開されたもの）で、Blender の拡張機能 MPFB に同梱されているデータファイルです。使っているのはデータだけで、MPFB のプログラムは動かしていません。`art/make_hands.py` が右の前腕と手を取り出し、指を曲げて、2 つの形（鉛筆を持つ・机に置く）を `art/assets/` に保存します。手前の左手は、右手を左右反転したものです。

鉛筆を持つ形は、親指・人差し指・中指の腹が鉛筆に触れ、鉛筆が親指の付け根にのり、どこにもめり込まないように、指の角度と鉛筆の向きを数値計算で合わせました。その結果の角度が `make_hands.py` の `POSES` に書いてあります。鉛筆は、書くときのように先の近くを持つのではなく、指し棒のように中ほどを持って寝かせています（先が指より 7.5 cm 前に出ます）。はじめの版は「書いている手」に見えるという指摘を受けて、こう直しました。爪は、指先の背に楕円の印を付け、肌より少し明るく塗っています。

形を変えるときだけ、MPFB の ZIP（<https://extensions.blender.org/add-ons/mpfb/>）を展開し、その中の `data` フォルダを渡して実行します。

```bash
python tools/art/make_hands.py /展開した場所/data
```

## アイコンと共有用の画像

```bash
node tools/icons.mjs     # public/icon.svg から favicon.ico と apple-touch-icon.png
node tools/social.mjs    # public/og.jpg（リンクを共有したときの画像、1200×630）
```

どちらも Playwright の Chromium で描きます（`tests/` で `npm install` と `npx playwright install chromium` を済ませ、`tests/` の中から `node ../tools/icons.mjs` のように実行すると、その Playwright が使われます）。`social.mjs` は題名などを `public/index.html` から読むので、ページと画像の文言がずれません。明朝体は、その機械に入っている日本語の明朝体（ヒラギノ明朝、なければ Noto Serif CJK JP）で描かれます。

## 権利について

- **できあがった画像**（`public/` の中身）は、このリポジトリの持ち主のものです。Blender も MakeHuman も、出力物には権利を主張しません。
- **`art/assets/` の手のデータ**は、CC0 のモデルを加工したものです。
- **`art/scene.py` と `art/make_hands.py`** は Blender をその API（プログラムから操作する窓口）で動かします。Blender はそうしたスクリプトを GPL の対象としているため、この 2 つには GPL-3.0-or-later と明記しています。この 2 つを他の人に配るときは、同じ条件で配る必要があります。画像やページには及びません。
- それ以外のスクリプト（`paint.py` など）は Blender を読み込みません。

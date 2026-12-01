# xpotato-paired-differences

同じ対象の A と B から行ごとに差を作り、その分布・平均・両側 Student t 信頼区間を学ぶ日本語の静的教材です。初期例の A−B は入力順に 2, 3, 1, 4, 0, 2、平均差は 2、標本標準偏差は √2、自由度は 5 です。

## ビルドと検証

Node.js 20 以上で、リポジトリのルートから実行します。パッケージのインストールは不要です。

```sh
node --test tests/model.test.mjs
node scripts/build.mjs
node scripts/build.mjs --check
```

ビルド先は `dist/` です。`index.html`、`style.css`、`model.mjs`、`app.mjs` をそのままコピーします。`--check` は読み取り専用で、名前の集合、通常ファイルであること、各ファイルのバイト一致を調べます。不足・余分・不一致は終了コード 1 です。通常ビルドも出力先に想定外の項目があると停止します。

想定 URL は `/paired-differences/` です。ローカルでのブラウザ検証には、そのパスに `dist/` を割り当てた静的 HTTP 環境を使い、`.mjs` を JavaScript の MIME 型で配信してください。参照はすべて相対 URL です。CSP と noindex は HTML に含まれます。入力後の計算・描画はブラウザ内で行い、アップロード、保存、共有は行いません。

## 入力

1 行に `ID, A, B` の順で入力します。各区切りに半角コンマかタブを使えます。引用符付き CSV、桁区切り、見出し行には対応しません。合成データまたは匿名 ID を使ってください。

- 1〜200 ペア、入力全体は JavaScript の文字列長で 16,384 までです。列の前後の空白と前後の空行を除き、行順はそのままです。エラーの行番号は先頭の空行を含む元の位置です。
- ID は `[A-Za-z0-9_-]` の 1〜24 文字で、大小文字を区別します。重複・欠測・余分な列・途中の空行などがあれば、入力全体の計算を止めます。
- 数値は符号、小数点、指数を使う十進表記で各 64 文字まで。ゼロ、または絶対値が 1e-100 以上 1e9 以下の値を受け付けます。`NA`、空欄、`Infinity` はエラーです。

## モデル API

`src/model.mjs` は DOM に依存しない ES モジュールです。

- `parsePairs(text)` は入力順の `{ id, a, b }` 配列を返します。入力不備は `PairInputError` を送出します。`row` と `column` は 1 始まり、全体にかかわるエラーでは `null` です。
- `pairedSummary(rows, { direction = 'ab', confidence = 0.95 } = {})` はパース済みの行を受け取ります。`'ab'` は A−B、`'ba'` は B−A。信頼水準は数値 `0.9`、`0.95`、`0.99` です。戻り値に `direction, confidence, n, df, differences, mean, sd, se, critical, margin, ci, status` が含まれます。`differences` は入力順の数値配列、`ci` は `{ lower, upper }` または `null` です。
- `status` は `ok`、`single`、`constant` のいずれかです。1 ペアでは `df = 0`、`sd` と `se` は `null`。2 ペア以上で全差が同じなら `sd = se = 0`。どちらも `critical, margin, ci` は `null` です。
- `studentTQuantile(probability, df)` は累積確率に対する符号付き分位点を返します。数値範囲は `1e-12 ≤ probability ≤ 1−1e-12`、整数自由度 1〜199 です。

```js
import { parsePairs, pairedSummary } from './src/model.mjs';
const rows = parsePairs('T01,4,3\nT02,8,5');
const result = pairedSummary(rows, { direction: 'ab', confidence: 0.95 });
// result.mean === 2, result.df === 1
```

## 精度と解釈

入力の十進範囲を確認してから IEEE 754 binary64 に変換します。下限は極小の非ゼロ入力がゼロに変換されることを防ぎ、分散計算に余裕を持たせます。この下限は入力値に対するもので、より小さい行差も保持します。近接した差は共通の基準値を引いて中心化し、和には補償加算を使います。モデルは表示用の丸めをしません。ただし異なる十進数が同じ浮動小数点数になったり、平均差と区間端が同じ表現に丸められたりすることがあります。図の横位置にも画面解像度の制約があります。入力順の表では各行差を `String(number)` で読めます。

区間の対象は選んだ向きの母平均差です。対応の意味、ペア間の独立性、抽出の仕組み、特に小標本での差の近似正規性は利用者が検討します。名目被覆率は反復抽出に対する性質です。区間に 0 を含むことは同等性の証明にはなりません。方法と例外の根拠は [設計記録](docs/adr/0001-paired-student-t.md) にまとめています。

## 独立検証の手順

1. Node のテストで合成例、符号反転、入力境界、微小な差、定数差、自由度 1・2・5・199 の参照値を確認します。
2. 独立した SciPy 環境では、各自由度と各信頼水準 `c` について `scipy.stats.t.ppf((1+c)/2, df)` とモデルの分位点を比較します。目安は絶対誤差 1e-8。合成例の両方向では、SciPy 側でも行差を先に作り、その平均と `std(ddof=1)/sqrt(n)` から両端を復元します。SciPy はアプリの依存関係に含めません。
3. ブラウザの確認手順と DOM の観測点は [動作確認手順](docs/skills/check-paired-differences/SKILL.md) を参照してください。

このファイル一式はツールを使わずに作成しました。テスト、ビルド、ブラウザおよび SciPy での照合は未実行です。

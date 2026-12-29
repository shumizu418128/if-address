# 気合い住所パーサー / if-address

約27万個の if 文で日本の住所や郵便番号を分解し、候補地を [OpenStreetMap](https://www.openstreetmap.org/) に表示します。ブラウザだけで動きます。

## 開発

Node.js 26.15.1（LTS）と pnpm 12.31.0 を使用します。pnpm は初回インストール時に指定の Node.js を取得します。Corepack を使う場合は 0.37.0 を推奨します。

~~~sh
pnpm install --frozen-lockfile
pnpm dev
~~~

- pnpm test で住所・郵便番号と位置照合のテストを実行します。
- pnpm build で生成した dist/ を静的ホスティングに配置できます。pnpm preview で配信内容を確認できます。
- HTTP(S) で開いてください。初回の転送量を抑えるため、配信側で JavaScript の gzip または Brotli 圧縮を推奨します。

## 仕組み

- public/parser.js は元の address.html から展開した住所解析コードです。public/worker.js が Web Worker 内で実行します。
- public/files.json は市区町村別の位置データの索引です。c は町域・街区、h は住居番号の照合に使います。public/data/ の該当ファイルだけを読み込み、Deflate 展開後に直近のデータを最大12件保持します。
- public/areas.json は市区町村の表示範囲です。座標は Web Mercator の世界全体を幅・高さ1に正規化しています。道路・鉄道・行政界の描画データは含みません。
- main.js は入力と候補表示を担当し、Leaflet で地図を表示します。番地を絞れない場合は町域などのおおよその範囲にズームします。代表地点は実際の建物と異なる場合があります。

## 通信とデータ

入力文字列はブラウザ内で解析します。配信元には位置照合用のファイル名、地図配信先には表示範囲に対応するタイル座標が伝わります。地図画像の取得にはインターネット接続が必要です。

地図 © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)。
[タイル利用ポリシー](https://operations.osmfoundation.org/policies/tiles/)に従い、大規模な利用では適切なタイル配信サービスを選んでください。

住所・位置照合データは元の address.html に収録されていたものです。原典および更新日は未確認です。

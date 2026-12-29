# Mozkey for ChromeOS Flex

ChromeOS Flex で、Linux 環境（Crostini）を使わずに日本語を入力するための Chrome 拡張機能です。入力方式は `chrome.input.ime` です。変換は [mozkey](https://github.com/koyasi777/mozkey) の変換エンジンと辞書を WebAssembly にしたもので、拡張機能の中だけで動きます。サーバーには送りません。オフラインで動きます。

この拡張機能は非公式です。Google、Mozc、Mozkey の公式配布物ではありません。Chrome ウェブストアには公開していません。

## できること

- ローマ字をかなにし、かなを漢字に変換する
- Space で変換し、候補を選ぶ
- ライブ変換。待機時間と最小文字数を設定できる
- 句読点の単打確定
- 変換の学習。履歴は端末内に残る
- ユーザー辞書の追加と削除
- 候補ウィンドウの縦横と、1ページの候補数

AI 補正（Zenz / nagamochi）は入っていません。

## ChromeOS Flex への入れ方

1. [Releases](https://github.com/kabukawa/mozkey-chromeos/releases) から `mozkey-chromeos-v0.1.0.zip` をダウンロードする
2. zip を展開する
3. Chrome で `chrome://extensions` を開く
4. デベロッパーモードをオンにする
5. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダを選ぶ
6. 設定の「入力方法」を開き、入力方法を追加する
7. 一覧から Mozkey を追加し、入力方法を Mozkey に切り替える

## 使い方

ローマ字で入力します。たとえば `watashihanihongowohanasu` と打つと、読みは `わたしはにほんごをはなす` になります。

| キー | 動作 |
| --- | --- |
| Space | 変換する。続けて押すと次の候補へ進む |
| Enter | 表示中の文字列を確定する |
| Escape | 変換を取り消し、読みに戻す |
| Backspace | 直前の文字を消す |
| ← → | 変換中の文節を移動する |
| ↑ ↓ | 候補を移動する |

ライブ変換がオンのときは、Space を押さなくても、入力が止まってから漢字かな交じりになります。初期値はオン、待機 228 ms、最小文字数 2 です。

句読点の単打確定は初期値オフです。設定でオンにすると、`、。？！「」` を打った時点で、それまでの文字列を確定します。

設定は拡張機能のオプション画面で変えます。ユーザー辞書も同じ画面で追加・削除します。読みと単語を入れて追加します。

## 注意点

- 非公式です。ストアには出していません。
- 配布 zip の大きさは約 14 MB です。中の辞書 `mozc.data` は約 19 MB、WebAssembly は約 3.1 MB です。
- この環境での初期化時間の中央値は 13.2 ms でした（5 回、範囲 11.9〜33.1 ms）。同じ環境で `わたしはにほんごをはなす` の変換時間の中央値は 2.1 ms でした（5 回、範囲 1.9〜24.3 ms）。初回だけ WebAssembly の読み込みが乗ります。
- AI 補正はありません。
- `chrome.input.ime` は ChromeOS でだけ動きます。このリポジトリの自動テストは、変換エンジンと、キー入力から確定文字列までの処理を確認しています。ChromeOS Flex の実機では、入力方法の追加、候補ウィンドウの表示、キー操作はまだ確認していません。

## ライセンス

BSD-3-Clause です。本文は [LICENSE](LICENSE) です。Mozc、Mozkey、辞書の表記は [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) です。

同梱辞書は Mozkey の OSS 辞書と、リポジトリに入っているサンプル辞書から作っています。デスクトップ版 Mozkey の daily 辞書は入れていません。

## 開発

変換エンジンのビルドには Bazel、Emscripten、Ninja が必要です。

```bash
bash wasm/scripts/build.sh
npm install
npm run build
npm test
```

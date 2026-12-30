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

1. [Releases](https://github.com/kabukawa/mozkey-chromeos/releases) から `mozkey-chromeos-v0.1.5.zip` をダウンロードする
2. zip を展開する
3. Chrome で `chrome://extensions` を開く
4. デベロッパーモードをオンにする
5. 「パッケージ化されていない拡張機能を読み込む」を押し、展開したフォルダを選ぶ
6. 設定で「デバイス」、「キーボードと入力」、「入力設定」を開く
7. 「入力方法を追加」から「Mozkey ひらがな」と「Mozkey 直接入力」の両方を追加する
8. 標準の日本語入力（Google 日本語入力、`nacl_mozc_jp`）を削除する
9. 日本語キーボード（`xkb:jp::jpn`）も削除する
10. 入力方法を「Mozkey ひらがな」にする

ひらがなと直接入力の切り替えは Ctrl+Space です。Ctrl+Space は、直前に使っていた入力方法へ戻します。有効な入力方法がこの二つだけなら、押すたびに「Mozkey ひらがな」と「Mozkey 直接入力」が入れ替わります。Ctrl+Shift+Space は、有効な入力方法を順に切り替えます。この操作は [Chromebook ヘルプのキーボード言語](https://support.google.com/chromebook/answer/1059492?hl=ja) にあります。

「Mozkey ひらがな」を選ぶと、ひらがな入力から始まります。「Mozkey 直接入力」を選ぶと、キーをそのままアプリへ渡します。二つの入力方法は、同じ変換エンジン、同じユーザー辞書、同じ学習を使います。

v0.1.4 から更新するときは、新しい zip を同じフォルダに上書き展開し、`chrome://extensions` で Mozkey の再読み込みを押します。同じフォルダのままなら拡張機能の ID は変わりません。入力方法の ID は `mozkey` から `mozkey_hiragana` と `mozkey_direct` に変わります。再読み込みのあと、上の手順で二つの入力方法を追加し、古い Mozkey が残っていれば外します。ユーザー辞書と学習は `chrome.storage.local` に残ります。フォルダを消して別の場所に入れ直すと、ID が変わり、保存した辞書と学習は引き継がれません。

Mozkey のキーボード配列は `jp` です。`xkb:jp::jpn` ではありません。`xkb:jp::jpn` は日本語キーボードそのものの入力方法 ID で、配列名は `jp` です。標準の日本語入力 `nacl_mozc_jp` も配列 `jp` を使います。

漢字キー（半角/全角）、変換、無変換は、Mozkey の切り替えには使えません。Chromium の `ui/base/ime/ash/input_method_ash.cc` は、キー押下の時点で `VKEY_DBE_SBCSCHAR` と `VKEY_DBE_DBCSCHAR`（半角/全角）、`VKEY_CONVERT`（変換）、`VKEY_NONCONVERT`（無変換）を処理し、そのあと `DispatchKeyEventPostIME` でアプリへ渡します。拡張の `onKeyEvent` には届きません。切り替え先は `chrome/browser/ash/input_method/input_method_manager_impl.cc` が固定しています。変換は `nacl_mozc_jp`、無変換は `xkb:jp::jpn`、半角/全角はその二つを往復します。Mozkey の入力方法 ID は入りません。ChromeOS の設定にも、これらのキーを Mozkey の切り替えへ割り当てる項目はありません。

v0.1.1 では、再読み込みの直後に `Only a single offscreen document may be created` と出て、拡張を読み込めないことがありました。v0.1.2 で直しています。それでもエラーが出たら、もう一度再読み込みしてください。まだ読めない場合は、拡張を削除して同じフォルダから入れ直します。削除して入れ直すと、ユーザー辞書と学習が消えることがあります。同じフォルダの再読み込みでは、この環境では残っていました。

v0.1.1 では、再読み込みの直後に `Only a single offscreen document may be created` と出て、拡張を読み込めないことがありました。v0.1.2 で直しています。それでもエラーが出たら、もう一度再読み込みしてください。まだ読めない場合は、拡張を削除して同じフォルダから入れ直します。削除して入れ直すと、ユーザー辞書と学習が消えることがあります。同じフォルダの再読み込みでは、この環境では残っていました。

## 使い方

ローマ字で入力します。たとえば `watashihanihongowohanasu` と打つと、読みは `わたしはにほんごをはなす` になります。

| キー | 動作 |
| --- | --- |
| Space | 変換する。候補表示中は次の候補へ進む |
| Shift+Space | 候補表示中は前の候補へ戻る |
| Enter | 表示中の文字列を確定する |
| Escape | 変換を取り消し、読みに戻す。ChromeOS の拡張 IME では `key` が `Esc` で届く |
| Backspace | 直前の文字を消す |
| ↑ ↓ | 候補を縦に表示しているときは候補を移動する。横表示のときは文節を移動する。届いた場合の `key` は `Down` / `Up` |
| ← → | 候補を縦に表示しているときは文節を移動する。横表示のときは候補を移動する。届いた場合の `key` は `Left` / `Right` |
| Tab / Shift+Tab | 次の候補、前の候補へ進む |
| 1〜9 | 表示中のページの候補を選んで確定する |
| PageDown / PageUp | 次のページ、前のページへ進む |
| Ctrl+Space | 「Mozkey ひらがな」と「Mozkey 直接入力」を切り替える |
| Ctrl+Shift+Space | 有効な入力方法を順に切り替える |
| Ctrl+Shift+Y | いま選んでいる入力方法のまま、ひらがな入力と直接入力を切り替える。オプション画面に現在の割り当てが出る。未設定なら `chrome://extensions/shortcuts` で設定する |
| `[` / `]` | `「` / `」` を入力する |

直接入力中は、キーをそのままアプリへ渡します。入力方法を切り替えると、未確定の文字と候補ウィンドウは閉じます。補助として、入力方法メニューの「ひらがな」「直接入力」と Ctrl+Shift+Y も残しています。これらは ChromeOS が選んでいる入力方法そのものは変えません。

候補ウィンドウの候補には番号が付き、選択中の候補はハイライトされます。候補をクリックしても確定できます。矢印、Tab、数字が候補表示中に届かないときは、Space と Shift+Space で候補を動かし、Enter で確定します。候補のクリックでも確定できます。

キーが効かないときは、オプション画面の「キー診断」をオンにします。手順ごとに名前を入れて「手順の区切りを入れる」を押してから、そのキーを押します。直近300件に、キー、フォーカス、候補ウィンドウの表示が残ります。文字キーと数字キーは「文字」とだけ残り、入力した文字は記録しません。数字は `code` の `Digit2` などで見ます。矢印は `key` が `Down`、`code` が `ArrowDown` です。「コピー」でテキストとしてコピーできます。一覧にキーも `code` も出ないキーは、Mozkey まで届いていません。

v0.1.3 の実機診断では、届いたキーは文字、Backspace、Space、Enter だけでした。漢字キー、変換、無変換、候補表示中の矢印、Tab、数字は、素通しとしても記録されていません。記録は `onKeyEvent` ごとに行うので、これらのキーは Mozkey の処理より前で止まっています。Chromium の現行コードでは、半角/全角は `VKEY_DBE_SBCSCHAR`、変換は `VKEY_CONVERT`、無変換は `VKEY_NONCONVERT` として、標準の日本語入力 `nacl_mozc_jp` と日本語キーボード `xkb:jp::jpn` の切り替えに使われます。Mozkey の入力方法 ID はその一覧に入っていません。矢印、Tab、数字は配列に依存しません。候補ウィンドウはフォーカスを取らない作りなので、次の診断でフォーカスと候補ウィンドウの記録を見て切り分けます。

Mozkey が受け取る想定の値は次のとおりです。実際に届く値はキーボードと ChromeOS の版で変わることがあります。

| キー | 受け取る `key` | 受け取る `code` |
| --- | --- | --- |
| 半角/全角 | `ZenkakuHankaku`、`Hankaku`、`Zenkaku`、`KanjiMode`。US 配列だと `` ` `` | `Backquote`、`Lang5` |
| 英数 | `Alphanumeric`、`Eisu` | `Lang2` |
| かな | `Hiragana`、`HiraganaKatakana`、`KanaMode` | `KanaMode`、`Lang1` |
| 変換 | `Convert`、`Henkan`。文字が無いときは `key` が空のことがある | `Convert` |
| 無変換 | `NonConvert`、`Muhenkan`。文字が無いときは `key` が空のことがある | `NonConvert` |
| 矢印 | `Down`、`Up`、`Left`、`Right` | `ArrowDown`、`ArrowUp`、`ArrowLeft`、`ArrowRight` |
| Escape | `Esc` | `Escape` |

2025年12月の Chromium issue 467185172 では、拡張の IME で「かな」「英数」を押しても `onKeyEvent` が来ず、登録済みの先頭の入力方法へ切り替わった、と報告されています。この症状が残っている ChromeOS では、英数とかなは Mozkey のモード切り替えに使えません。切り替えは Ctrl+Space を使います。Ctrl+Shift+M は Chrome がプロフィールメニューに使うため、拡張の初期ショートカットにはしません。

ライブ変換がオンのときは、Space を押さなくても、入力が止まってから漢字かな交じりになります。初期値はオン、待機 228 ms、最小文字数 2 です。

句読点の単打確定は初期値オフです。設定でオンにすると、`、。？！「」` を打った時点で、それまでの文字列を確定します。

設定は拡張機能のオプション画面で変えます。ユーザー辞書も同じ画面で追加・削除します。読みと単語を入れて追加します。

## 注意点

- 非公式です。ストアには出していません。
- 配布 zip の大きさは約 14 MB です。中の辞書 `mozc.data` は約 19 MB、WebAssembly は約 3.1 MB です。
- この環境での初期化時間の中央値は 13.2 ms でした（5 回、範囲 11.9〜33.1 ms）。同じ環境で `わたしはにほんごをはなす` の変換時間の中央値は 2.1 ms でした（5 回、範囲 1.9〜24.3 ms）。初回だけ WebAssembly の読み込みが乗ります。
- v0.1.0 では、入力がしばらく止まると拡張機能のサービスワーカーが止まり、次の入力で辞書と WebAssembly を読み直していました。準備ができる前のキーは変換せずに通していました。サービスワーカーを止めてから準備完了までの時間は、この環境で中央値 149 ms でした（5 回、範囲 138〜168 ms）。設定を保存するとワーカーが先に起きるので、その直後は速く感じます。
- v0.1.1 では、変換エンジンをオフスクリーンの文書に置き、サービスワーカーが止まってもエンジンを残します。準備中のキーは捨てず、順番に処理します。サービスワーカーを止めたあと、起こしてから `わたしはにほんごをはなす` の変換結果が返るまでの時間は、中央値 17 ms でした（5 回、範囲 13〜42 ms）。5 回とも結果は `私は日本語を話す` で、止めた直後もエンジンは読み込み済みのままでした。
- AI 補正はありません。
- `chrome.input.ime` は ChromeOS でだけ動きます。このリポジトリの自動テストは、変換エンジンと、キー入力から確定文字列までの処理を確認しています。ChromeOS Flex の実機では、v0.1.0 で入力方法の追加、変換、候補ウィンドウの表示を確認しています。
- Ctrl+Space と Ctrl+Shift+Space は ChromeOS の入力方法切り替えです。英語キーボードなど、Mozkey 以外の入力方法を残していると、Ctrl+Space の戻り先や Ctrl+Shift+Space の順番にそれが入ります。
- 漢字キー、変換、無変換は ChromeOS が先に処理します。標準の日本語入力と日本語キーボードを外しても、Mozkey の `onKeyEvent` には届きません。
- 入力方法メニューと Ctrl+Shift+Y は補助です。Ctrl+Space で選んだ入力方法の名前と、メニューで選んだモードが食い違うことがあります。次にその入力方法へ切り替えると、「Mozkey ひらがな」はひらがな、「Mozkey 直接入力」は直接入力に戻ります。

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

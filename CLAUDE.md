# Q Loop Words（高校生向け英単語・熟語PWA）

- 高校生・大学受験向け。登録なし・サーバーなし・今は無料。素のHTML/CSS/JS（ES Modules）、ビルド不要。
- 参考元は `C:\Users\22aoi\toeic`（Q Loop English）。**そちらは変更しない**（見た目・画面構成だけ流用）。
- 確認：`python -m http.server 8000` → http://localhost:8000 （古い版が出たら Ctrl+Shift+R か別ポート）

## 構成
- `js/app.js` 画面（ホーム／ブロック／モード選択／演習／結果／単語一覧／設定）、`js/store.js` 保存、`js/speech.js` 読み上げ
- `data/vocab.json` ← `data/src/b*.json` を `python scripts/build_vocab.py` で検証・結合して作る
- `data/idioms.json`（熟語2,000語・ID i0001〜）← `data/idiom-src/i*.json` を `python scripts/build_idioms.py` で検証・結合。校閲で直した誤選択肢は `data/idiom-fixes/*.json`（build時に上書き適用）
- 画面：下部タブ ホーム／単語／熟語／英語一覧／設定。`js/app.js` は `K`（'w'単語／'i'熟語）で表示中の種類を切替（`setKind`）。学習状態・記録は単語と同じ `qlw.state`（ID違いで別管理）
- `privacy.html` / `terms.html`（2026-12-17制定。仕様は PDF「機能まとめ」§9 の流用方針）

## 守ること
- 熟語のID（i0001〜）・並びは変えない。熟語音声：英語 `audio/idioms/<ID>.mp3`（`scripts/generate_idiom_word_mp3.py`）、意味 `audio/idiom-meanings/<ID>.mp3`（`scripts/generate_idiom_meaning_mp3.py`、VOICEVOX起動要）。
- localStorage のキーは `qlw.`（Q Loop English の `toeic.` と分ける）。状態は `l`学習中／`c`チェック／`k`覚えた。
- 単語 `id`（w0001〜）は変えない。追加は `data/src/` に新しい `b13.json` 等を足して build（既存IDは保持される）。100語で1ブロック。
- 単語データは本アプリ用のオリジナル。スペル入力・ランキング・バッジ・AI解説・登録必須は入れない。
- `js/` `css/` `index.html` `data/vocab.json` を変えたら `sw.js` の `VERSION` を上げる。新しいファイルは `FILES` にも足す。

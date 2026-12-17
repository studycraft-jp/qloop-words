# Q Loop Words（高校生向け英単語PWA）

- 高校生・大学受験向け。登録なし・サーバーなし・今は無料。素のHTML/CSS/JS（ES Modules）、ビルド不要。
- 参考元は `C:\Users\22aoi\toeic`（Q Loop English）。**そちらは変更しない**（見た目・画面構成だけ流用）。
- 確認：`python -m http.server 8000` → http://localhost:8000 （古い版が出たら Ctrl+Shift+R か別ポート）

## 構成
- `js/app.js` 画面（ホーム／ブロック／モード選択／演習／結果／単語一覧／設定）、`js/store.js` 保存、`js/speech.js` 読み上げ
- `data/vocab.json` ← `data/src/b*.json` を `python scripts/build_vocab.py` で検証・結合して作る
- `privacy.html` / `terms.html`（2026-12-17制定。仕様は PDF「機能まとめ」§9 の流用方針）

## 守ること
- localStorage のキーは `qlw.`（Q Loop English の `toeic.` と分ける）。状態は `l`学習中／`c`チェック／`k`覚えた。
- 単語 `id`（w0001〜）は変えない。追加は `data/src/` に新しい `b13.json` 等を足して build（既存IDは保持される）。100語で1ブロック。
- 単語データは本アプリ用のオリジナル。スペル入力・ランキング・バッジ・AI解説・登録必須は入れない。
- `js/` `css/` `index.html` `data/vocab.json` を変えたら `sw.js` の `VERSION` を上げる。新しいファイルは `FILES` にも足す。

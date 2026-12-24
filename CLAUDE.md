# Q Loop Words（高校生向け英単語・熟語PWA）

- 高校生・大学受験向け。登録なし・サーバーなし・今は無料。素のHTML/CSS/JS（ES Modules）、ビルド不要。
- 参考元は `C:\Users\22aoi\toeic`（Q Loop English）。**そちらは変更しない**（見た目・画面構成だけ流用）。
- 確認：`python -m http.server 8000` → http://localhost:8000 （古い版が出たら Ctrl+Shift+R か別ポート）

## 構成
- `js/app.js` 画面（ホーム／ブロック／モード選択／演習／結果／単語一覧／設定）、`js/store.js` 保存、`js/speech.js` 読み上げ、`js/demo.js` セクション画面のお手本
- `data/vocab.json` ← `data/src/b*.json` を `python scripts/build_vocab.py` で検証・結合して作る
- `data/idioms.json`（熟語2,000語・ID i0001〜）← `data/idiom-src/i*.json` を `python scripts/build_idioms.py` で検証・結合。校閲で直した誤選択肢は `data/idiom-fixes/*.json`（build時に上書き適用）
- 例文穴埋めの選択肢は専用の `dc`（`data/cloze/*.json` → `python scripts/cloze_dc.py apply`。作り方・検査は `docs/CLOZE.md`）。英→日・日→英は `dj` / `de`
- 画面：下部タブ ホーム／単語／熟語／英語一覧／設定。`js/app.js` は `K`（'w'単語／'i'熟語）で表示中の種類を切替（`setKind`）。学習状態・記録は単語と同じ `qlw.state`（ID違いで別管理）
- ホームは単語・熟語の2つの大きなボタン（`renderHome`）。下からのぞくカードは、押すと始まる回の1枚目と同じ語・同じ面にする（`homeNext`／`peek`）。面の色は§の覚えた語数。
- 単語・熟語の一覧（`renderBlocks`）：§を1行ずつ並べ、押すと行の下にやり方と始めるボタンが出る（はじめは続きの§が開いている）。始めると行が問題の画面へ、「お手本と説明を見る」では§の画面（`renderModes`）へ広がり、戻ると元の行へ縮む。色は紺の濃さだけ。枠は開いている§。
- 英語一覧（`renderList`）：単語は「チェック／まだ／覚えた」の3つの箱に分かれ、払った向きの箱へ動く。シートは不透明で、英語（`.w`）だけをシートより上に重ねて意味を隠す。この画面は、覚えた＝緑、チェック＝赤、ほかは紺。
- `privacy.html` / `terms.html`（2026-12-17制定。仕様は PDF「機能まとめ」§9 の流用方針）

## 守ること
- 4択の誤答は、つづりや場面が似た語はよいが、意味が当てはまる語は入れない（同義語・米英のつづり違いも不可）。単語・熟語を足すときも同じ。
- 熟語のID（i0001〜）・並びは変えない。音声は `audio/bundles/` の20語束だけ（`docs/AUDIO.md`）。意味の読みの個別指定は `scripts/reading_overrides.json`。
- localStorage のキーは `qlw.`（Q Loop English の `toeic.` と分ける）。状態は `l`学習中／`c`チェック／`k`覚えた。
- 単語 `id`（w0001〜）は変えない。追加は `data/src/` に新しい `b13.json` 等を足して build（既存IDは保持される）。100語で1ブロック。
- 単語データは本アプリ用のオリジナル。スペル入力・ランキング・バッジ・AI解説・登録必須は入れない。
- `js/` `css/` `index.html` `data/vocab.json` を変えたら `sw.js` の `VERSION` を上げる。新しいファイルは `FILES` にも足す。

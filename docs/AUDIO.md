# Q Loop Words 音声生成記録

2026-12-21〜22（日本時間）に承認済みの1.1倍速設定で生成した。12月22日 00:44 完了。英日各20語の最初の2束は試聴承認されたMP3をそのまま採用した。

| 種類 | 入力件数 | 英語MP3 | 日本語MP3 |
|---|---:|---:|---:|
| 単語 | 8,000 | 400 | 400 |
| 熟語 | 2,000 | 100 | 100 |
| 合計 | 10,000 | 500 | 500 |

MP3は計1,000ファイル、229,864,544バイト。manifest.json は2,964,676バイトで、同梱時の合計は232,829,220バイト。全MP3を再デコードし、全10,000 ID・20,000区間の並び、区間内の音声データ、区間長と語間0.30秒を照合した。失敗・欠け・余りはいずれも0件。

先頭20語（w0001〜w0020）の英日試聴版を合成速度1.1倍で再生成。Piper 1.9.2 と VOICEVOX Nemo 0.26.0 を使用。英語 16.925秒（136,172バイト）、日本語 38.427秒（308,204バイト）。両方のMP3をデコードし、20語の順序と各再生区間、語間0.30秒を照合した。

## 入力

studycraft-jp/qloop-words の data/vocab.json と data/idioms.json の配列順を使う。生成に使用した id・word・meaning とアプリの配列順を全件照合済み。

単語 8,000 件、熟語 2,000 件。ID の欠番・重複・余剰なし。既存の助詞省略処理を適用した後も読み上げ対象の空欄なし。20 件ずつ英日別で計 1,000 束。

## 生成設定

- 英語は Piper en_US-ljspeech-medium。合成時に length_scale を 1/1.1 に指定する。配布元は学習データのライセンスをパブリックドメインと記載している。[モデルカード](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ljspeech/medium/MODEL_CARD)
- 日本語は VOICEVOX Nemo 女性6。起動中のエンジンの /speakers から style ID を取得する。登録名は女声6、スタイルはノーマル、取得した ID は 10006。合成時に speedScale を 1.1 に指定する。生成音声はクレジット表記により商用・非商用で利用可能。[公式利用規約](https://voicevox.hiroshiba.jp/nemo/term/)
- 各語の音量目標は −16 LUFS。出力は 24 kHz、モノラル、64 kbps MP3。語間に 0.30 秒の無音を入れる。マニフェストの start と duration は秒単位で、duration に語間の無音を含めない。

## 実行

この作業フォルダーで実行する。モデルと同じフォルダーに対応する .onnx.json が必要。Nemo の URL は起動中のエンジンに合わせる。

```powershell
python scripts/generate_bundles.py --check-data
python scripts/generate_bundles.py --preview --model "モデルのパス/en_US-ljspeech-medium.onnx" --nemo "http://127.0.0.1:50121"
python scripts/generate_bundles.py --model "モデルのパス/en_US-ljspeech-medium.onnx" --nemo "http://127.0.0.1:50121"
```

音声の出力先は audio/bundles。MP3 をデコードして各束の総サンプル数を照合し、全束の生成後に manifest.json を更新する。

## 検証

Piper 配布版の識別情報はモデルファイルの最終変更コミット bae641d、配布元掲載の ONNX SHA-256 は 6f52a751e2349abe7a76735eb09dc1875298c77ea2342ffd2fef79ff81b87f22。MODEL_CARD は学習データを public domain と記載し、モデル重み単体のライセンスを個別には記載していない。配布リポジトリの表示は MIT。提供された ONNX の SHA-256 が配布元の値と一致した。設定と MODEL_CARD は提供されたテキストを正規ファイル名でも保存した。[モデル配布ページ](https://huggingface.co/rhasspy/piper-voices/blob/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx)

VOICEVOX のマルチエンジン設定は有効。runtime-info.json に登録された通常版エンジンの /speakers には女声6が含まれていなかった。通常版は44話者。Nemo（127.0.0.1:50121）は9話者で、その /speakers 応答で女声6のノーマルを確認した。[配布リリース](https://github.com/VOICEVOX/voicevox_nemo_engine/releases/tag/0.26.0)

テスト信号 20 個で MP3 の生成・再デコード・区間計算を確認した。各信号 0.10 秒、開始間隔 0.40 秒、20 個目の開始位置 7.60 秒。無音を含むMP3全体の測定例は、単語000が英語 −17.75、日本語 −17.46 LUFS、熟語099が英語 −19.21、日本語 −17.14 LUFS。全語の聴感とiPhone Safari・ホーム画面アプリでの再生は未確認。

## 再生側のマージ前確認

ベースは origin/main の 55b4766e61b99c0d09a4e4c19acc278528f0613c。sw.js は v36 から v37 に更新。直近の更新バナーのホーム限定表示、再開ボタン1件表示、一覧行の詳細への導線、聞き流しの未学習フィルターを Edge で確認した。

一覧・詳細・4択・フラッシュカード・聞き流しでの束再生、0.8倍と2倍、次の束の先読み、取得失敗時の対象語だけの読み上げと次回の再試行をローカルの Edge で確認。単語1・20・21番の英日を再生して、切り出したサンプル数とマニフェストの区間長を照合した。

## 日本語の意味の読み修正（2026-12-22）

- 読み上げテキストを162件修正し、該当する日本語束125本（単語100・熟語25）を再生成した。英語束とそれ以外の日本語束は変更していない。
- `clean()` の改訂: 「〜できる」「〜ではある」「〜ではない」「〜ではなく」「〜にもかかわらず」「〜とは対照的に」「〜よりも」は助詞を残す。英字を含む括弧、注記（米・英・形・集合的・原料・範囲）、「〜」「…」で始まる括弧は読まない。「…＋助詞」は除く。語義の括弧は読む。
- ID別の上書き: `scripts/reading_overrides.json`（112件）。`meaning` は生成時点の表示文で、変わると生成が止まる。`kana` は Nemo 0.26.0 女声6で確認した読み。
- 検証: エンジン起動中に `python scripts/check_readings.py`。
- 一部の束の再生成: `python scripts/regenerate_bundles.py <ID> ...`（指定IDを含む日本語束だけを作り直し、manifest を更新する）。
- アプリ内の代替読み上げ（`js/speech.js` の `meaningForSpeech`）は旧規則のまま。

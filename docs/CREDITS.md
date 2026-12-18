# 音声クレジット・生成手順

## 英単語の読み上げ（audio/words/）
- 全6,000語を Piper TTS で事前生成した固定MP3。`audio/words/<英単語（小文字）>.mp3`。Q Loop English（`~/toeic` の `generate_vocab_en_mp3.py`）と同じ設定。
- 生成: `python scripts/generate_word_mp3.py`（未生成分のみ。`--force` で作り直し）。要 `piper-tts`・`imageio-ffmpeg`。
- モデル: `en_US-lessac-medium`（rhasspy/piper-voices、単一話者、Piper既定の合成設定）。
- 変換: ffmpeg で 48kbps / 22050Hz / モノラル、末尾に0.05秒の無音を付与。
- 単語を追加したら上のスクリプトを再実行すれば差分だけ生成される。MP3が無い単語はブラウザの音声合成にフォールバック。
- ライセンス注記（Q Loop English の `docs/CREDITS.md` と同じ状況）: Piper本体はGPL-3.0-or-later表記（piper-tts 1.9.2）。lessacモデルの学習データは Lessac Blizzard 2013（研究用データの個別契約）。生成MP3の再配布条件は未確認。公開・商用化の前に要確認。

## 例文音声
未生成（容量が大きいため見送り）。

# 音声クレジット・生成手順

## 20語束ね版（audio/bundles/）

英語は Piper en_US-ljspeech-medium、日本語は **VOICEVOX Nemo**（女声6・ノーマル）。いずれも1.1倍速で生成。生成設定と検証記録は [AUDIO.md](AUDIO.md) を参照。

## 英単語の読み上げ（audio/words/）
- 全8,000語を Piper TTS で事前生成した固定MP3。`audio/words/<英単語（小文字）>.mp3`。Q Loop English（`~/toeic` の `generate_vocab_en_mp3.py`）と同じ設定。
- 生成: `python scripts/generate_word_mp3.py`（未生成分のみ。`--force` で作り直し）。要 `piper-tts`・`imageio-ffmpeg`。
- モデル: `en_US-lessac-medium`（rhasspy/piper-voices、単一話者、Piper既定の合成設定）。
- 変換: ffmpeg で 48kbps / 22050Hz / モノラル、末尾に0.05秒の無音を付与。
- 単語を追加したら上のスクリプトを再実行すれば差分だけ生成される。MP3が無い単語はブラウザの音声合成にフォールバック。
- ライセンス注記（Q Loop English の `docs/CREDITS.md` と同じ状況）: Piper本体はGPL-3.0-or-later表記（piper-tts 1.9.2）。lessacモデルの学習データは Lessac Blizzard 2013（研究用データの個別契約）。生成MP3の再配布条件は未確認。公開・商用化の前に要確認。

## 日本語の意味の読み上げ（audio/meanings/）
- 全8,000語の意味を VOICEVOX で事前生成した固定MP3。`audio/meanings/<単語ID>.mp3`（聞き流し用）。Q Loop English（`~/toeic` の `generate_vocab_ja_voicevox.py`）と同じ話者・設定。
- 話者: **VOICEVOX:No.7**（ノーマル、speaker 29）。クレジット表記「VOICEVOX:No.7」は `terms.html` に掲載。
- 生成: VOICEVOX を起動（http://127.0.0.1:50021）して `python scripts/generate_meaning_mp3.py`（未生成分のみ。`--force` で作り直し。`i/n` を付けると分割並列実行）。エンジンが遅く約0.5件/秒（全件で数時間）。
- 読み上げ文: `meaning` から「〜」を除き、`/`・`;` を「、」に置換。変換は ffmpeg で 48kbps / 24000Hz / モノラル、末尾に0.05秒の無音。
- MP3が無い語はブラウザの音声合成にフォールバック。
- ライセンス: 表記は個人の非商用利用についての指定に合わせた。商用利用はNo.7の条件を要確認。[VOICEVOX音声モデル規約](https://github.com/VOICEVOX/voicevox_vvm/blob/main/TERMS.txt)・[No.7公式](https://voiceseven.com/)・[VOICEVOXソフトウェア利用規約](https://voicevox.hiroshiba.jp/term/)

## 熟語の読み上げ（audio/idioms/・audio/idiom-meanings/）
- 熟語2,000語も単語と同じ方式。英語は Piper TTS（en_US-lessac-medium、48kbps/22050Hz/モノラル）で `audio/idioms/<ID>.mp3`（`scripts/generate_idiom_word_mp3.py`）、日本語の意味は VOICEVOX:No.7（speaker 29）で `audio/idiom-meanings/<ID>.mp3`（`scripts/generate_idiom_meaning_mp3.py`、読み上げ文は単語と同じ clean() で助詞を省く）。ライセンス注記は単語と同じ。

## 例文音声
未生成（容量が大きいため見送り）。

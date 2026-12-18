"""data/vocab.json の全単語の英語読み上げMP3を Piper TTS で生成する（Q Loop English と同じ方式）。

モデル: en_US-lessac-medium（単一話者・Piper既定設定）。48kbps / 22050Hz / モノラル MP3。
出力: audio/words/<英単語（小文字）>.mp3 。既にあるファイルはスキップ（--force で作り直し）。

使い方:  python scripts/generate_word_mp3.py [--force]
必要:    pip install piper-tts imageio-ffmpeg
"""
import json, shutil, subprocess, sys, tempfile, urllib.request, wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "audio" / "words"
MODEL_DIR = Path(tempfile.gettempdir()) / "piper-models"
VOICE = "en_US-lessac-medium"
URL = f"https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/lessac/medium/{VOICE}.onnx"


def ffmpeg():
    exe = shutil.which("ffmpeg")
    if exe:
        return exe
    import imageio_ffmpeg
    return imageio_ffmpeg.get_ffmpeg_exe()


def main():
    from piper.voice import PiperVoice
    force = "--force" in sys.argv
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    onnx, cfg = MODEL_DIR / f"{VOICE}.onnx", MODEL_DIR / f"{VOICE}.onnx.json"
    if not onnx.exists(): urllib.request.urlretrieve(URL, onnx)
    if not cfg.exists(): urllib.request.urlretrieve(URL + ".json", cfg)
    voice = PiperVoice.load(str(onnx), config_path=str(cfg))
    ff = ffmpeg()
    words = sorted({w["word"].strip().lower() for w in json.loads((ROOT / "data" / "vocab.json").read_text(encoding="utf-8"))})
    OUT.mkdir(parents=True, exist_ok=True)
    n = 0
    with tempfile.TemporaryDirectory() as tmp:
        for i, w in enumerate(words, 1):
            mp3 = OUT / f"{w}.mp3"
            if mp3.exists() and not force: continue
            wav = Path(tmp) / "x.wav"
            with wave.open(str(wav), "wb") as wf:
                voice.synthesize_wav(w, wf)
            subprocess.run([ff, "-y", "-i", str(wav), "-ac", "1", "-ar", "22050", "-b:a", "48k",
                            "-af", "apad=pad_dur=0.05", str(mp3)], check=True, capture_output=True)
            n += 1
            if n % 500 == 0: print(f"{n} ({i}/{len(words)}) {w}", flush=True)
    print(f"Done: {n} generated, {len(words)} words total")


if __name__ == "__main__":
    main()

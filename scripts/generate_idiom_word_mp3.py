"""data/idioms.json の全熟語の英語読み上げMP3を Piper TTS で生成する（単語と同じ設定: generate_word_mp3.py）。

モデル: en_US-lessac-medium。48kbps / 22050Hz / モノラル MP3、末尾0.05秒の無音。
出力: audio/idioms/<熟語ID>.mp3（既存はスキップ。--force で作り直し）
"""
import json, subprocess, sys, tempfile, urllib.request, wave
from pathlib import Path
from generate_word_mp3 import ffmpeg, MODEL_DIR, VOICE, URL

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "audio" / "idioms"

def main():
    from piper.voice import PiperVoice
    force = "--force" in sys.argv
    MODEL_DIR.mkdir(parents=True, exist_ok=True)
    onnx, cfg = MODEL_DIR / f"{VOICE}.onnx", MODEL_DIR / f"{VOICE}.onnx.json"
    if not onnx.exists(): urllib.request.urlretrieve(URL, onnx)
    if not cfg.exists(): urllib.request.urlretrieve(URL + ".json", cfg)
    voice = PiperVoice.load(str(onnx), config_path=str(cfg))
    ff = ffmpeg()
    items = json.loads((ROOT / "data" / "idioms.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    n = 0
    with tempfile.TemporaryDirectory() as tmp:
        for i, w in enumerate(items, 1):
            mp3 = OUT / f"{w['id']}.mp3"
            if mp3.exists() and not force: continue
            wav = Path(tmp) / "x.wav"
            with wave.open(str(wav), "wb") as wf:
                voice.synthesize_wav(w["word"], wf)
            subprocess.run([ff, "-y", "-i", str(wav), "-ac", "1", "-ar", "22050", "-b:a", "48k",
                            "-af", "apad=pad_dur=0.05", str(mp3)], check=True, capture_output=True)
            n += 1
            if n % 250 == 0: print(f"{n} ({i}/{len(items)}) {w['word']}", flush=True)
    print(f"Done: {n} generated, {len(list(OUT.glob('*.mp3')))} total")

if __name__ == "__main__":
    main()

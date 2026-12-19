"""data/idioms.json 全熟語の日本語の意味を VOICEVOX:No.7（speaker 29）で固定MP3化する（単語と同じ: generate_meaning_mp3.py の clean() を共用）。
VOICEVOX を http://127.0.0.1:50021 で起動しておくこと。
出力: audio/idiom-meanings/<熟語ID>.mp3（既存はスキップ。--force で再生成。i/n で分割並列）
"""
import json, re, subprocess, sys, tempfile
from pathlib import Path
from generate_meaning_mp3 import clean, synth, ffmpeg

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "audio" / "idiom-meanings"

def main():
    force = "--force" in sys.argv
    shard, shards = 0, 1
    for a in sys.argv[1:]:
        if re.fullmatch(r"\d+/\d+", a): shard, shards = map(int, a.split("/"))
    items = json.loads((ROOT / "data" / "idioms.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    ff = ffmpeg(); n = 0
    with tempfile.TemporaryDirectory() as tmp:
        for k, w in enumerate(items):
            if k % shards != shard: continue
            mp3 = OUT / f"{w['id']}.mp3"
            if mp3.exists() and not force: continue
            text = clean(w.get("meaning"))
            if not text: continue
            wav = Path(tmp) / f"x{shard}.wav"
            wav.write_bytes(synth(text))
            subprocess.run([ff, "-y", "-i", str(wav), "-ac", "1", "-ar", "24000", "-b:a", "48k",
                            "-af", "apad=pad_dur=0.05", str(mp3)], check=True, capture_output=True)
            n += 1
            if n % 250 == 0: print(n, flush=True)
    print(f"done: {n} generated, {len(list(OUT.glob('*.mp3')))} total")

if __name__ == "__main__":
    main()

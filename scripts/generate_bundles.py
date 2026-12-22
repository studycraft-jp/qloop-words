"""Generate Q Loop Words audio from the repository's data/vocab.json and data/idioms.json."""
import argparse
import hashlib
import io
import json
import subprocess
import tempfile
import unicodedata
import urllib.request
import urllib.parse
import wave
import re
from pathlib import Path

import imageio_ffmpeg

GENERATION_SPEED = 1.1

NOTE_LABELS = {"米", "英", "形", "集合的", "原料", "範囲"}
PARTICLES = "を|に|が|は|へ|と|で|から|まで|より|の"
# 「〜」の直後が下記で始まる断片は、助詞も意味の一部なので残す。
KEEP_PARTICLE = re.compile(r"^[〜～](?=できる|ではある|ではない|ではなく|にもかかわらず|とは対照的に|よりも$)")
OVERRIDES_PATH = Path(__file__).with_name("reading_overrides.json")


def clean_bracket(match):
    """注記の括弧は読まない。語義の括弧（（道の）角 など）は中身を残す。"""
    inner = match.group(1)
    if re.search(r"[A-Za-z]", inner):
        gloss = re.findall(r"「([^」]*)」", inner)
        return "、" + "、".join(gloss) if gloss else ""
    if inner in NOTE_LABELS or inner.startswith(("〜", "～", "…")):
        return ""
    return inner


def clean(t):
    """読み上げ用テキスト。各意味（、／/;；区切り）の冒頭の「〜」と直後の助詞を読まない。"""
    out = []
    t = re.sub(r"[（(]([^（）()]*)[）)]", clean_bracket, str(t or ""))
    for p in re.split(r"[、／/;；]", t):
        p = p.strip()
        if KEEP_PARTICLE.match(p):
            p = p[1:]
        p = re.sub(r"^〜(について|に対して|にとって|によって)(?=.)", "", p)
        p = re.sub(rf"^〜({PARTICLES})", "", p)
        p = re.sub(rf"…+({PARTICLES})?", "", p)
        p = p.replace("〜", "").replace("～", "")
        p = re.sub(r"[（）()]", "", p)
        if p:
            out.append(p)
    return "、".join(out)


def load_overrides(path=OVERRIDES_PATH):
    return json.loads(path.read_text(encoding="utf-8"))


def reading(row, overrides):
    """日本語の読み上げテキスト。ID別上書きを優先し、表示用meaningが変わっていたら止める。"""
    entry = overrides.get(row["id"])
    if entry is None:
        return clean(row["meaning"])
    if entry["meaning"] != row["meaning"]:
        raise ValueError(f"{row['id']}: meaning changed; review reading_overrides.json")
    return entry["text"]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def write_json(path, value):
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")


def make_voice(args, lang):
    if lang == "en":
        from piper import PiperVoice, SynthesisConfig
        if args.model.name != "en_US-ljspeech-medium.onnx":
            raise ValueError("Expected en_US-ljspeech-medium.onnx")
        voice = PiperVoice.load(str(args.model))
        config = SynthesisConfig(length_scale=1 / GENERATION_SPEED)

        def render(text):
            stream = io.BytesIO()
            with wave.open(stream, "wb") as wav:
                voice.synthesize_wav(text, wav, syn_config=config)
            return stream.getvalue()
        return render

    def request(path, data=None):
        req = urllib.request.Request(args.nemo.rstrip("/") + path, data=data,
                                     headers={"Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=120) as response:
            return response.read()
    speakers = json.loads(request("/speakers"))
    styles = [style for speaker in speakers
              if unicodedata.normalize("NFKC", speaker["name"]).strip() in {"女声6", "女性6"}
              for style in speaker["styles"]]
    if len(styles) > 1:
        styles = [style for style in styles if style["name"] == "ノーマル"]
    if len(styles) != 1 or type(styles[0]["id"]) is not int:
        raise ValueError("Cannot identify one female 6 style from Nemo /speakers")
    style_id = styles[0]["id"]
    print(f"Nemo /speakers: {styles[0]['name']} (style_id={style_id})", flush=True)

    def render(text):
        query = json.loads(request(f"/audio_query?speaker={style_id}&text=" + urllib.parse.quote(text), b""))
        query.update(speedScale=GENERATION_SPEED, outputSamplingRate=24000, outputStereo=False)
        return request(f"/synthesis?speaker={style_id}", json.dumps(query).encode())
    return render


def bundle(rows, render, lang, stem, directory, overrides):
    segments = []
    pcm = bytearray()
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    for row in rows:
        try:
            phrase = row["word"] if lang == "en" else reading(row, overrides)
            if not phrase:
                raise ValueError("empty phrase")
            wav = render(phrase)
            # Pad short words for EBU R128's 400 ms window, then remove the added padding.
            with wave.open(io.BytesIO(wav)) as decoded:
                frames = round(decoded.getnframes() * 24000 / decoded.getframerate())
            filters = "apad=pad_dur=0.4,loudnorm=I=-16:TP=-1.5:LRA=7,aresample=24000,atrim=end_sample=" + str(frames)
            clip = subprocess.run([ff, "-v", "error", "-i", "pipe:0", "-af", filters,
                                   "-ac", "1", "-f", "s16le", "pipe:1"], input=wav,
                                  stdout=subprocess.PIPE, check=True).stdout
            if not any(clip) or len(clip) != frames * 2:
                raise ValueError("empty or truncated PCM")
        except Exception as error:
            raise RuntimeError(f"{row['id']} ({lang}): {error}") from error
        segments.append((row["id"], len(pcm) / 48000, len(clip) / 48000))
        pcm.extend(clip)
        pcm.extend(bytes(14400))  # 0.30 seconds, 24 kHz mono int16
    with tempfile.TemporaryDirectory(dir=directory) as tmp:
        mp3 = Path(tmp) / "bundle.mp3"
        subprocess.run([ff, "-v", "error", "-f", "s16le", "-ar", "24000", "-ac", "1",
                        "-i", "pipe:0", "-c:a", "libmp3lame", "-b:a", "64k", str(mp3)],
                       input=pcm, check=True)
        verify = subprocess.run([ff, "-v", "error", "-i", str(mp3), "-f", "s16le", "-"],
                                stdout=subprocess.PIPE, check=True)
        if len(verify.stdout) != len(pcm):
            raise ValueError(f"{stem}: decoded MP3 length mismatch")
        filename = stem + "-" + hashlib.sha256(mp3.read_bytes()).hexdigest()[:16] + ".mp3"
        mp3.replace(directory / filename)
    return {key: {"file": filename, "start": start, "duration": duration}
            for key, start, duration in segments}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--root", type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument("--model", type=Path, default=Path("en_US-ljspeech-medium.onnx"))
    parser.add_argument("--nemo", default="http://127.0.0.1:50121")
    parser.add_argument("--check-data", action="store_true")
    parser.add_argument("--preview", action="store_true", help="Generate the first 20 words in both languages")
    args = parser.parse_args()
    records = {}
    overrides = load_overrides()
    for kind, basename, prefix, expected in [("words", "vocab", "w", 8000), ("idioms", "idioms", "i", 2000)]:
        rows = read_json(args.root / "data" / (basename + ".json"))
        ids = [r["id"] for r in rows]
        expected_ids = {f"{prefix}{i:04}" for i in range(1, expected + 1)}
        from collections import Counter
        problems = {"missing": sorted(expected_ids - set(ids)), "extra": sorted(set(ids) - expected_ids),
                    "duplicates": [k for k, n in Counter(ids).items() if n > 1],
                    "empty": [r["id"] for r in rows if not r["word"].strip() or not reading(r, overrides)]}
        if any(problems.values()):
            raise ValueError(problems)
        records[kind] = rows
        print(f"{kind}: {len(rows)} rows, {(len(rows) + 19) // 20} bundles per language")
    if args.check_data:
        return
    voices = {lang: make_voice(args, lang) for lang in ("en", "ja")}
    out = args.root / "audio" / "bundles"
    if args.preview:
        records = {"words": records["words"][:20]}
        out = args.root / "preview"
    out.mkdir(parents=True, exist_ok=True)
    manifest = {}
    for kind, rows in records.items():
        for index in range(0, len(rows), 20):
            for lang, render in voices.items():
                stem = f"{kind}-{lang}-{index // 20:03}"
                for key, entry in bundle(rows[index:index+20], render, lang, stem, out, overrides).items():
                    manifest.setdefault(key, {})[lang] = entry
                print(stem, flush=True)
    with tempfile.NamedTemporaryFile(dir=out, delete=False) as tmp:
        path = Path(tmp.name)
    write_json(path, manifest)
    path.replace(out / "manifest.json")


if __name__ == "__main__":
    main()

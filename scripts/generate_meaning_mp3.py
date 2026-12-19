"""data/vocab.json 全語の日本語の意味を VOICEVOX:No.7（ノーマル, speaker 29）で固定MP3化する。

Q Loop English (scripts/generate_vocab_ja_voicevox.py) と同じ話者・変換設定。
VOICEVOX アプリ/エンジンを http://127.0.0.1:50021 で起動しておくこと。
出力: audio/meanings/<単語ID>.mp3（既存はスキップ。--force で再生成）
"""
import json, re, shutil, subprocess, sys, tempfile, urllib.parse, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "audio" / "meanings"
URL = "http://127.0.0.1:50021"
SPEAKER = 29
SHARD, SHARDS = 0, 1


def ffmpeg():
    return shutil.which("ffmpeg") or __import__("imageio_ffmpeg").get_ffmpeg_exe()


def clean(t):
    """読み上げ用テキスト。各意味（、／/;；区切り）の冒頭の「〜」と直後の助詞を読まない。"""
    out = []
    for p in re.split(r"[、／/;；]", str(t or "")):
        p = p.strip()
        p = re.sub(r"^（〜[^）]*）", "", p)
        p = re.sub(r"^〜(について|に対して|にとって|によって)(?=.)", "", p)
        p = re.sub(r"^〜(を|に|が|は|へ|と|で|から|まで|より|の)", "", p)
        p = p.replace("〜", "").replace("～", "")
        p = re.sub(r"[（）()]", "", p)
        if p:
            out.append(p)
    return "、".join(out)


def post(path, body=None):
    req = urllib.request.Request(URL + path, data=body, method="POST",
                                 headers={"Content-Type": "application/json"} if body else {})
    with urllib.request.urlopen(req, timeout=300) as r:
        return r.read()


def synth(text):
    q = json.loads(post(f"/audio_query?text={urllib.parse.quote(text)}&speaker={SPEAKER}"))
    return post(f"/synthesis?speaker={SPEAKER}", json.dumps(q).encode())


def main():
    force = "--force" in sys.argv
    global SHARD, SHARDS  # 並列実行用: 第1引数 "i/n" で n 分割の i 番目だけ処理
    since = 0.0
    for a in sys.argv[1:]:
        if a.startswith("--since="):
            since = float(a.split("=", 1)[1])  # epoch秒
        if re.fullmatch(r"\d+/\d+", a):
            SHARD, SHARDS = map(int, a.split("/"))
    words = json.loads((ROOT / "data" / "vocab.json").read_text(encoding="utf-8"))
    OUT.mkdir(parents=True, exist_ok=True)
    ff = ffmpeg(); n = 0
    with tempfile.TemporaryDirectory() as tmp:
        for k, w in enumerate(words):
            if k % SHARDS != SHARD:
                continue
            mp3 = OUT / f"{w['id']}.mp3"
            if mp3.exists() and not force:
                continue
            if mp3.exists() and since and mp3.stat().st_mtime > since:
                continue  # --since 以降に作り直し済み（中断再開用）
            text = clean(w.get("meaning"))
            if not text:
                continue
            wav = Path(tmp) / f"x{SHARD}.wav"
            wav.write_bytes(synth(text))
            subprocess.run([ff, "-y", "-i", str(wav), "-ac", "1", "-ar", "24000", "-b:a", "48k",
                            "-af", "apad=pad_dur=0.05", str(mp3)], check=True, capture_output=True)
            n += 1
            if n % 250 == 0:
                print(n, flush=True)
    print(f"done: {n} generated, {len(list(OUT.glob('*.mp3')))} total")


if __name__ == "__main__":
    main()

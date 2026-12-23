"""data/idiom-src/i*.json を検証・結合して data/idioms.json を作る（熟語2,000語）。
使い方: python scripts/build_idioms.py            # 結合して書き出す
        python scripts/build_idioms.py --check F  # ファイル F だけ検証して問題を表示（書き出さない）
- 見出し（word）の重複は後のものを捨てる。ID は i0001〜（結合順）。既存IDは保持。
- 2,000語を超えた分は捨てる（LIMIT）。
"""
import json, glob, os, re, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
KEYS = ["word", "pos", "meaning", "ipa", "example", "form", "example_ja", "level", "derived", "dj", "de"]
LIMIT = 2000
JA = re.compile(r"[ぁ-んァ-ヶ一-龠]")

def check(e):
    for k in KEYS:
        if k not in e: return f"missing {k}"
    e["word"] = re.sub(r"\s+", " ", str(e["word"]).strip())
    if not re.fullmatch(r"[A-Za-z][A-Za-z', -]*", e["word"]) or "  " in e["word"]: return "bad word"
    if " " not in e["word"]: return "not a phrase (single word)"
    if e["pos"] != "熟": return "pos must be 熟"
    if not isinstance(e["meaning"], str) or not JA.search(e["meaning"]): return "bad meaning"
    if not e["form"] or e["form"] not in e["example"]: return "form not in example"
    if e["example"].count(e["form"]) != 1: return "form appears more than once in example"
    if not JA.search(str(e["example_ja"])): return "bad example_ja"
    if e["level"] not in (1, 2, 3): return "bad level"
    e["ipa"] = ""
    if not isinstance(e["derived"], list): e["derived"] = []
    if not isinstance(e["dj"], list) or not isinstance(e["de"], list): return "dj/de not list"
    e["dj"] = [d for d in e["dj"] if isinstance(d, str) and d and d != e["meaning"]]
    e["de"] = [d for d in e["de"] if isinstance(d, str) and d and d.lower() != e["word"].lower()]
    if len(set(e["dj"])) < 3 or len(set(e["de"])) < 3: return "need >=3 distinct dj and de"
    if any(re.search(r"[~〜]ing|\bA\b|\bB\b|~", e["word"]) for _ in [0]): return "no ~ / A / B in word"
    return None

def main():
    if "--check" in sys.argv:
        f = sys.argv[sys.argv.index("--check") + 1]
        items = json.load(open(f, encoding="utf-8"))
        bad = 0; seen = set()
        for e in items:
            err = check(e)
            if not err and e["word"].lower() in seen: err = "duplicate in file"
            seen.add(str(e.get("word")).lower())
            if err: bad += 1; print("BAD", e.get("word"), "->", err)
        print(f"{f}: {len(items)} items, {bad} bad"); return
    seen, out, bad = set(), [], []
    for f in sorted(glob.glob(os.path.join(root, "data", "idiom-src", "i*.json"))):
        items = json.load(open(f, encoding="utf-8")); n0 = len(out)
        for e in items:
            err = check(e)
            if err: bad.append((os.path.basename(f), e.get("word"), err)); continue
            k = e["word"].lower()
            if k in seen: bad.append((os.path.basename(f), e["word"], "duplicate")); continue
            seen.add(k); out.append(e)
        print(os.path.basename(f), len(items), "->", len(out) - n0)
    path = os.path.join(root, "data", "idioms.json")
    old = {w["word"].lower(): w["id"] for w in json.load(open(path, encoding="utf-8"))} if os.path.exists(path) else {}
    out = out[:LIMIT]
    used = set()
    for e in out:
        i = old.get(e["word"].lower())
        if i: e["id"] = i; used.add(i)
    nxt = 1
    for e in out:
        if "id" not in e:
            while f"i{nxt:04d}" in used: nxt += 1
            e["id"] = f"i{nxt:04d}"; used.add(e["id"])
    # 校閲で直した誤選択肢（data/idiom-fixes/*.json: {"i0001": {"de": [...], "dj": [...]}, ...}）を上書き適用
    fixes = {}
    for f in sorted(glob.glob(os.path.join(root, "data", "idiom-fixes", "*.json"))):
        fixes.update(json.load(open(f, encoding="utf-8")))
    for e in out:
        fx = fixes.get(e["id"])
        if fx:
            for k in ("de", "dj"):
                if isinstance(fx.get(k), list) and len(fx[k]) >= 3: e[k] = fx[k][:3]
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print("idioms:", len(out), "bad:", len(bad))
    for b in bad: print("  ", b)
    # 例文穴埋めの選択肢 dc（data/cloze/*.json）を入れ直す
    import cloze_dc; cloze_dc.apply()

if __name__ == "__main__":
    main()

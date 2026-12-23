"""data/src/b*.json を検証・結合して data/vocab.json を作る。
使い方: python scripts/build_vocab.py
- 見出し語の重複（全ブロック通して）を除く
- 形式エラーの語は捨てて報告
- ID は w0001〜（結合順。ブロック＝100語ごと）。既存IDは変えないため、追加は末尾に足すこと。
"""
import json, glob, os, re, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
POS = {"動", "名", "形", "副", "前", "接", "代"}
KEYS = ["word", "pos", "meaning", "ipa", "example", "form", "example_ja", "level", "derived", "dj", "de"]

def check(e):
    for k in KEYS:
        if k not in e: return f"missing {k}"
    if e["pos"] not in POS: return "bad pos"
    if not re.fullmatch(r"[a-z][a-z'-]*", e["word"]): return "bad word"
    if e["form"] not in e["example"]: return "form not in example"
    if e["level"] not in (1, 2, 3): return "bad level"
    if not isinstance(e["dj"], list) or not isinstance(e["de"], list): return "dj/de not list"
    # 不正な誤選択肢は除去（足りない分はアプリ側で同品詞の語から補充する）
    e["dj"] = [d for d in e["dj"] if isinstance(d, str) and d and d != e["meaning"]]
    e["de"] = [d for d in e["de"] if isinstance(d, str) and d and d.lower() != e["word"]]
    if len(e["dj"]) < 2 or len(e["de"]) < 2: return "too few dj/de"
    return None

seen, out, bad = set(), [], []
for f in sorted(glob.glob(os.path.join(root, "data", "src", "b*.json"))):
    try:
        items = json.load(open(f, encoding="utf-8"))
    except Exception as ex:
        print("PARSE ERROR", f, ex); continue
    n0 = len(out)
    for e in items:
        err = check(e)
        if err: bad.append((os.path.basename(f), e.get("word"), err)); continue
        if e["word"] in seen: bad.append((os.path.basename(f), e["word"], "duplicate")); continue
        seen.add(e["word"]); out.append(e)
    print(os.path.basename(f), len(items), "->", len(out) - n0)

# 既存IDを保つ: 既存の vocab.json があれば単語→IDを引き継ぐ
path = os.path.join(root, "data", "vocab.json")
old = {}
if os.path.exists(path):
    old = {w["word"]: w["id"] for w in json.load(open(path, encoding="utf-8"))}
if old and set(old) - seen:
    print("WARNING: 既存の語が消えます:", sorted(set(old) - seen)[:10]); sys.exit(1)
n = 0
for e in out:
    if e["word"] in old: e["id"] = old[e["word"]]
used = {e["id"] for e in out if "id" in e}
nxt = 1
for e in out:
    if "id" not in e:
        while f"w{nxt:04d}" in used: nxt += 1
        e["id"] = f"w{nxt:04d}"; used.add(e["id"])
out.sort(key=lambda e: e["id"])
json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
print("words:", len(out), "bad:", len(bad))
for b in bad: print("  ", b)
# 例文穴埋めの選択肢 dc（data/cloze/*.json）を入れ直す
import cloze_dc; cloze_dc.apply()

"""熟語ソース(data/idiom-src/i*.json)の誤選択肢 de のうち、他の熟語に存在しない（実在が確認できない）ものを、
実在する熟語（全ソースの見出し）から似た形・意味の重ならないものに差し替える（1回限りの整備用）。"""
import glob, json, os, random, re
root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
files = sorted(glob.glob(os.path.join(root, "data", "idiom-src", "i*.json")))
data = {f: json.load(open(f, encoding="utf-8")) for f in files}
pool = {}
for items in data.values():
    for e in items: pool.setdefault(e["word"].lower(), e)
def grams(m):
    m = re.sub(r"[〜～（）()]", "", m)
    m = re.sub(r"[をにがはへとでのも、]", "|", m)
    out = set()
    for part in m.split("|"):
        for i in range(len(part) - 1):
            g = part[i:i+2]
            if g not in ("する", "いる", "ある", "なる", "れる"): out.add(g)
    return out
G = {k: grams(v["meaning"]) for k, v in pool.items()}
rnd = random.Random(7)
keys = list(pool)
fixed = total = 0
for f, items in data.items():
    for e in items:
        w = e["word"].lower(); t = w.split()
        keep = [d for d in e["de"] if d.lower() in pool and d.lower() != w and not (G[d.lower()] & G[w])]
        total += 3
        if len(keep) < 3:
            cands = []
            for k in keys:
                if k == w or k in [x.lower() for x in keep] or (G[k] & G[w]): continue
                kt = k.split()
                s = 3*(kt[0] == t[0]) + 2*(kt[-1] == t[-1]) + (len(kt) == len(t)) + rnd.random()
                cands.append((s, k))
            cands.sort(reverse=True)
            fixed += 3 - len(keep)
            keep += [pool[k]["word"] for _, k in cands[:3 - len(keep)]]
        e["de"] = keep[:3]
    json.dump(data[f], open(f, "w", encoding="utf-8"), ensure_ascii=False, indent=0)
print("de replaced:", fixed, "of", total)

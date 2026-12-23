"""例文穴埋め専用のはずれ選択肢 dc を作る・検査する・書き込む。
完成分は data/cloze/NN.json（NN=01〜08 単語1,000語ずつ、09〜10 熟語）に {"w0001": ["..","..",".."]} の形で置く。
  python scripts/cloze_dc.py status                 # どこまで終わったか
  python scripts/cloze_dc.py make NN WORK           # 作成用 WORK/NN-{1..4}.in.txt（250語ずつ）
  python scripts/cloze_dc.py lint WORK/NN-1.in.txt  # 候補 .cand.txt の不足・収録外を表示
  python scripts/cloze_dc.py find 語 [品詞]         # 収録語を意味（日本語）か英語で探す
  python scripts/cloze_dc.py blind NN WORK [回]     # 正解を伏せた検査用 WORK/NN-{1..4}.blind.txt
  python scripts/cloze_dc.py pick NN WORK [回]      # 検査結果 .flag.txt を反映。足りない語は次回分の .in.txt に出す
  python scripts/cloze_dc.py apply                  # data/cloze/*.json を vocab.json / idioms.json の dc に入れる
"""
import collections, glob, json, os, random, re, sys
sys.stdout.reconfigure(encoding="utf-8")
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load = lambda p: json.load(open(p, encoding="utf-8"))
dpath = lambda *a: os.path.join(ROOT, "data", *a)
def dump(o, p, **k): open(p, "w", encoding="utf-8", newline="\n").write(json.dumps(o, ensure_ascii=False, **k))
V, I = load(dpath("vocab.json")), load(dpath("idioms.json"))
ALL = {w["id"]: w for w in V + I}
LIST = {}
for w in V + I: LIST.setdefault(w["word"].lower(), []).append(w)
chunk = lambda n: (V + I)[(int(n) - 1) * 1000:int(n) * 1000]
kana = lambda s: re.findall(r"[一-龠ァ-ヶー]{1,}", s)
keys = lambda s: {g for r in kana(s) for g in ([r[i:i+2] for i in range(len(r) - 1)] or [r])}
POSL = collections.defaultdict(list)
for w in V + I: POSL[w["pos"]].append((w, keys(w["meaning"])))
DF = collections.Counter(k for l in POSL.values() for _, ks in l for k in ks)

def hints(w, n=10):
    a = keys(w["meaning"]) | keys(w["example_ja"]) ; m = keys(w["meaning"]); s = []
    for r, ks in POSL[w["pos"]]:
        if r["id"] == w["id"]: continue
        x = sum(3 / DF[k] ** .5 for k in ks & m) + sum(1 / DF[k] ** .5 for k in ks & a - m)
        if x: s.append((-x, r["word"]))
    return [x for _, x in sorted(s)[:n]]
blank = lambda w: w["example"].replace(w["form"], "____", 1)
def show(w): return f'{w["id"]} [{w["pos"]}] {w["word"]} = {w["meaning"]}\n  {blank(w)} (form: {w["form"]})\n  {w["example_ja"]}\n  hints: {", ".join(hints(w))}'
def cands(p):
    out = {}
    if os.path.exists(p):
        for l in open(p, encoding="utf-8-sig"):
            m = re.match(r"\s*([wi]\d{4})\s*:\s*(.+)", l)
            if m: out[m[1]] = list(dict.fromkeys(x.strip() for x in m[2].split(";" if ";" in m[2] or m[1][0] == "i" else ",") if x.strip()))
    return out
def usable(w, x):
    """0=収録・同品詞 1=収録・別品詞 2=収録外 None=使えない"""
    if x.lower() == w["word"].lower(): return None
    r = LIST.get(x.lower())
    return 2 if not r else 0 if any(e["pos"] == w["pos"] for e in r) else 1
def a_an(w, x):
    m = re.search(r"\b(a|an) ____", blank(w), re.I)
    return bool(m) and (m[1].lower() == "an") != (x[0].lower() in "aeiou") and w["form"].lower().startswith(w["word"][0].lower())
ids_in = lambda p: re.findall(r"^([wi]\d{4}) \[", open(p, encoding="utf-8").read(), re.M)
tag = lambda n, i, r: f"{int(n):02d}-{i}" + (f"r{r}" if int(r) > 1 else "")

def lint(p):
    c = cands(p.replace(".in.txt", ".cand.txt")); bad = 0; ids = ids_in(p)
    for i in ids:
        w = ALL[i]; l = c.get(i, []); ok = [x for x in l if usable(w, x) == 0]; msg = []
        if len(ok) < 5: msg.append(f"収録・同品詞の候補が{len(ok)}個（5個以上必要）")
        no = [x for x in l if usable(w, x) == 2]; po = [x for x in l if usable(w, x) == 1]; an = [x for x in l if a_an(w, x)]
        if msg:
            bad += 1; print(i, w["word"], "|", "; ".join(msg), "| 収録外:", ", ".join(no), "| 別品詞:", ", ".join(po), "| a/anで分かる:", ", ".join(an))
    print(f"{len(ids)}語中 要修正 {bad}")

def state(n, work): p = os.path.join(work, f"{int(n):02d}.state.json"); return p, (load(p) if os.path.exists(p) else {})
def parts(n, work, r): return [p for p in sorted(glob.glob(os.path.join(work, f"{int(n):02d}-?" + (f"r{r}" if int(r) > 1 else "") + ".in.txt")))]

def main():
    a = sys.argv[1:]; c = a[0]
    if c == "status":
        for n in range(1, 11):
            p = dpath("cloze", f"{n:02d}.json"); d = load(p) if os.path.exists(p) else {}
            print(f"{n:02d}", chunk(n)[0]["id"], "-", chunk(n)[-1]["id"], len(d), "/", len(chunk(n)))
    elif c == "make":
        os.makedirs(a[2], exist_ok=True); L = chunk(a[1])
        for i in range(4): open(os.path.join(a[2], tag(a[1], i + 1, 1) + ".in.txt"), "w", encoding="utf-8").write("\n".join(map(show, L[i*250:i*250+250])))
    elif c == "lint": lint(a[1])
    elif c == "find":
        for w in V + I:
            if (a[1] in w["meaning"] or a[1].lower() == w["word"].lower()) and (len(a) < 3 or w["pos"] == a[2]): print(w["word"], w["pos"], w["meaning"])
    elif c == "blind":
        n, work, r = a[1], a[2], a[3] if len(a) > 3 else "1"; _, st = state(n, work)
        for p in parts(n, work, r):
            cs = cands(p.replace(".in.txt", ".cand.txt")); out = []; mp = {}
            for k, i in enumerate(ids_in(p), 1):
                w = ALL[i]; rej = set(st.get(i, {}).get("rej", []))
                l = [x for x in cs.get(i, []) if usable(w, x) is not None and x.lower() not in rej][:7]
                q = [w["word"]] + l; random.Random(i + r).shuffle(q); mp[k] = i
                out.append(f'{k}. {blank(w)}\n   {w["example_ja"]}\n   {" / ".join(q)}')
            open(p.replace(".in.txt", ".blind.txt"), "w", encoding="utf-8").write("\n".join(out)); dump(mp, p.replace(".in.txt", ".map.json"))
    elif c == "pick":
        n, work, r = a[1], a[2], a[3] if len(a) > 3 else "1"; sp, st = state(n, work); again = []; tot = fl3 = flc = nc = wrong = 0
        for p in parts(n, work, r):
            cs = cands(p.replace(".in.txt", ".cand.txt")); mp = load(p.replace(".in.txt", ".map.json")); fl = {}
            for l in open(p.replace(".in.txt", ".flag.txt"), encoding="utf-8-sig"):
                m = re.match(r"\s*(\d+)\s*=\s*([^|]*)\|?(.*)", l)
                if m: fl[m[1]] = (m[2].strip().lower(), {x.strip().lower() for x in m[3].split("/")} - {"", "-"})
            miss = [k for k in mp if k not in fl]
            if miss: sys.exit(f"{p}: 検査結果がない番号 {miss[:20]} ({len(miss)})")
            for k, i in mp.items():
                w = ALL[i]; best, bad = fl[k]; s = st.setdefault(i, {"rej": [], "ok": []})
                if best != w["word"].lower(): wrong += 1; bad = bad | {best}
                l = [x for x in cs.get(i, []) if usable(w, x) is not None and x.lower() not in s["rej"]][:7]
                rank = lambda x: (usable(w, x), a_an(w, x))
                tot += 1; nc += len(l); flc += sum(x.lower() in bad for x in l)
                fl3 += any(x.lower() in bad for x in sorted(l, key=rank)[:3])
                s["rej"] += [x.lower() for x in l if x.lower() in bad]
                s["ok"] = [x for x in s["ok"] if x.lower() not in bad]
                s["ok"] += [x for x in l if x.lower() not in bad and x not in s["ok"]]
                if len([x for x in s["ok"] if usable(w, x) == 0]) < 3: again.append(i)
        dump(st, sp)
        print(f"第{r}回: {tot}語 / 上位3択に指摘ありの語 {fl3} ({fl3/tot:.1%}) / 指摘された候補 {flc}/{nc} ({flc/nc:.1%}) / 検査役の答えが正解と違う {wrong} / 作り直し {len(again)}")
        nx = int(r) + 1
        for j in range(0, len(again), 250):
            open(os.path.join(work, tag(n, j // 250 + 1, nx) + ".in.txt"), "w", encoding="utf-8").write("\n".join(show(ALL[i]) + f'\n  合格済み: {", ".join(st[i]["ok"]) or "-"}\n  不合格（使わない）: {", ".join(st[i]["rej"]) or "-"}' for i in again[j:j+250]))
        out = {}; short = []; ex = []
        for w in chunk(n):
            ok = sorted(st.get(w["id"], {"ok": []})["ok"], key=lambda x: (usable(w, x), a_an(w, x)))[:3]
            ok = [LIST[x.lower()][0]["word"] if x.lower() in LIST else x for x in ok]
            if len(ok) < 3: short.append(w["id"]); continue
            out[w["id"]] = ok; ex += [(w["word"], x) for x in ok if x.lower() not in LIST]
        os.makedirs(dpath("cloze"), exist_ok=True)
        open(dpath("cloze", f"{int(n):02d}.json"), "w", encoding="utf-8", newline="\n").write("{\n" + ",\n".join(f'"{k}": {json.dumps(v, ensure_ascii=False)}' for k, v in out.items()) + "\n}\n")
        print(f"完成 {len(out)}語 / 3つ揃わない {len(short)} {short[:10]} / 収録外の選択肢 {len(ex)}個 {ex[:15]}")
    elif c == "apply": apply()

def apply():
    """dc だけを書き足す。ほかの項目・並び・ID は変えない。"""
    dc = {}
    for p in sorted(glob.glob(dpath("cloze", "*.json"))): dc.update(load(p))
    for name in ("vocab.json", "idioms.json"):
        L = load(dpath(name)); n = 0
        for w in L:
            w.pop("dc", None); d = dc.get(w["id"])
            if d and len({x.lower() for x in d} - {w["word"].lower()}) == 3: w["dc"] = d; n += 1
        dump(L, dpath(name), separators=(",", ":")); print(name, "dc", n, "/", len(L))
if __name__ == "__main__": main()

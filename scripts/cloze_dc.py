"""例文穴埋め専用のはずれ選択肢 dc を作る・検査する・書き込む。
完成分は data/cloze/NN.json（NN=01〜08 単語1,000語ずつ、09〜10 熟語）に {"w0001": ["..","..",".."]} の形で置く。
  python scripts/cloze_dc.py status                 # どこまで終わったか
  python scripts/cloze_dc.py make NN WORK           # 作成用 WORK/NN-{1..4}.in.txt（250語ずつ）
  python scripts/cloze_dc.py lint WORK/NN-1.in.txt  # 候補 .cand.txt の不足・収録外を表示
  python scripts/cloze_dc.py find 語 [品詞]         # 収録語を意味（日本語）か英語で探す
  python scripts/cloze_dc.py blind NN-1 WORK [回]   # 正解を伏せた検査用 .blind.txt（250語の1つ分ずつ）
  python scripts/cloze_dc.py pick NN-1 WORK [回]    # 検査結果 .flag.txt を反映。足りない語は次回分の .in.txt に出す
  python scripts/cloze_dc.py finish NN WORK         # 4つ分をまとめて data/cloze/NN.json に書き、割合を表示
  python scripts/cloze_dc.py audit NN WORK 回       # 仕上げ検査用。完成した3択のうち未検査の語を WORK/NN-{A,B}[r回].blind.txt に出す（500語ずつ）
  python scripts/cloze_dc.py auditpick NN WORK 回   # 仕上げ検査の結果を反映し、NN.json を作り直す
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
            if m: out[m[1]] = list(dict.fromkeys(x.strip().lstrip("*").strip() for x in m[2].split(";" if ";" in m[2] or m[1][0] == "i" else ",") if x.strip(" *")))
    return out
def near(p):
    """* の付いた候補＝正解と意味が近い語"""
    out = {}
    for l in open(p, encoding="utf-8-sig"):
        m = re.match(r"\s*([wi]\d{4})\s*:\s*(.+)", l)
        if m: out[m[1]] = [x.strip().lstrip("*").strip().lower() for x in m[2].split(";" if ";" in m[2] or m[1][0] == "i" else ",") if x.strip().startswith("*")]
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
tag = lambda part, r: part + (f"r{r}" if int(r) > 1 else "")

def lint(p):
    c = cands(p.replace(".in.txt", ".cand.txt")); nr = near(p.replace(".in.txt", ".cand.txt")); bad = few = 0; ids = ids_in(p)
    for i in ids:
        w = ALL[i]; l = c.get(i, []); ok = [x for x in l if usable(w, x) == 0]; msg = []
        if len(ok) < 5: msg.append(f"収録・同品詞の候補が{len(ok)}個（5個以上必要）")
        nk = sum(x.lower() in nr.get(i, []) for x in ok)
        if nk < 4: few += 1; msg.append(f"意味の近い語（*）が{nk}個（4個以上ほしい）")
        no = [x for x in l if usable(w, x) == 2]; po = [x for x in l if usable(w, x) == 1]; an = [x for x in l if a_an(w, x)]
        if msg:
            bad += 1; print(i, w["word"], "|", "; ".join(msg), "| 収録外:", ", ".join(no), "| 別品詞:", ", ".join(po), "| a/anで分かる:", ", ".join(an))
    print(f"{len(ids)}語中 要修正 {bad}（うち * 不足 {few}）")

def state(part, work): p = os.path.join(work, f"{part}.state.json"); return p, (load(p) if os.path.exists(p) else {})
def rank(w, s={}):
    """収録・同品詞 → 意味の近い語（*）で冠詞も合う → どちらか一方 → 書かれた順"""
    n = s.get("near", []); seen = lambda x: bool(re.search(r"\b" + re.escape(x) + r"\b", blank(w), re.I))  # 例文にある語は消去できてしまう
    return lambda x: (usable(w, x), seen(x), (bool(n) and x.lower() not in n) + a_an(w, x))

def main():
    a = sys.argv[1:]; c = a[0]
    if c == "status":
        for n in range(1, 11):
            p = dpath("cloze", f"{n:02d}.json"); d = load(p) if os.path.exists(p) else {}
            print(f"{n:02d}", chunk(n)[0]["id"], "-", chunk(n)[-1]["id"], len(d), "/", len(chunk(n)))
    elif c == "make":
        os.makedirs(a[2], exist_ok=True); L = chunk(a[1])
        for i in range(4): open(os.path.join(a[2], tag(f"{int(a[1]):02d}-{i+1}", 1) + ".in.txt"), "w", encoding="utf-8").write("\n".join(map(show, L[i*250:i*250+250])))
    elif c == "lint": lint(a[1])
    elif c == "find":
        for w in V + I:
            if (a[1] in w["meaning"] or a[1].lower() == w["word"].lower()) and (len(a) < 3 or w["pos"] == a[2]): print(w["word"], w["pos"], w["meaning"])
    elif c == "blind":
        part, work, r = a[1], a[2], a[3] if len(a) > 3 else "1"; _, st = state(part, work); p = os.path.join(work, tag(part, r))
        cs = cands(p + ".cand.txt"); out = []; mp = {}
        for k, i in enumerate(ids_in(p + ".in.txt"), 1):
            w = ALL[i]; rej = set(st.get(i, {}).get("rej", []))
            l = [x for x in cs.get(i, []) if usable(w, x) is not None and x.lower() not in rej][:7]
            if not l: print("候補なし", i)
            q = [w["word"]] + l; random.Random(i + r).shuffle(q); mp[k] = [i, l]  # l＝検査に出す候補
            out.append(f'{k}. {blank(w)}\n   {w["example_ja"]}\n   {" / ".join(q)}')
        open(p + ".blind.txt", "w", encoding="utf-8").write("\n".join(out)); dump(mp, p + ".map.json"); print(len(out), "問")
    elif c == "pick":
        part, work, r = a[1], a[2], a[3] if len(a) > 3 else "1"; sp, st = state(part, work); p = os.path.join(work, tag(part, r))
        mp = load(p + ".map.json"); nr = near(p + ".cand.txt"); fl = {}; again = []; log = dict(tot=0, top=0, bad=0, n=0, wrong=0)
        if st.get("_log", {}).get(r): sys.exit(f"第{r}回は反映済み")
        for l in open(p + ".flag.txt", encoding="utf-8-sig"):
            m = re.match(r"\s*(\d+)\s*=\s*([^|]*)\|?(.*)", l)
            if m: fl[m[1]] = (m[2].strip().lower(), {x.strip().lower() for x in m[3].split("/")} - {"", "-"})
        miss = [k for k in mp if k not in fl]
        if miss: sys.exit(f"検査結果がない番号 {miss[:20]} ({len(miss)})")
        for k, (i, l) in mp.items():
            w = ALL[i]; best, bad = fl[k]; s = st.setdefault(i, {"rej": [], "ok": []}); s["near"] = s.get("near", []) + nr.get(i, [])
            if best != w["word"].lower(): log["wrong"] += 1; bad = bad | {best}; print("検査役の答えが違う", i, w["word"], "->", best)
            unk = bad - {x.lower() for x in l} - {w["word"].lower()}
            if unk: print("選択肢にない指摘", i, unk)
            log["tot"] += 1; log["n"] += len(l); log["bad"] += sum(x.lower() in bad for x in l)
            log["top"] += any(x.lower() in bad for x in sorted(l, key=rank(w, s))[:3])
            s["rej"] += [x.lower() for x in l if x.lower() in bad]
            s["ok"] += [x for x in l if x.lower() not in bad and x not in s["ok"]]
            good = [x for x in s["ok"] if usable(w, x) == 0]
            if len(good) < 3 or (r == "1" and sum(x.lower() in s["near"] for x in good) < 2): again.append(i)
        st.setdefault("_log", {})[r] = log; dump(st, sp)
        print(f"{part} 第{r}回: {log} / 作り直し {len(again)}")
        if again: open(os.path.join(work, tag(part, int(r) + 1) + ".in.txt"), "w", encoding="utf-8").write("\n".join(show(ALL[i]) + f'\n  合格済み: {", ".join(st[i]["ok"]) or "-"}\n  不合格（使わない）: {", ".join(st[i]["rej"]) or "-"}' for i in again))
    elif c == "audit":
        n, work, r = a[1], a[2], a[3]; dc = load(dpath("cloze", f"{int(n):02d}.json")); ap = os.path.join(work, f"{int(n):02d}.audited.json")
        seen = load(ap) if os.path.exists(ap) else {}; todo = [i for i in dc if set(dc[i]) - set(seen.get(i, []))]
        for j, b in enumerate("AB"):
            L = todo[j*500:j*500+500]; p = os.path.join(work, tag(f"{int(n):02d}-{b}", r)); out = []; mp = {}
            if not L: continue
            for k, i in enumerate(L, 1):
                w = ALL[i]; q = [w["word"]] + dc[i]; random.Random(i + "a" + r).shuffle(q); mp[k] = i
                out.append(f'{k}. {blank(w)}\n   {w["example_ja"]}\n   {" / ".join(q)}')
            open(p + ".blind.txt", "w", encoding="utf-8").write("\n".join(out)); dump(mp, p + ".map.json")
        print("仕上げ検査が必要", len(todo), "語")
    elif c == "auditpick":
        n, work, r = a[1], a[2], a[3]; dc = load(dpath("cloze", f"{int(n):02d}.json")); ap = os.path.join(work, f"{int(n):02d}.audited.json")
        seen = load(ap) if os.path.exists(ap) else {}; rej = {}; tot = 0
        for b in "AB":
            p = os.path.join(work, tag(f"{int(n):02d}-{b}", r))
            if not os.path.exists(p + ".map.json"): continue
            mp = load(p + ".map.json"); fl = {}
            for l in open(p + ".flag.txt", encoding="utf-8-sig"):
                m = re.match(r"\s*(\d+)\s*=\s*([^|]*)\|?(.*)", l)
                if m: fl[m[1]] = {x.strip().lower() for x in m[3].split("/") + [m[2]]} - {"", "-"}
            miss = [k for k in mp if k not in fl]
            if miss: sys.exit(f"{b}: 検査結果がない番号 {miss[:20]} ({len(miss)})")
            for k, i in mp.items():
                tot += 1; bad = [x for x in dc[i] if x.lower() in fl[k]]; seen[i] = sorted(set(seen.get(i, [])) | set(dc[i]) - set(bad))
                if bad: rej[i] = bad; print(i, ALL[i]["word"], "×", ", ".join(bad), "|", blank(ALL[i]), "|", ALL[i]["example_ja"])
        for q in range(1, 5):
            sp, st = state(f"{int(n):02d}-{q}", work)
            for i in rej:
                if i in st: st[i]["rej"] += [x.lower() for x in rej[i]]; st[i]["ok"] = [x for x in st[i]["ok"] if x.lower() not in st[i]["rej"]]
            dump(st, sp)
        dump(seen, ap); print(f"仕上げ検査 第{r}回: {tot}語中 指摘 {len(rej)}語 ({len(rej)/max(tot,1):.1%})")
    elif c == "finish":
        n, work = a[1], a[2]; st = {}; logs = collections.defaultdict(collections.Counter)
        for i in range(1, 5):
            d = state(f"{int(n):02d}-{i}", work)[1]
            for r, l in d.pop("_log", {}).items(): logs[r].update(l)
            st.update(d)
        for r, l in sorted(logs.items()): print(f'第{r}回: {l["tot"]}語 / 上位3択に指摘 {l["top"]}語 ({l["top"]/l["tot"]:.1%}) / 指摘された候補 {l["bad"]}/{l["n"]} ({l["bad"]/l["n"]:.1%}) / 検査役の答え違い {l["wrong"]}')
        out = {}; short = []; ex = []; pos = 0; nn = collections.Counter()
        for w in chunk(n):
            s = st.get(w["id"], {"ok": []}); ok = sorted(s["ok"], key=rank(w, s))[:3]
            if len(ok) < 3: short.append(w["id"]); continue
            nn[sum(x.lower() in s.get("near", []) for x in ok)] += 1; pos += sum(usable(w, x) == 1 for x in ok); ex += [(w["word"], x) for x in ok if usable(w, x) == 2]
            out[w["id"]] = [next((e["word"] for e in LIST.get(x.lower(), [])), x) for x in ok]
        os.makedirs(dpath("cloze"), exist_ok=True)
        open(dpath("cloze", f"{int(n):02d}.json"), "w", encoding="utf-8", newline="\n").write("{\n" + ",\n".join(f'"{k}": {json.dumps(v, ensure_ascii=False)}' for k, v in out.items()) + "\n}\n")
        print(f"完成 {len(out)}語 / 3つ揃わない {len(short)} {short[:10]} / 収録外の選択肢 {len(ex)}個 {ex[:15]} / 別品詞で収録 {pos}個 / 3択のうち意味の近い語の数 {dict(sorted(nn.items(), reverse=True))}")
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

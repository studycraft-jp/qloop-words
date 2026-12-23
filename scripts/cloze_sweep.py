"""全区切りの残りをまとめて処理する（cloze_dc.py の補助）。
  python scripts/cloze_sweep.py fill WORK 回        # 収録語の合格が3つ未満の語を WORK/FILL回-k.in.txt に出す（cloze_dc.py の part として作成・検査する）
  python scripts/cloze_sweep.py merge WORK 回       # FILL回 の結果を各区切りに戻し、data/cloze を作り直す
  python scripts/cloze_sweep.py audit WORK 回       # 未検査の3択を全区切りからまとめて WORK/ALL回-k.blind.txt に出す（500問ずつ）
  python scripts/cloze_sweep.py auditpick WORK 回   # その結果を反映し、data/cloze を作り直す
"""
import glob, json, os, random, re, subprocess, sys
import cloze_dc as C

cmd, work, r = sys.argv[1], sys.argv[2], sys.argv[3]
J = lambda n: os.path.join(work, n)
load = lambda p, d=None: json.load(open(p, encoding="utf-8")) if os.path.exists(p) else d
allw = C.V + C.I
order = {w["id"]: i for i, w in enumerate(allw)}
part = {i: f"{n // 1000 + 1:02d}-{n % 1000 // 250 + 1}" for i, n in order.items()}
states = {p: load(J(p + ".state.json"), {}) for p in sorted(set(part.values()))}
st = lambda i: states[part[i]].get(i, {"ok": [], "rej": [], "near": []})
dc = lambda: {k: v for p in glob.glob(C.dpath("cloze", "*.json")) for k, v in C.load(p).items()}


def save():
    for p, s in states.items():
        C.dump(s, J(p + ".state.json"))
    for n in range(1, 11):
        out = subprocess.run([sys.executable, C.__file__, "finish", str(n), work], capture_output=True, text=True, encoding="utf-8")
        if out.returncode:
            sys.exit(out.stderr)
        print(n, out.stdout.strip().splitlines()[-1][:120])


if cmd == "fill":
    need = [w["id"] for w in allw if sum(C.usable(w, x) == 0 for x in st(w["id"])["ok"]) < 3]
    for k in range(0, len(need), 250):
        L = need[k:k+250]
        p = f"FILL{r}-{k // 250 + 1}"
        C.dump({i: st(i) for i in L}, J(p + ".state.json"))
        open(J(p + ".in.txt"), "w", encoding="utf-8").write("\n".join(
            C.show(C.ALL[i]) + f'\n  合格済み: {", ".join(st(i)["ok"]) or "-"}\n  不合格（使わない）: {", ".join(st(i)["rej"]) or "-"}' for i in L))
        print(p, len(L))
    print("作り直しが必要", len(need))
elif cmd == "merge":
    for p in glob.glob(J(f"FILL{r}-*.state.json")):
        for i, s in load(p).items():
            if i != "_log":
                states[part[i]][i] = s
    save()
elif cmd == "audit":
    d = dc()
    seen = {k: v for p in glob.glob(J("*.audited.json")) for k, v in load(p).items()}
    todo = sorted((i for i in d if set(d[i]) - set(seen.get(i, []))), key=order.get)
    for k in range(0, len(todo), 500):
        name = f"ALL{r}-{k // 500 + 1}"
        out, mp = [], {}
        for n, i in enumerate(todo[k:k+500], 1):
            w = C.ALL[i]
            q = [w["word"]] + d[i]
            random.Random(i + "a" + r).shuffle(q)
            mp[n] = [i, d[i]]
            out.append(f'{n}. {C.blank(w)}\n   {w["example_ja"]}\n   {" / ".join(q)}')
        open(J(name + ".blind.txt"), "w", encoding="utf-8").write("\n".join(out))
        C.dump(mp, J(name + ".map.json"))
        print(name, len(out))
    print("検査が必要", len(todo))
elif cmd == "auditpick":
    seen = {p: load(p) for p in glob.glob(J("*.audited.json"))}
    results = []
    for p in sorted(glob.glob(J(f"ALL{r}-*.map.json"))):
        mp = load(p)
        fl = {}
        for l in open(p.replace(".map.json", ".flag.txt"), encoding="utf-8-sig"):
            m = re.match(r"\s*(\d+)\s*=\s*([^|]*)\|?(.*)", l)
            if m:
                fl[m[1]] = {x.strip().lower() for x in m[3].split("/") + [m[2]]} - {"", "-"}
        miss = [k for k in mp if k not in fl]
        if miss:
            sys.exit(f"{p}: 検査結果がない番号 {miss[:10]} ({len(miss)})")
        results += [(i, l, fl[k]) for k, (i, l) in mp.items()]
    nbad = 0
    for i, l, f in results:
        bad = [x for x in l if x.lower() in f]
        nbad += bool(bad)
        d = seen.setdefault(J(part[i][:2] + ".audited.json"), {})
        d[i] = sorted(set(d.get(i, [])) | set(l) - set(bad))
        s = states[part[i]][i]
        s["rej"] += [x.lower() for x in bad]
        s["ok"] = [x for x in s["ok"] if x.lower() not in s["rej"]]
    for p, d in seen.items():
        C.dump(d, p)
    print(f"{len(results)}語中 指摘 {nbad}語")
    save()

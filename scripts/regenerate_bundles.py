"""Rebuild only the Japanese bundles that contain the given IDs, and update the manifest.

Usage: python scripts/regenerate_bundles.py w0019 i0014 ...
"""
import argparse
from pathlib import Path
from types import SimpleNamespace

import generate_bundles as gen


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("ids", nargs="+")
    parser.add_argument("--nemo", default="http://127.0.0.1:50121")
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1]
    out = root / "audio" / "bundles"
    manifest = gen.read_json(out / "manifest.json")
    overrides = gen.load_overrides()
    rows = {"w": gen.read_json(root / "data" / "vocab.json"),
            "i": gen.read_json(root / "data" / "idioms.json")}
    kinds = {"w": "words", "i": "idioms"}
    unknown = sorted(set(args.ids) - {r["id"] for group in rows.values() for r in group})
    if unknown:
        raise ValueError(f"unknown IDs: {unknown}")
    targets = sorted({(key[0], index // 20) for key in args.ids
                      for index, row in enumerate(rows[key[0]]) if row["id"] == key})
    render = gen.make_voice(SimpleNamespace(nemo=args.nemo), "ja")
    replaced = set()
    for number, (prefix, index) in enumerate(targets, 1):
        group = rows[prefix][index * 20:index * 20 + 20]
        stem = f"{kinds[prefix]}-ja-{index:03}"
        entries = gen.bundle(group, render, "ja", stem, out, overrides)
        for key, entry in entries.items():
            replaced.add(manifest[key]["ja"]["file"])
            manifest[key]["ja"] = entry
        print(f"{number}/{len(targets)} {stem}", flush=True)
    gen.write_json(out / "manifest.json", manifest)
    used = {entry["file"] for item in manifest.values() for entry in item.values()}
    for name in replaced - used:
        (out / name).unlink(missing_ok=True)


if __name__ == "__main__":
    main()

"""Check that reading_overrides.json still produces the reviewed kana (needs VOICEVOX Nemo Engine)."""
import argparse
import json
import urllib.parse
import urllib.request

from generate_bundles import load_overrides


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--nemo", default="http://127.0.0.1:50121")
    parser.add_argument("--style", type=int, default=10006)
    args = parser.parse_args()
    overrides = load_overrides()
    bad = []
    for key, entry in overrides.items():
        url = f"{args.nemo}/audio_query?speaker={args.style}&text=" + urllib.parse.quote(entry["text"])
        with urllib.request.urlopen(urllib.request.Request(url, data=b""), timeout=120) as response:
            kana = json.loads(response.read())["kana"]
        if kana != entry["kana"]:
            bad.append((key, entry["text"], entry["kana"], kana))
    for row in bad:
        print(*row, sep="\t")
    print(f"{len(overrides) - len(bad)}/{len(overrides)} match")
    raise SystemExit(1 if bad else 0)


if __name__ == "__main__":
    main()

"""Do the models do as well in CortX as in the bench? See README.md.

  uv run --no-project --with num2words as_cortx.py

Scores what the ignored Rust test `as_the_bench` wrote in <data>/cortx, next to the bench's own line.
"""
import json, sys
from voice_bench import DATA, P, results, score


def wrong(clips):
    clips = [c for c in clips if c]
    return f"{100 * sum(c['errors'] for c in clips) / max(1, sum(c['words'] for c in clips)):5.1f}" if clips else "    –"


if __name__ == "__main__":
    print(f"{'':34} fr cortx/bench   en cortx/bench")
    for f in sorted((DATA / "cortx").glob("*.json"), key=lambda f: f.stat().st_mtime):
        got, mode = json.loads(f.read_text("utf-8")), f.stem.rpartition("-")[2]
        there = results["live" if mode == "realtime" else "stt"].get((got["bench"] or {}).get(mode), {})
        line = f"{f.stem:34}"
        for lang in ("fr", "en"):
            ids = [i for i in got["text"] if P[i]["lang"] == lang]
            known = [(c.get("v") or c) if "errors" in c else None for i in ids if (c := there.get(i))]
            line += f" {wrong([score(i, got['text'][i] or '') for i in ids])} /{wrong(known)}   "
        print(line, "  nothing:", *[i for i, t in got["text"].items() if not t]) if not all(got["text"].values()) else print(line)

"""Writes scores.json and RESULTS.md from what the bench measured here. See README.md.

  uv run --no-project report.py

Only scores leave your computer: no recording, no transcript. A model already in scores.json that
was not tested here keeps its line, so a new model can be added without testing the others again.
"""
import datetime, json, os, pathlib

HERE = pathlib.Path(__file__).parent
DATA = pathlib.Path(os.environ.get("VOICE_BENCH_DIR") or pathlib.Path(os.environ["LOCALAPPDATA"]) / "voice-bench")
load = lambda f: json.loads(f.read_text("utf-8"))
CATALOG, PHRASES, SCORES = load(HERE / "catalog.json"), load(HERE / "phrases.json"), HERE / "scores.json"
CLASSES = {"en ligne": "online", "léger": "light", "moyen": "medium", "lourd": "heavy"}
LICENCES = {"communautaire gratuite": "free community", "licence Youdao": "Youdao", "licence Liquid": "Liquid", "à vérifier": "to check",
            "Boson non commerciale": "Boson, non-commercial", "service Microsoft": "Microsoft service", "service Google": "Google service", "service Anthropic": "Anthropic service"}
KINDS = {"court": "short", "moyen": "medium", "long": "long", "technique": "technical"}
NAMES = {"live-nemotron-unified": "Nemotron Unified 0.6B, fast setting", "live-nemotron-unified-cortx": "Nemotron Unified 0.6B, CortX's setting",
         "edge": "Edge TTS (online, free)", "claude": "Claude (dictated by hand)"}

# Where the published scores come from: on which recordings, by whom.
SAID_BY = {"FLEURS, mesuré par transcribe.cpp": ("FLEURS", "transcribe.cpp"), "FLEURS, fiche Fluid Speech": ("FLEURS", "Fluid Speech"), "FLEURS en direct, fiche R2T2": ("FLEURS", "NetEase Youdao"),
           "FLEURS, fiche NVIDIA (version complète)": ("FLEURS", "NVIDIA"), "MiniMax pour le français, fiche Libra": ("MiniMax", "Libra")}


def published(m):
    """What others measured of it, when we know where it comes from."""
    on = SAID_BY.get(m.get("said_by"))
    return {"said": {k: v for k, v in m["said"].items() if v is not None}, "said_on": on[0], "said_by": on[1]} if on else {}


def mean(values, digits=2):
    values = [v for v in values if v is not None]
    return round(sum(values) / len(values), digits) if values else None


def wrong(heard):
    """Percentage of wrong words."""
    words = sum(h["words"] for h in heard)
    return round(100 * sum(h["errors"] for h in heard) / words, 1) if words else None


def measured(results, kind, mid, lang):
    phrases = [(p, c) for p in PHRASES if p["lang"] == lang and (c := results[kind].get(mid, {}).get(p["id"])) and not c.get("error")]
    clips = [c for _, c in phrases]
    heard = [c for c in clips if "errors" in c]
    timed = [c for c in clips if c.get("wall_s") and c.get("audio_s")]
    got = {"phrases": len(clips), "wrong": wrong(heard), "speed": round(sum(c["audio_s"] for c in timed) / sum(c["wall_s"] for c in timed), 1) if timed else None}
    if kind == "tts":
        stars = [results["ratings"].get(f"{mid}/{p['id']}") for p, _ in phrases]
        got |= {"rating": mean(stars, 1), "ratings": sum(s is not None for s in stars)}
    else:
        got |= {"wrong_list": wrong([c["v"] for c in heard if c.get("v")]), "wrong_clean": wrong([c["n"] for c in heard if c.get("n")]),
                "by_kind": {KINDS[size]: wrong([c for p, c in phrases if p["size"] == size and "errors" in c]) for size in dict.fromkeys(p["size"] for p in PHRASES)}}
        if kind == "live": got |= {"word_late_s": mean([c.get("late_s") for c in clips]), "end_late_s": mean([c.get("end_s") for c in clips])}
    return {k: v for k, v in got.items() if v is not None}


def collect(results, known):
    models = {}
    for m in CATALOG:
        langs = {lang: got for lang in m["langs"] if (got := measured(results, m["kind"], m["id"], lang)).get("phrases")}
        said = results["status"].get(m["id"], {})
        if langs:
            models[m["id"]] = {"kind": m["kind"], "name": NAMES.get(m["id"], m["name"]), "mb": m["mb"], "class": CLASSES[m["class"]], "license": LICENCES.get(m["license"], m["license"]), **published(m), **langs}
            voices = {k.partition("@")[2]: stars for k in results["tts"] if k.startswith(m["id"] + "@")
                      if (stars := mean([results["ratings"].get(f"{k}/{p['id']}") for p in PHRASES], 1)) is not None}
            if voices: models[m["id"]]["voices"] = voices
        elif "untested" not in known.get(m["id"], {"untested": ""}): models[m["id"]] = known[m["id"]] | published(m)
        else: models[m["id"]] = {"kind": m["kind"], "name": NAMES.get(m["id"], m["name"]), "mb": m["mb"], "class": CLASSES[m["class"]], "license": LICENCES.get(m["license"], m["license"]),
                                 "untested": "failed" if said and not said["ok"] else "not run"}
    return models


def cell(x, unit=""):
    return "–" if x is None else f"{x:g}{unit}"


def table(head, rows):
    return "\n".join(["| " + " | ".join(head) + " |", "|---" + "|--:" * (len(head) - 1) + "|", *("| " + " | ".join(r) + " |" for r in rows)])


def report(date, models):
    of = lambda kind: [m for m in models.values() if m["kind"] == kind and "untested" not in m]
    get = lambda m, lang, key: m.get(lang, {}).get(key)
    last = lambda x: float("inf") if x is None else x
    pair = lambda m, lang: cell(get(m, lang, "wrong")) + (f" / {cell(get(m, lang, 'wrong_list'))}" if get(m, lang, "wrong_list") is not None else "")
    about = lambda m: [cell(m["mb"] or None), m["license"]]
    speed = lambda m: cell(mean([get(m, lang, "speed") for lang in ("fr", "en")], 0), "×")
    best = lambda m: min(last(get(m, "fr", "wrong")), last(get(m, "fr", "wrong_list")))
    stt = [[m["name"], pair(m, "fr"), pair(m, "en"), cell((get(m, "fr", "by_kind") or {}).get("technical")), speed(m), *about(m)] for m in sorted(of("stt"), key=best)]
    live = [[m["name"], pair(m, "fr"), pair(m, "en"), cell(get(m, "fr", "word_late_s"), " s"), cell(get(m, "fr", "end_late_s"), " s"), *about(m)] for m in sorted(of("live"), key=best)]
    tts = [[m["name"], cell(get(m, "fr", "rating")), cell(get(m, "en", "rating")), cell(get(m, "fr", "wrong")), cell(get(m, "en", "wrong")), speed(m), *about(m)]
           for m in sorted(of("tts"), key=lambda m: -(get(m, "fr", "rating") or 0))]
    voices = [f"- {m['name']}: " + ", ".join(f"{v} {cell(s)}" for v, s in sorted(m["voices"].items(), key=lambda x: -x[1])) for m in of("tts") if m.get("voices")]
    never = lambda why: ", ".join(f"{m['name']} ({m['kind']})" for m in models.values() if m.get("untested") == why)
    parts = [f"# Results of {date}", "Written by `report.py` from `scores.json`: do not edit. What was chosen, and why, is in the [README](README.md).",
             "One person's voice and ears, one computer (Ryzen 7 9800X3D, Radeon RX 9070 XT, Windows 11), 26 phrases: a gap of one point means nothing.",
             "## Dictation, after the fact", "Percentage of wrong words, without / with the list of the user's own words when the model takes one. Technical: French phrases full of English technical terms. Speed: seconds of speech heard in a second. Size in MB.",
             table(["Model", "French", "English", "Technical", "Speed", "Size", "Licence"], stt),
             "## Dictation, live", "The same, the words being written while one speaks. Word: from the end of a word to the moment it is on screen for good. End: from the end of the recording to the final text.",
             table(["Model", "French", "English", "Word", "End", "Size", "Licence"], live),
             "## Voices", "Ratings out of 5, given without knowing which voice was speaking. Misheard: percentage of words a dictation model did not recognise. Speed: seconds of speech made in a second, loading included.",
             table(["Model", "French", "English", "Misheard fr", "Misheard en", "Speed", "Size", "Licence"], tts)]
    if voices: parts += ["Ratings of the voices a model comes with, given knowing which one was speaking:", "\n".join(voices)]
    if never("failed"): parts += ["Did not run, or too slow for this computer: " + never("failed") + "."]
    if never("not run"): parts += ["In the catalog, never tested: " + never("not run") + "."]
    return "\n\n".join(parts) + "\n"


if __name__ == "__main__":
    known = load(SCORES)["models"] if SCORES.exists() else {}
    date, models = datetime.date.today().isoformat(), collect(load(DATA / "results.json"), known)
    lines = ",\n".join(f"  {json.dumps(k)}: {json.dumps(m, ensure_ascii=False)}" for k, m in models.items())
    SCORES.write_text(f'{{"date": "{date}", "models": {{\n{lines}\n}}}}\n', "utf-8", newline="\n")
    (HERE / "RESULTS.md").write_text(report(date, models), "utf-8", newline="\n")
    print(f"{sum('untested' not in m for m in models.values())} models in RESULTS.md and scores.json")

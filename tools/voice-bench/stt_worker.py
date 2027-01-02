"""One model, one process: its memory is freed when it ends. Job on stdin, one JSON line per result."""
import json, sys, time, wave
import numpy as np
import transcribe_cpp as t

def pcm(path):
    with wave.open(path) as w:
        return np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768

def say(**kw):
    print("@@" + json.dumps(kw), flush=True)

job = json.load(sys.stdin)
gpu = next((d for d in t.backends() if d.device_type == "gpu"), None) if callable(t.backends) else None
t0 = time.perf_counter()
with t.Model(job["model"], **({"device": gpu} if gpu else {})) as model:
    say(load_s=time.perf_counter() - t0, device=gpu.description if gpu else "CPU")
    langs = list(getattr(model.capabilities, "languages", None) or [])
    def lang(code):
        return code if code in langs else next((l for l in langs if l.lower().startswith(code + "-")), None)
    with model.session() as s:
        def run(it, **kw):
            try:
                return s.run(pcm(it["wav"]), language=lang(it["lang"]), **kw).text
            except t.UnsupportedRequest:  # a model that finds the language itself
                return s.run(pcm(it["wav"]), **kw).text
        terms = job.get("vocabulary")
        def hints(it):
            """How this model is told the words to expect, or None."""
            if model.supports("vocabulary"): return {"vocabulary": terms}
            if model.supports("instruct"):
                ask = "Transcris cet enregistrement mot pour mot, en français, sans rien ajouter." if it["lang"] == "fr" else "Transcribe this recording word for word, in English, without adding anything."
                return {"task": "instruct", "prompt": f"{ask} {'Mots possibles' if it['lang'] == 'fr' else 'Possible words'} : {', '.join(terms)}."}
        def options():
            """The live settings of the job: {"parakeet_buffered": {...}} etc."""
            kinds = {"buffered": t.ParakeetBufferedStreamOptions, "voxtral": t.VoxtralRealtimeStreamOptions}
            return next((kinds[k](**v) for k, v in (job.get("options") or {}).items()), None)
        def live(it, **kw):
            """The recording a tenth of a second at a time, as CortX does. The clock is computed: a piece cannot be
            heard before it was said, nor before the previous one is done. So no need to wait for real."""
            audio, step, done, seen = pcm(it["wav"]), 1600, 0.0, []
            try: stream = s.stream(language=lang(it["lang"]), family=options(), **kw)
            except t.UnsupportedRequest: stream = s.stream(family=options(), **kw)
            busy = 0.0
            with stream:
                for i in range(0, len(audio), step):
                    t1 = time.perf_counter()
                    changed = stream.feed(audio[i:i + step]).result_changed
                    text = stream.text().display if changed else None
                    took = time.perf_counter() - t1
                    done, busy = max(done, min(i + step, len(audio)) / 16000) + took, busy + took
                    if text is not None: seen.append([round(done, 3), text])
                t1 = time.perf_counter()
                stream.finalize(); text = stream.text().display
                took = time.perf_counter() - t1
                done, busy = max(done, len(audio) / 16000) + took, busy + took
            return {"text": text.strip(), "events": seen + [[round(done, 3), text]], "end_s": done - len(audio) / 16000, "wall_s": busy}
        if job.get("words"):  # when each word was said, to measure how late the live models are
            for it in job["items"]:
                r = s.run(pcm(it["wav"]), language=lang(it["lang"]), timestamps="word")
                say(id=it["id"], words=[[w.text, w.t1_ms / 1000] for w in r.words])
            sys.exit()
        if job.get("live"):
            live(job["items"][0])  # warm-up
            hear = [(i, {}, "") for i in job["items"]] + [(i, {"vocabulary": terms}, "_v") for i in job["items"] if terms and model.supports("vocabulary")]
            for it, kw, tag in hear:
                try: say(id=it["id"] + tag, **live(it, **kw))
                except t.TranscribeError as e: say(id=it["id"] + tag, error=f"{type(e).__name__}: {e}")
            sys.exit()
        say(features=[f for f in ("vocabulary", "context_prompt", "instruct") if model.supports(f)])
        run(job["items"][0])  # warm-up: shaders are compiled on the first run
        for it, kw, tag in [(i, {}, "") for i in job["items"]] + [(i, hints(i), "_v") for i in job["items"] if terms and not i["id"].endswith("_n") and hints(i)]:
            try:
                t1 = time.perf_counter()
                text = run(it, **kw)
                say(id=it["id"] + tag, text=text.strip(), wall_s=time.perf_counter() - t1)
            except t.TranscribeError as e:
                say(id=it["id"] + tag, error=f"{type(e).__name__}: {e}")

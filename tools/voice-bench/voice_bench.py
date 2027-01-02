# /// script
# requires-python = ">=3.11"
# dependencies = ["transcribe-cpp==0.6.0", "numpy", "num2words", "edge-tts", "espeakng-loader"]
# ///
"""Benchmark of speech-to-text and text-to-speech models. See README.md.

  uv run voice_bench.py                     the page, on http://127.0.0.1:8765
  uv run voice_bench.py --run ID...         runs models without the page (also: live, stt, tts, judge)
  uv run voice_bench.py --get ID...         only downloads the models, four at a time (also: live, stt, tts)
  uv run voice_bench.py --clean             deletes the models and the engine
"""
import asyncio, difflib, http.client, json, msvcrt, os, pathlib, re, shutil, socket, statistics, subprocess, sys, threading, time, unicodedata, urllib.parse, urllib.request, wave, zipfile
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

HERE = pathlib.Path(__file__).parent
DATA = pathlib.Path(os.environ.get("VOICE_BENCH_DIR") or pathlib.Path(os.environ["LOCALAPPDATA"]) / "voice-bench")
ENGINE, MODELS, REC, TTS, REF, TMP = (DATA / d for d in ("engine", "models", "recordings", "tts", "ref", "tmp"))
RESULTS = DATA / "results.json"
ENGINE_URL = "https://github.com/0xShug0/audio.cpp/releases/download/v0.9.10-preview/audio-v0.9.10-preview-bin-windows-x64-vulkan.zip"
# Human voices under CC BY 4.0 (CML-TTS, VCTK), the same for every model that clones one.
REFS = {"fr": "cml-tts/fr/10179_11051_000005-0001_enhanced.wav", "en": "vctk/p225_023_enhanced.wav"}
RNNOISE = "https://raw.githubusercontent.com/GregorR/rnnoise-models/3eee541a283fd3b8f81b85b1748e3b9ccbefa04d/somnolent-hogwash-2018-09-01/sh.rnnn"
JUDGE = "cohere2"  # writes down what the voices say
CLOCK = "parakeet-ultra"  # tells when each word of a recording was said
PORT = int(os.environ.get("VOICE_BENCH_PORT", 8765))
CATALOG = json.loads((HERE / "catalog.json").read_text("utf-8"))
BY_ID = {m["id"]: m for m in CATALOG}
PHRASES = json.loads((HERE / "phrases.json").read_text("utf-8"))
P = {p["id"]: p for p in PHRASES}
NOWIN = getattr(subprocess, "CREATE_NO_WINDOW", 0)

lock, cleaning = threading.RLock(), threading.Lock()
results = {"live": {}, "times": {}, "stt": {}, "tts": {}, "ratings": {}, "status": {}, "refs": {},
           "vocabulary": json.loads((HERE / "vocabulary.json").read_text("utf-8"))}
if RESULTS.exists():
    results |= json.loads(RESULTS.read_text("utf-8"))
queue: list[str] = []
now = {"id": None, "step": "", "pct": None}
proc: subprocess.Popen | None = None
stopping = False
ahead = threading.local()  # .id: the model this thread downloads before its turn
progress: dict[str, int] = {}
fetching = {m.get("files_of", m["id"]): threading.Lock() for m in CATALOG}


class Stopped(Exception): ...


def save():
    with lock:
        tmp = RESULTS.with_suffix(".tmp")
        tmp.write_text(json.dumps(results, ensure_ascii=False, indent=1), "utf-8")
        tmp.replace(RESULTS)


# --- comparing texts -------------------------------------------------------
def words(text, lang):
    from num2words import num2words
    t = unicodedata.normalize("NFKC", text).lower().replace("’", "'").replace("œ", "oe").replace("æ", "ae")
    t = re.sub(r"<[^>]{1,20}>|\[[^\]]{1,20}\]", " ", t)
    hour, euro = ("heures", "euros") if lang == "fr" else ("", "euros")
    t = re.sub(r"\b(?:euh+|heu+|uh+|um+|hum+|hmm+)\b", " ", t)  # leaving hesitations out is not a mistake
    t = re.sub(r"(\d+)(?:st|nd|rd|th)\b", lambda m: num2words(int(m[1]), lang="en", to="ordinal"), t)
    t = re.sub(r"(\d+)\s*(?:h|:)\s*(\d\d)\b", rf"\1 {hour} \2", t)
    t = re.sub(r"(\d+)\s*€|€\s*(\d+)", lambda m: f"{m[1] or m[2]} {euro}", t)
    t = re.sub(r"\d+", lambda m: f" {num2words(int(m[0]), lang=lang)} ", t)
    return re.sub(r"[^\w]+|_", " ", t).split()


def align(a, b):
    """Levenshtein, and its steps: [same|sub|del|ins, expected, got]."""
    d = [[i + j if not i * j else 0 for j in range(len(b) + 1)] for i in range(len(a) + 1)]
    for i in range(1, len(a) + 1):
        for j in range(1, len(b) + 1):
            d[i][j] = min(d[i-1][j] + 1, d[i][j-1] + 1, d[i-1][j-1] + (a[i-1] != b[j-1]))
    ops, i, j = [], len(a), len(b)
    while i or j:
        if i and j and d[i][j] == d[i-1][j-1] + (a[i-1] != b[j-1]):
            ops.append(["same" if a[i-1] == b[j-1] else "sub", a[i-1], b[j-1]]); i -= 1; j -= 1
        elif i and d[i][j] == d[i-1][j] + 1:
            ops.append(["del", a[i-1], ""]); i -= 1
        else:
            ops.append(["ins", "", b[j-1]]); j -= 1
    return d[-1][-1], ops[::-1]


def rejoin(a, b):
    """"use effect" becomes "useeffect" when the other text writes it in one word."""
    whole, out, i = set(b), [], 0
    while i < len(a):
        n = next((n for n in (3, 2) if i + n <= len(a) and "".join(a[i:i+n]) in whole and a[i] not in whole), 1)
        out.append("".join(a[i:i+n])); i += n
    return out


def score(pid, text):
    p = P[pid]
    ref, hyp = words(p["text"], p["lang"]), words(text, p["lang"])
    errs, ops = align(rejoin(ref, hyp), rejoin(hyp, ref))
    # Letters without spaces: "push up" / "pushup" is not a mistake of hearing.
    cerr, _ = align("".join(ref), "".join(hyp))
    heard = "".join(hyp)
    missed = [t for t in p.get("terms", []) if "".join(words(t, p["lang"])) not in heard]
    return {"text": text, "errors": errs, "words": len(ref), "cerr": cerr, "chars": len("".join(ref)), "ops": ops, "missed": missed}


# --- files -----------------------------------------------------------------
def step(text, pct=None):
    if getattr(ahead, "id", None):
        if pct is not None: progress[ahead.id] = pct
        return
    now.update(step=text, pct=pct)
    if "--run" in sys.argv and pct is None:
        print("  ", text, flush=True)


def fetch(url, dest: pathlib.Path, size=None, label=""):
    if dest.exists() and (size is None or dest.stat().st_size == size):
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    part = dest.with_name(dest.name + ".part")
    step(f"Téléchargement {label or dest.name}")
    for attempt in range(4):
        have = part.stat().st_size if part.exists() else 0
        try:
            if size and have == size: part.replace(dest); return dest
            if size and have > size: part.unlink(); have = 0
            req = urllib.request.Request(url, headers={"Range": f"bytes={have}-"} if have else {})
            with urllib.request.urlopen(req, timeout=60) as r, open(part, "ab" if r.status == 206 else "wb") as f:
                done = have if r.status == 206 else 0
                while chunk := r.read(1 << 20):
                    if stopping or getattr(ahead, "id", None) and ahead.id not in queue + [now["id"]]: raise Stopped
                    f.write(chunk); done += len(chunk)
                    if size: step(f"Téléchargement {label or dest.name}", round(100 * done / size))
            if size and part.stat().st_size != size:
                raise OSError("fichier incomplet")
            part.replace(dest)
            return dest
        except OSError as e:
            if attempt == 3: raise RuntimeError(f"téléchargement impossible : {e}")
            time.sleep(2 * (attempt + 1))


def model_files(m):
    """Only one download of a model at a time: the one ahead, the one of its turn, another voice_bench."""
    MODELS.mkdir(parents=True, exist_ok=True)
    folder = m.get("files_of", m["id"])  # the live test of a model uses the files of the other one
    with fetching[folder], open(MODELS / f"{folder}.lock", "w") as f:
        while True:
            try: msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1); break
            except OSError:
                if stopping: raise Stopped
                time.sleep(1)
        return fetch_model(m)


def fetch_model(m):
    root = pathlib.PurePosixPath(m["files"][0]["path"]).parent
    out = []
    for f in m["files"]:
        p = pathlib.PurePosixPath(f["path"])
        rel = p.relative_to(root) if p.is_relative_to(root) else pathlib.PurePosixPath(p.name)
        url = f"https://huggingface.co/{m['repo']}/resolve/main/{urllib.parse.quote(f['path'])}"
        out.append(fetch(url, MODELS / m.get("files_of", m["id"]) / str(rel), f["size"], m["name"]))
    if m.get("kroko"):  # their own format: the engine comes with a converter
        native = out[0].parent / "native"
        if not native.exists():
            code, said = run(["uv", "run", "-q", "--no-project", "--with", "numpy", "--with", "onnx", "--with", "safetensors", "python", ENGINE / "tools/gguf/kroko_asr/kroko_asr_onnx_extract.py", out[0], native, "--overwrite"])
            if code: shutil.rmtree(native, ignore_errors=True); raise RuntimeError(last_error(said))
        return [native]
    return out


def ensure_engine():
    exe = ENGINE / "audiocpp_cli.exe"
    if not exe.exists():
        z = fetch(ENGINE_URL, TMP / "engine.zip", label="du moteur audio.cpp")
        with zipfile.ZipFile(z) as f: f.extractall(ENGINE)
        z.unlink()
    return exe


def ffmpeg(*args, cwd=None):
    subprocess.run(["ffmpeg", "-v", "error", "-y", *map(str, args)], check=True, creationflags=NOWIN, capture_output=True, cwd=cwd)


def run(cmd, stdin=None, timeout=1500, env=None):
    """Runs a program that can be stopped from the page; (return code, output)."""
    global proc
    with lock:
        if stopping: raise Stopped
        p = subprocess.Popen(list(map(str, cmd)), stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                                creationflags=NOWIN, env=env, cwd=ENGINE if ENGINE.exists() else None, text=True, encoding="utf-8", errors="replace")
        if not getattr(ahead, "id", None): proc = p  # a conversion made ahead is not the running test
    try:
        out, _ = p.communicate(stdin, timeout=timeout)
    except subprocess.TimeoutExpired:
        p.kill(); p.communicate()
        raise RuntimeError(f"trop long : arrêté après {timeout // 60} minutes")
    with lock:
        if proc is p: proc = None
    if stopping: raise Stopped
    return p.returncode, out


def last_error(out):
    lines = [l.strip() for l in out.splitlines() if l.strip()]
    return next((l for l in reversed(lines) if re.search(r"error|fail|invalid|unsupported|missing", l, re.I)), lines[-1] if lines else "aucune sortie")[:300]


def refused(out, reqs):
    """Some models refuse what others need (the language, the words of the voice to imitate): takes it out, for another try."""
    no = re.search(r"unknown .{1,40} request option: (\w+)", out)
    if not no or no[1] in ("id", "text", "voice_id") or not any(no[1] in q for q in reqs): return False
    for q in reqs: q.pop(no[1], None)
    return True


# --- speech to text --------------------------------------------------------
def transcribe(m, items, vocabulary=()):
    """items: [{id, wav, lang}] → {id: {text, wall_s} | {error}}. With a vocabulary, the models that
    take one listen a second time with it: those answers are under id + "_v"."""
    files = model_files(m)
    step(f"{m['name']} écoute {len(items)} enregistrements")
    res = {}
    if m["engine"] == "tcpp":
        code, out = run([sys.executable, HERE / "stt_worker.py"], json.dumps({"model": str(files[0]), "items": items, "vocabulary": list(vocabulary)}))
        for l in out.splitlines():
            if l.startswith("@@"):
                r = json.loads(l[2:])
                if "id" in r: res[r.pop("id")] = r
        if not res: raise RuntimeError(last_error(out))
        return res
    out_dir = TMP / m["id"]
    shutil.rmtree(out_dir, ignore_errors=True); out_dir.mkdir(parents=True)
    seq = out_dir / "seq.json"
    reqs = [{"id": "warmup", "audio": items[0]["wav"], "language": items[0]["lang"]}] + [{"id": i["id"], "audio": i["wav"], "language": i["lang"]} for i in items]
    if vocabulary and m.get("vocab"):
        reqs += [{"id": i["id"] + "_v", "audio": i["wav"], "language": i["lang"], "text": m["vocab"].format(", ".join(vocabulary))} for i in items if not i["id"].endswith("_n")]
    cmd = [ensure_engine(), "--task", "asr", "--family", m["family"], "--model", files[0], "--backend", "vulkan", "--request-sequence", seq, "--out-dir", out_dir, "--metrics"]
    for o in m.get("session", []): cmd += ["--session-option", o]
    while True:
        seq.write_text(json.dumps({"requests": reqs}), "utf-8")
        code, out = run(cmd)
        if not refused(out, reqs): break
    (out_dir / "log.txt").write_text(out, "utf-8")
    cur = None
    for l in out.splitlines():
        if l.startswith("request_id="): cur = l[11:]
        elif g := re.match(r"(?:text|text_output|transcript)(?:\[.*?\])?=(.*)", l):
            res.setdefault(cur, {})["text"] = g[1].strip()
        elif g := re.match(r"metrics\[(.+?)\]\.wall_ms=([\d.]+)", l): res.setdefault(g[1], {})["wall_s"] = float(g[2]) / 1000
    res.pop("warmup", None)
    res = {k: v for k, v in res.items() if "text" in v}
    if not res: raise RuntimeError(last_error(out))
    return res


def recordings():
    return [{"id": p["id"], "wav": str(REC / f"{p['id']}.wav"), "lang": p["lang"]} for p in PHRASES if (REC / f"{p['id']}.wav").exists()]


def cleaned(pid):
    """The same take without its background noise (RNNoise)."""
    src, out = REC / f"{pid}.wav", REC / f"{pid}.clean.wav"
    with cleaning:
        if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
            net = fetch(RNNOISE, REF / "rnnoise.txt", label="de RNNoise")
            ffmpeg("-i", src, "-af", f"aresample=48000,arnndn=m={net.name}", "-ac", 1, "-ar", 16000, "-c:a", "pcm_s16le", "-bitexact", out, cwd=net.parent)
    return out


def seconds(path):
    return max(0.01, (pathlib.Path(path).stat().st_size - 44) / 32000)  # 16 kHz, mono, 16 bits


def run_stt(m):
    items = [i for i in recordings() if i["lang"] in m["langs"]]
    if not items: raise RuntimeError("enregistre d'abord les phrases (onglet 1)")
    clean_takes = [{**i, "id": i["id"] + "_n", "wav": str(cleaned(i["id"]))} for i in items]
    got = transcribe(m, items + clean_takes, results["vocabulary"])
    res = {}
    for i in items:
        id, g, v = i["id"], got.get(i["id"], {}), got.get(i["id"] + "_v", {})
        res[id] = {**score(id, g["text"]), "wall_s": g.get("wall_s"), "audio_s": seconds(i["wav"])} if "text" in g else {"error": g.get("error", "pas de réponse")}
        for tag, other in (("v", v), ("n", got.get(id + "_n", {}))):
            if "text" in g and "text" in other: res[id][tag] = {**score(id, other["text"]), "wall_s": other.get("wall_s")}
    with lock: results["stt"][m["id"]] = res


# --- live speech to text ---------------------------------------------------
def word_times(items):
    """When each word of the recordings was said: {id: [[word, second it ends]]}."""
    todo = [i for i in items if i["id"] not in results["times"]]
    if todo:
        files = model_files(BY_ID[CLOCK])
        step("Repérage des mots dans tes enregistrements")
        _, out = run([sys.executable, HERE / "stt_worker.py"], json.dumps({"model": str(files[0]), "items": todo, "words": True}))
        for l in out.splitlines():
            if l.startswith("@@") and "words" in (r := json.loads(l[2:])): results["times"][r["id"]] = r["words"]
        save()
    return results["times"]


def lateness(events, spoken):
    """Median time between the end of a word and the moment it is on screen for good."""
    split = lambda t: re.findall(r"\w+", t.lower())
    final, shown = split(events[-1][1]), []
    steady = len(final)
    for at, text in reversed(events):  # how many words, from the first, never changed after this moment
        now_ = split(text)
        n = next((i for i, (a, b) in enumerate(zip(now_, final)) if a != b), min(len(now_), len(final)))
        steady = min(steady, n); shown.append((at, steady))
    on = [next(at for at, n in reversed(shown) if n > i) for i in range(len(final))]
    said = [(w, at) for text, at in spoken for w in split(text)]
    same = difflib.SequenceMatcher(None, [w for w, _ in said], final, autojunk=False).get_matching_blocks()
    late = [on[b.b + k] - said[b.a + k][1] for b in same for k in range(b.size)]
    return statistics.median(late) if late else None


def live_server(m, items, vocabulary):
    """Models of audio.cpp, through its server, with the recordings sent at the speed of speech."""
    global proc
    with socket.socket() as s: s.bind(("127.0.0.1", 0)); port = s.getsockname()[1]
    files, exe, log = model_files(m), ensure_engine().with_name("audiocpp_server.exe"), TMP / f"{m['id']}.log"
    TMP.mkdir(parents=True, exist_ok=True)
    cmd = [exe, "--host", "127.0.0.1", "--port", port, "--backend", m.get("backend", "vulkan"), "--model", files[0], "--family", m["family"], "--model-id", "live", "--task", "asr", "--mode", "streaming", "--no-ui"]
    for o in m.get("session", []): cmd += ["--session-option", o]
    step(f"{m['name']} démarre")
    with open(log, "w", encoding="utf-8") as f:
        with lock:
            if stopping: raise Stopped
            server = proc = subprocess.Popen(list(map(str, cmd)), stdout=f, stderr=subprocess.STDOUT, creationflags=NOWIN, cwd=ENGINE)
    told = True
    def hear(it, prompt=""):
        with wave.open(it["wav"]) as w: pcm = w.readframes(w.getnframes())
        q = {"model": "live"} | ({"language": m.get("lang", {}).get(it["lang"], it["lang"])} if told else {}) | ({"prompt": prompt} if prompt else {})
        events, text, failed, sock = [], "", None, socket.create_connection(("127.0.0.1", port), timeout=120)
        sock.sendall(f"POST /v1/audio/transcriptions/live?{urllib.parse.urlencode(q)} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nContent-Type: application/octet-stream\r\nTransfer-Encoding: chunked\r\n\r\n".encode())
        t0 = time.perf_counter()
        def read():
            nonlocal text, failed
            try:
                r = http.client.HTTPResponse(sock); r.begin()
                if r.status != 200: failed = r.read().decode("utf-8", "replace")[:300]; return
                for l in r:
                    if not l.startswith(b"data: {"): continue
                    e, at = json.loads(l[6:]), round(time.perf_counter() - t0, 3)
                    if e["type"] == "transcript.text.delta": text += e["delta"]; events.append([at, text])
                    elif e["type"] == "transcript.text.partial": events.append([at, text + e["text"]])
                    elif e["type"] == "transcript.text.done": events.append([at, e["text"]]); return
                    elif "error" in e["type"]: failed = str(e)[:300]; return
            except (OSError, ValueError, http.client.HTTPException) as e: failed = failed or str(e)
        reader = threading.Thread(target=read, daemon=True); reader.start()
        try:
            for i in range(0, len(pcm), 3200):
                part = pcm[i:i + 3200]
                time.sleep(max(0, t0 + (i + len(part)) / 32000 - time.perf_counter()))
                if stopping: raise Stopped
                sock.sendall(f"{len(part):x}\r\n".encode() + part + b"\r\n")
            tail = bytes(32 * m.get("tail_ms", 0) // 2 * 2)
            if tail: sock.sendall(f"{len(tail):x}\r\n".encode() + tail + b"\r\n")
            sock.sendall(b"0\r\n\r\n")
        except OSError as e: failed = failed or str(e)
        reader.join(90); sock.close()
        if stopping: raise Stopped
        if failed or not events: return {"error": failed or "pas de réponse"}
        return {"text": events[-1][1].strip(), "events": events, "end_s": events[-1][0] - len(pcm) / 32000}
    try:
        for _ in range(600):
            if stopping: raise Stopped
            if server.poll() is not None: raise RuntimeError(last_error(log.read_text("utf-8", "replace")))
            try: socket.create_connection(("127.0.0.1", port), timeout=1).close(); break
            except OSError: time.sleep(0.5)
        first = hear(items[0])  # the model is loaded and its shaders compiled on the first request
        told = "request option: language" not in first.get("error", "")  # some find it themselves, and refuse to be told
        step(f"{m['name']} écoute en direct")
        res = {i["id"]: hear(i) for i in items}
        if all("error" in r for r in res.values()): raise RuntimeError(next(iter(res.values()))["error"])
        if vocabulary and m.get("live_prompt"): res |= {i["id"] + "_v": hear(i, ", ".join(vocabulary)) for i in items}
        return res
    finally:
        server.kill(); server.wait(); proc = None


def run_live(m):
    items = [i for i in recordings() if i["lang"] in m["langs"]]
    if not items: raise RuntimeError("enregistre d'abord les phrases (onglet 1)")
    times = word_times(items)
    if m["engine"] == "audiocpp": got = live_server(m, items, results["vocabulary"])
    else:
        files = model_files(m)
        step(f"{m['name']} écoute en direct")
        _, out = run([sys.executable, HERE / "stt_worker.py"], json.dumps({"model": str(files[0]), "items": items, "vocabulary": results["vocabulary"], "live": True, "options": m.get("live_options")}))
        got = {r.pop("id"): r for l in out.splitlines() if l.startswith("@@") and "id" in (r := json.loads(l[2:]))}
        if not got: raise RuntimeError(last_error(out))
    res = {i["id"]: live_score(i["id"], got.get(i["id"], {"error": "pas de réponse"}), seconds(i["wav"]), times) for i in items}
    for i in items:
        v = got.get(i["id"] + "_v", {})
        if "text" in v and "errors" in res[i["id"]]: res[i["id"]]["v"] = score(i["id"], v["text"])
    with lock: results["live"][m["id"]] = res


def live_score(pid, g, audio_s, times):
    if "text" not in g: return {"error": g.get("error", "pas de réponse")}
    return {**score(pid, g["text"]), "wall_s": g.get("wall_s"), "audio_s": audio_s, "end_s": g["end_s"], "late_s": lateness(g["events"], times.get(pid, []))}


# --- text to speech --------------------------------------------------------
def reference(lang):
    raw = fetch(f"https://huggingface.co/kyutai/tts-voices/resolve/main/{REFS[lang]}", REF / f"{lang}-raw.wav", label="de la voix de référence")
    wav = REF / f"{lang}.wav"
    if not wav.exists(): ffmpeg("-i", raw, "-ac", 1, "-ar", 24000, "-t", 12, wav)
    if lang not in results["refs"]:
        w16 = REF / f"{lang}-16k.wav"
        ffmpeg("-i", wav, "-ac", 1, "-ar", 16000, w16)
        results["refs"][lang] = transcribe(BY_ID[JUDGE], [{"id": lang, "wav": str(w16), "lang": lang}])[lang]["text"]
        save()
    return str(wav), results["refs"][lang]


TONES = {"informative": "clear and informative"}  # Libra's own words for it
SAMPLE = ("fr-c2", "fr-l2", "fr-t3", "en-c2", "en-m2")  # what every voice of a model says


def run_tts(m, voices=False):
    """Every phrase with the model's first voice; or a few phrases with each of its voices, kept under "model@voice"
    or "model@voice+style", "+fast" being its quick pace and "+x1.2" the sound sped up afterwards. A second run only adds the missing phrases, so that your ratings stay."""
    mine = [p for p in PHRASES if p["lang"] in m["langs"]]
    if voices: jobs = [(f"{m['id']}@{v}", p, v) for l, names in m["voices"].items() for v in names for p in mine if p["lang"] == l and p["id"] in SAMPLE]
    else: jobs = [(m["id"], p, m.get("voice", {}).get(p["lang"])) for p in mine]
    jobs = [j for j in jobs if "error" in results["tts"].get(j[0], {}).get(j[1]["id"], {"error": 1})] or jobs
    raw = TMP / f"{m['id']}-tts"
    shutil.rmtree(raw, ignore_errors=True); raw.mkdir(parents=True)
    wall = {}
    if m["engine"] == "edge":
        import edge_tts
        step("Edge TTS parle")
        async def one(i, p, voice, turns):
            async with turns:
                if stopping: raise Stopped
                t0 = time.perf_counter()
                for attempt in range(4):  # Microsoft sometimes hangs up
                    try: await edge_tts.Communicate(p["text"], voice).save(str(raw / f"{i}.mp3")); break
                    except Exception:
                        (raw / f"{i}.mp3").unlink(missing_ok=True)
                        if attempt < 3: await asyncio.sleep(3 * 2 ** attempt)
                wall[str(i)] = time.perf_counter() - t0
        async def every():
            turns = asyncio.Semaphore(4)
            await asyncio.gather(*(one(i, p, v, turns) for i, (_, p, v) in enumerate(jobs)))
        asyncio.run(every())
        if not wall: raise RuntimeError("Microsoft ne répond pas")
    else:
        refs = {l: reference(l) for l in m["langs"]} if m.get("clone") else {}
        files, exe = model_files(m), ensure_engine()
        if voices:
            for v, path in m.get("voice_files", {}).items(): fetch(f"https://huggingface.co/{m['voice_repo']}/resolve/main/{path}", files[0].parent / "embeddings" / f"{v}.safetensors")
        def req(id, p, voice):
            r = {"id": id, "text": p["text"], "seed": 1234}
            if not m.get("no_lang"): r["language"] = m.get("lang", {}).get(p["lang"], p["lang"])
            if refs: r |= {"voice_ref": refs[p["lang"]][0], "reference_text": refs[p["lang"]][1]}
            if voice:
                r["voice_id"], *how = voice.split("+")
                style = [TONES.get(x, x) for x in how if x != "fast" and not x.startswith("x")]
                if how: r["options"] = ({"style": style[0]} if style else {}) | ({"pace": "fast"} if "fast" in how else {})
            return r
        step(f"{m['name']} parle")
        env, out = None, ""
        if m.get("espeak"):  # the phonemizer some small voices need, from its Python package
            import espeakng_loader as e
            lib = pathlib.Path(e.get_library_path())
            env = os.environ | {"PATH": f"{lib.parent}{os.pathsep}{os.environ['PATH']}", "ESPEAK_DATA_PATH": str(e.get_data_path())}
        # Phonon keeps the first voice it was given until it is closed: one run per voice.
        for alone in dict.fromkeys(v for _, _, v in jobs) if m.get("voice_files") else [None]:
            mine = [(i, p, v) for i, (_, p, v) in enumerate(jobs) if not alone or v == alone]
            seq, reqs = raw / "seq.json", [req("warmup", *mine[0][1:])] + [req(str(i), p, v) for i, p, v in mine]
            while True:
                seq.write_text(json.dumps({"requests": reqs}, ensure_ascii=False), "utf-8")
                code, said = run([exe, "--task", "clon" if refs else "tts", "--family", m["family"], "--model", files[0].parent if m.get("dir") else files[0],
                                  "--backend", "vulkan", "--request-sequence", seq, "--out-dir", raw, "--metrics"], env=env)
                if not refused(said, reqs): break
            out += said
        (raw / "log.txt").write_text(out, "utf-8")
        wall = {g[1]: float(g[2]) / 1000 for g in re.finditer(r"metrics\[(.+?)\]\.wall_ms=([\d.]+)", out)}
        if not any((raw / f"{i}.wav").exists() for i in range(len(jobs))): raise RuntimeError(last_error(out))
    if voices:  # two voices that give the very same sound: the choice was ignored
        same = {}
        for i, (key, p, v) in enumerate(jobs):
            if "+x" in v: continue  # the same sound, sped up below
            for f in raw.glob(f"{i}.*"): same.setdefault((p["id"], f.read_bytes()), []).append(key)
        if twins := next((k for k in same.values() if len(k) > 1), None): raise RuntimeError(f"voix identiques, le choix est ignoré : {', '.join(twins)}"[:300])
    res = {}
    for i, (key, p, _) in enumerate(jobs):
        src, out_dir, got = next(iter(raw.glob(f"{i}.*")), None), TTS / key, res.setdefault(key, {})
        if not src: got[p["id"]] = {"error": "pas de son"}; continue
        out_dir.mkdir(parents=True, exist_ok=True)
        quicker = re.search(r"\+x([\d.]+)", key)
        if quicker:
            ffmpeg("-i", src, "-af", f"atempo={quicker[1]}", raw / f"{i}-quick.wav"); src = raw / f"{i}-quick.wav"
        # The same loudness for all, or the loudest wins the blind test.
        ffmpeg("-i", src, "-af", "loudnorm=I=-18:TP=-2", "-ac", 1, "-ar", 24000, out_dir / f"{p['id']}.wav")
        ffmpeg("-i", src, "-ac", 1, "-ar", 16000, out_dir / f"{p['id']}-16k.wav")
        got[p["id"]] = {"wall_s": wall.get(str(i)), "audio_s": seconds(out_dir / f"{p['id']}-16k.wav")}
    with lock:
        for key, got in res.items():
            results["tts"].setdefault(key, {}).update(got)
            for pid in got: results["ratings"].pop(f"{key}/{pid}", None)  # of the previous clip


def run_judge():
    todo = [{"id": f"{mid}/{pid}", "wav": str(TTS / mid / f"{pid}-16k.wav"), "lang": P[pid]["lang"]}
            for mid, r in results["tts"].items() for pid, c in r.items() if "error" not in c and "errors" not in c]
    if not todo: return
    for k, r in transcribe(BY_ID[JUDGE], todo).items():
        mid, pid = k.split("/")
        if "text" in r: results["tts"][mid][pid] |= score(pid, r["text"])


# --- the queue -------------------------------------------------------------
def execute(id):
    global stopping
    now.update(id=id, step="", pct=None)
    t0 = time.time()
    try:
        if id == "judge": run_judge()
        elif id.endswith("@voices"): run_tts(BY_ID[id[:-7]], voices=True)
        else: {"live": run_live, "stt": run_stt, "tts": run_tts}[BY_ID[id]["kind"]](BY_ID[id])
        results["status"][id] = {"ok": True, "s": round(time.time() - t0)}
    except Stopped:
        results["status"][id] = {"ok": False, "error": "arrêté"}
    except Exception as e:
        results["status"][id] = {"ok": False, "error": str(e)[:400] or type(e).__name__}
    now.update(id=None, step="", pct=None)
    save()
    return results["status"][id]


def known(id):
    """A model, or "model@voices" for all the voices it comes with."""
    mid, _, what = id.partition("@")
    return mid in BY_ID and BY_ID[mid]["engine"] not in ("web", "manual") and (not what or what == "voices" and "voices" in BY_ID[mid])


def worker():
    global stopping
    while True:
        with lock:
            id = queue.pop(0) if queue else None
            if id is None: stopping = False
        if id is None: time.sleep(0.3)
        else: execute(id)


def download_ahead():
    """While a model works, the next ones are downloaded."""
    while True:
        with lock:
            for k in [k for k in progress if k not in queue and k != now["id"]]: del progress[k]
            id = next((i for i in queue if i != "judge" and BY_ID[i.partition("@")[0]]["files"] and i not in progress), None)
            if id: progress[id] = 0
        if not id: time.sleep(0.5); continue
        ahead.id = id
        try: model_files(BY_ID[id.partition("@")[0]])
        except Exception: pass  # its own turn will tell what is wrong
        progress[id] = 100


def clean(everything=False):
    for d in [MODELS, ENGINE, TMP] + ([REC, TTS, REF] if everything else []):
        shutil.rmtree(d, ignore_errors=True)
    if everything:
        RESULTS.unlink(missing_ok=True)
        for k in results: results[k] = {} if k != "vocabulary" else results[k]


def disk():
    return sum(f.stat().st_size for d in (MODELS, ENGINE) if d.exists() for f in d.rglob("*") if f.is_file())


class Page(BaseHTTPRequestHandler):
    def log_message(self, *a): ...

    def send(self, code, body, kind="application/json"):
        if not isinstance(body, bytes): body = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", kind); self.send_header("Content-Length", str(len(body))); self.send_header("Cache-Control", "no-store")
        self.end_headers(); self.wfile.write(body)

    def ours(self):  # no other site may drive this server
        return self.headers.get("Host") in (f"127.0.0.1:{PORT}", f"localhost:{PORT}") and self.headers.get("Origin", "http://" + self.headers["Host"]) == "http://" + self.headers["Host"]

    def do_GET(self):
        if not self.ours(): return self.send(403, {})
        path = urllib.parse.urlparse(self.path).path
        if path == "/": return self.send(200, (HERE / "index.html").read_bytes(), "text/html; charset=utf-8")
        if path == "/api/state":
            with lock:
                here = {m["id"] for m in CATALOG if m["files"] and (d := MODELS / m.get("files_of", m["id"])).exists() and not list(d.rglob("*.part"))}
                return self.send(200, {"catalog": CATALOG, "phrases": PHRASES, "results": results, "queue": queue, "now": now, "progress": {k: v for k, v in list(progress.items()) if v < 100}, "disk": disk(),
                                       "here": sorted(here), "recorded": {i["id"]: seconds(i["wav"]) for i in recordings()}})
        if g := re.fullmatch(r"/audio/(rec|clean|tts/([^/\\:]+))/([\w-]+)", urllib.parse.unquote(path)):
            f = TTS / g[2] / f"{g[3]}.wav" if g[2] else REC / f"{g[3]}.wav"
            if g[3] in P and (not g[2] or g[2] in results["tts"]) and f.exists():
                if g[1] == "clean": f = cleaned(g[3])
                return self.send(200, f.read_bytes(), "audio/wav")
        self.send(404, {"error": "introuvable"})

    def do_POST(self):
        global stopping
        if not self.ours(): return self.send(403, {})
        url = urllib.parse.urlparse(self.path)
        body = self.rfile.read(int(self.headers.get("Content-Length", 0)))
        try:
            if url.path == "/api/record":
                pid = urllib.parse.parse_qs(url.query)["id"][0]
                if pid not in P: return self.send(400, {"error": "phrase inconnue"})
                REC.mkdir(parents=True, exist_ok=True); TMP.mkdir(parents=True, exist_ok=True)
                raw = TMP / f"{pid}.webm"; raw.write_bytes(body)
                ffmpeg("-i", raw, "-ac", 1, "-ar", 16000, "-c:a", "pcm_s16le", "-bitexact", REC / f"{pid}.wav"); raw.unlink()
                results["times"].pop(pid, None)
                for mid, r in [*results["stt"].items(), *results["live"].items()]:
                    if mid != "claude": r.pop(pid, None)  # what was heard was another take
                save()
                return self.send(200, {"ok": True})
            d = json.loads(body or b"{}")
            if url.path == "/api/run":
                with lock:
                    for id in d["ids"]:
                        if known(id) and id not in queue and id != now["id"]: queue.append(id)
                    if any(i != "judge" and BY_ID[i.partition("@")[0]]["kind"] == "tts" for i in queue):
                        if "judge" in queue: queue.remove("judge")
                        queue.append("judge")
            elif url.path == "/api/stop":
                with lock:
                    queue.clear(); stopping = now["id"] is not None
                    if proc: proc.kill()
            elif url.path == "/api/web":
                mid = d["model"] if d.get("model") in ("web", "web-ms", "claude") else "web"
                pid, text, kind = d["id"], d["text"].strip(), BY_ID[mid]["kind"]
                with lock:
                    if text and d.get("events"): got = live_score(pid, {"text": text, "events": d["events"], "end_s": d["end_s"]}, None, results["times"])
                    elif text: got = {**score(pid, text), "wall_s": None, "audio_s": None}
                    if text: results[kind].setdefault(mid, {})[pid] = got
                    else: results[kind].get(mid, {}).pop(pid, None)
                    results["status"][mid] = {"ok": True}
                save()
            elif url.path == "/api/vocabulary":
                results["vocabulary"] = list(dict.fromkeys(t.strip()[:60] for t in d["terms"] if t.strip()))[:200]; save()
            elif url.path == "/api/rate":
                mid, pid = d["clip"].split("/")
                if mid in results["tts"] and pid in P and 1 <= int(d["stars"]) <= 5: results["ratings"][d["clip"]] = int(d["stars"]); save()
            elif url.path == "/api/clean":
                if now["id"] or queue: return self.send(409, {"error": "un test est en cours"})
                clean(bool(d.get("everything")))
            else: return self.send(404, {})
            self.send(200, {"ok": True})
        except (KeyError, ValueError, OSError, subprocess.CalledProcessError) as e:
            self.send(400, {"error": str(e)[:300]})


if __name__ == "__main__":
    DATA.mkdir(parents=True, exist_ok=True)
    if "--clean" in sys.argv:
        clean(); print("Modèles et moteur supprimés :", DATA)
    elif flag := next((f for f in ("--run", "--get") if f in sys.argv), None):
        ids = [x for a in sys.argv[sys.argv.index(flag) + 1:] for x in ([m["id"] for m in CATALOG if m["kind"] == a and m["engine"] not in ("web", "manual")] if a in ("live", "stt", "tts") else [a])]
        if flag == "--get":
            with ThreadPoolExecutor(4) as pool:
                for id, _ in zip(ids, pool.map(lambda id: model_files(BY_ID[id]), ids)): print(id, "✓", flush=True)
        else:
            for id in ids:
                print(id, flush=True); print("  →", execute(id), flush=True)
    else:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Page)
        for job in (worker, *[download_ahead] * 3): threading.Thread(target=job, daemon=True).start()
        print(f"http://127.0.0.1:{PORT}  (Ctrl+C pour arrêter)", flush=True)
        try: server.serve_forever()
        except KeyboardInterrupt: pass

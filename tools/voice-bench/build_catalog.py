"""Writes catalog.json. Sizes and weight classes come from Hugging Face; facts.json has what the authors say of each model."""
import json, pathlib, urllib.request
A = "audio-cpp/audio.cpp-gguf"
H = "handy-computer/"
STT = [  # id, name, engine, repo, [files], langs, extra
 ("tinyasr", "TinyASR fr-de 63M", "audiocpp", "amx-community/TinyASR-GGUF", ["tinyasr-fr-de-q4_0.gguf"], "fr", {"family": "tinyasr"}),
 ("canary-180m", "Canary 180M Flash", "tcpp", H+"canary-180m-flash-gguf", ["canary-180m-flash-Q8_0.gguf"], "fr en", {}),
 ("whisper-tiny", "Whisper Tiny", "tcpp", H+"whisper-tiny-gguf", ["whisper-tiny-Q8_0.gguf"], "fr en", {}),
 ("whisper-base", "Whisper Base", "tcpp", "ggerganov/whisper.cpp", ["ggml-base.bin"], "fr en", {"cortx": "whisper-base"}),
 ("whisper-medium", "Whisper Medium", "tcpp", "ggerganov/whisper.cpp", ["ggml-medium.bin"], "fr en", {"cortx": "whisper-medium"}),
 ("whisper-large-q5", "Whisper Large v3 Q5", "tcpp", H+"whisper-large-v3-gguf", ["whisper-large-v3-Q5_K_M.gguf"], "fr en", {}),
 ("cohere1", "Cohere Transcribe (mars 2026)", "tcpp", H+"cohere-transcribe-03-2026-gguf", ["cohere-transcribe-03-2026-Q8_0.gguf"], "fr en", {}),
 ("whisper-small", "Whisper Small", "tcpp", H+"whisper-small-gguf", ["whisper-small-Q8_0.gguf"], "fr en", {}),
 ("cohere2-nano", "Cohere Transcribe 2.0 Nano", "tcpp", H+"cohere-transcribe-2.0-nano-gguf", ["cohere-transcribe-2.0-nano-Q8_0.gguf"], "fr en", {}),
 ("whisper-turbo-q5", "Whisper Large v3 Turbo q5", "tcpp", "ggerganov/whisper.cpp", ["ggml-large-v3-turbo-q5_0.bin"], "fr en", {"cortx": "whisper-large-v3-turbo-q5"}),
 ("nemotron-unified", "Nemotron Unified 0.6B", "tcpp", H+"nemotron-labs-unified-asr-0.6b-gguf", ["nemotron-labs-unified-asr-0.6b-Q8_0.gguf"], "fr en", {"cortx": "nemotron-unified"}),
 ("nemotron-streaming", "Nemotron 3.5 Streaming 0.6B", "tcpp", H+"nemotron-3.5-asr-streaming-0.6b-gguf", ["nemotron-3.5-asr-streaming-0.6b-Q8_0.gguf"], "fr en", {"cortx": "nemotron-3.5-streaming-int8 (ici en GGUF Q8)"}),
 ("parakeet-v3", "Parakeet TDT 0.6B v3", "tcpp", H+"parakeet-tdt-0.6b-v3-gguf", ["parakeet-tdt-0.6b-v3-Q8_0.gguf"], "fr en", {}),
 ("parakeet-ultra", "Parakeet Ultra 0.6B", "tcpp", H+"parakeet-ultra-gguf", ["parakeet-ultra-Q8_0.gguf"], "fr en", {}),
 ("parakeet-en", "Parakeet Unified EN 0.6B", "tcpp", H+"parakeet-unified-en-0.6b-gguf", ["parakeet-unified-en-0.6b-Q8_0.gguf"], "en", {}),
 ("gigaam-v2", "GigaAM Multilingual v2", "tcpp", H+"gigaam-multilingual-v2-e2e-rnnt-gguf", ["gigaam-multilingual-v2-e2e-rnnt-Q8_0.gguf"], "fr en", {}),
 ("qwen3-asr-0.6b", "Qwen3-ASR 0.6B", "tcpp", H+"Qwen3-ASR-0.6B-gguf", ["Qwen3-ASR-0.6B-Q8_0.gguf"], "fr en", {}),
 ("canary-1b-v2", "Canary 1B v2", "tcpp", H+"canary-1b-v2-gguf", ["canary-1b-v2-Q8_0.gguf"], "fr en", {}),
 ("whisper-turbo", "Whisper Large v3 Turbo Q8", "tcpp", H+"whisper-large-v3-turbo-gguf", ["whisper-large-v3-turbo-Q8_0.gguf"], "fr en", {}),
 ("whisper-large", "Whisper Large v3", "tcpp", H+"whisper-large-v3-gguf", ["whisper-large-v3-Q8_0.gguf"], "fr en", {}),
 ("qwen3-asr-1.7b", "Qwen3-ASR 1.7B", "tcpp", H+"Qwen3-ASR-1.7B-gguf", ["Qwen3-ASR-1.7B-Q8_0.gguf"], "fr en", {}),
 ("cohere2", "Cohere Transcribe 2.0", "tcpp", H+"cohere-transcribe-2.0-gguf", ["cohere-transcribe-2.0-Q8_0.gguf"], "fr en", {}),
 ("granite-4.1", "Granite Speech 4.1 2B", "tcpp", H+"granite-speech-4.1-2b-gguf", ["granite-speech-4.1-2b-Q8_0.gguf"], "fr en", {}),
 ("voxtral-4b-rt", "Voxtral Mini 4B Realtime", "tcpp", H+"Voxtral-Mini-4B-Realtime-2602-gguf", ["Voxtral-Mini-4B-Realtime-2602-Q5_K_M.gguf"], "fr en", {}),
 ("voxtral-3b", "Voxtral Mini 3B", "tcpp", H+"Voxtral-Mini-3B-2507-gguf", ["Voxtral-Mini-3B-2507-Q8_0.gguf"], "fr en", {}),
 ("voxtral-24b", "Voxtral Small 24B (Q4)", "tcpp", H+"Voxtral-Small-24B-2507-gguf", ["Voxtral-Small-24B-2507-Q4_K_M.gguf"], "fr en", {}),
 ("nemotron-30b", "Nemotron 3.5 Transcribe 30B-A4B", "audiocpp", "Jmica/NVIDIA-Nemotron-3.5-Transcribe-30B-A4B-GGUF", ["nemotron-transcribe-30b-a4b-experts-IQ4_NL.gguf", "mmproj-NVIDIA-Nemotron-3.5-Transcribe-30B-A4B-Encoder-F16.gguf"], "fr en", {"family": "nemotron_transcribe", "session": ["moe_disk_experts=true"], "vocab": "Transcribe with punctuation and capitalization. Context terms: {}."}),
 ("granite-5.0", "Granite Speech 5.0 2B", "audiocpp", A, ["Granite-Speech-5.0-2B-GGUF/granite-speech-5.0-2b-q8_0.gguf"], "fr en", {"family": "granite_speech5", "vocab": "{}"}),
 ("vibevoice-asr", "VibeVoice ASR (Microsoft)", "audiocpp", A, ["VibeVoice-ASR-GGUF/vibevoice-asr-q8_0.gguf"], "fr en", {"family": "vibevoice_asr", "vocab": "{}"}),
 ("granite-470m", "Granite Speech 5.0 470M", "audiocpp", A, ["Granite-Speech-5.0-470M-TurboCTC-GGUF/granite-speech-5.0-470m-turboctc-q8_0.gguf"], "fr en", {"family": "granite5asr"}),
 ("orukeet", "Orukeet 0.6B", "tcpp", H+"orukeet-gguf", ["orukeet-Q8_0.gguf"], "fr en", {}),
 ("fluid-pro", "Fluid Speech Pro 0.6B", "audiocpp", "Etherll/Fluid-Speech-Pro-GGUF", ["fluid-speech-pro-q8_0.gguf"], "fr en", {"family": "fluid_speech"}),
 ("crisper2", "CrisperWhisper 2.0 Large", "audiocpp", A, ["CrisperWhisper2.0-GGUF/crisperwhisper-2-large-q8_0.gguf"], "fr en", {"family": "crisperwhisper"}),
 ("lfm3-audio", "LFM3-Audio 2B", "audiocpp", "LiquidAI/LFM3-Audio-2B-GGUF", ["LFM3-Audio-2B-Q8_0.gguf", "mmproj-LFM3-Audio-2B-Q8_0.gguf"], "fr en", {"family": "lfm3_audio", "dir": True}),
 ("granite-4.1-nar", "Granite Speech 4.1 2B NAR", "tcpp", H+"granite-speech-4.1-2b-nar-gguf", ["granite-speech-4.1-2b-nar-Q8_0.gguf"], "fr en", {}),
 ("r2t2", "Confucius4-R2T2 1.7B", "audiocpp", "davidxifeng/Confucius4-R2T2-gguf", ["r2t2-q8_0.gguf"], "fr en", {"family": "confucius4_r2t2", "lang": {"fr": "French", "en": "English"}, "vocab": "{}"}),
]
# Live: the words are written while you speak. "files_of": the same model, tested after the fact in the list above.
LIVE = [
 ("live-kroko", "Kroko FR (64-L)", "audiocpp", "Banafo/Kroko-ASR", ["Kroko-FR-Community-64-L-Streaming-001.data"], "fr", {"family": "kroko_asr", "kroko": True, "backend": "cpu"}),
 ("live-nemotron-unified", "Nemotron Unified 0.6B, réglé rapide", "nemotron-unified", {"live_options": {"buffered": {"left_ms": 5600, "chunk_ms": 160, "right_ms": 400}}, "cortx": None}),
 ("live-nemotron-unified-cortx", "Nemotron Unified 0.6B, réglage de CortX", "nemotron-unified", {}),
 ("live-nemotron-streaming", "Nemotron 3.5 Streaming 0.6B", "nemotron-streaming", {}),
 ("live-fluid-pro", "Fluid Speech Pro 0.6B", "fluid-pro", {}),
 ("live-r2t2-0.6b", "Confucius4-R2T2 0.6B", "audiocpp", "Nairod785/Confucius4-R2T2-0.6B-GGUF", ["r2t2-0.6b-q6_k.gguf"], "fr en", {"family": "confucius4_r2t2", "lang": {"fr": "French", "en": "English"}, "live_prompt": True, "tail_ms": 300}),
 ("live-r2t2", "Confucius4-R2T2 1.7B", "r2t2", {"live_prompt": True, "tail_ms": 300}),
 ("live-voxtral-4b-rt", "Voxtral Mini 4B Realtime", "voxtral-4b-rt", {"cortx": "voxtral-mini-4b-realtime"}),
 ("live-vibevoice-1.5b", "VibeVoice ASR Streaming 1.5B", "audiocpp", "christopherthompson81/VibeVoice-ASR-Streaming-1.5B-GGUF", ["vibevoice-asr-streaming-1.5b-q8_0.gguf"], "fr en", {"family": "vibevoice_asr_streaming", "live_prompt": True}),
]
C = {"clone": True}
TTS = [
 ("sanotts", "sanoTTS fr", "ampixa/sanoTTS", ["gguf/fr/fr-f32.gguf", "gguf/fr/config.json"], "fr", {"espeak": True}),
 ("phonon", "Gradium Phonon 40M fr", A, ["Gradium-Phonon-GGUF/40m-fr/phonon-40m-fr-q8_0.gguf", "Gradium-Phonon-GGUF/40m-fr/default-voice.safetensors"], "fr", {"family": "gradium_phonon", "dir": True, "no_lang": True}),
 ("phonon-en", "Gradium Phonon 40M en", A, ["Gradium-Phonon-GGUF/40m-en/phonon-40m-en-q8_0.gguf", "Gradium-Phonon-GGUF/40m-en/default-voice.safetensors"], "en", {"family": "gradium_phonon", "dir": True, "no_lang": True}),
 ("pocket", "Pocket TTS fr (Kyutai)", A, ["PocketTTS-GGUF/french/pocket-tts-french-q8_0.gguf", "PocketTTS-GGUF/french/embeddings/cosette.safetensors"], "fr", {"family": "pocket_tts", "voice": {"fr": "cosette"}, "cortx": "pocket-fr"}),
 ("neutts-mini", "NeuTTS Mini 1", A, ["NeuTTS-Mini-1-GGUF/neutts-mini-1-q8_0.gguf"], "fr en", {"family": "neutts_mini", "voice": {"fr": "chloe", "en": "amelia"}}),
 ("moss-nano", "MOSS-TTS Nano 100M", A, ["MOSS-TTS-Nano-100M-GGUF/moss-tts-nano-100m-q8_0.gguf"], "fr en", {"family": "moss_tts_nano", **C}),
 ("supertonic3", "Supertonic 3", A, ["Supertonic-3-GGUF/supertonic-3-orig.gguf"], "fr en", {"family": "supertonic", "voice": {"fr": "F1", "en": "F1"}}),
 ("kokoro", "Kokoro 82M", A, ["Kokoro-82M-GGUF/kokoro-82m-multilingual-q8_0.gguf"], "fr en", {"family": "kokoro_tts", "espeak": True, "voice": {"fr": "ff_siwis", "en": "af_heart"}, "lang": {"en": "en-us"}}),
 ("libra", "Libra-TTS", A, ["Libra-TTS-GGUF/libra-tts-q8_0.gguf"], "fr en", {"family": "libra_tts", "voice": {"fr": "sofia", "en": "nina"}}),
 ("m5", "M5-TTS 50M", A, ["M5-TTS-GGUF/m5-tts-50m-voiceclone-q8_0.gguf"], "fr en", {"family": "m5_tts", **C}),
 ("omnivoice", "OmniVoice", A, ["OmniVoice-GGUF/omnivoice-q8_0.gguf"], "fr en", {"family": "omnivoice", **C}),
 ("magpie", "MagpieTTS 357M (NVIDIA)", A, ["MagpieTTS-Multilingual-357M-GGUF/magpie-tts-multilingual-357m-q8_0.gguf"], "fr en", {"family": "magpie_tts", "voice": {"fr": "Sofia", "en": "Sofia"}}),
 ("ming3", "Ming 3.0 TTS 0.5B", "audio-cpp/Ming-3.0-TTS-0.5B-GGUF", ["ming-3.0-tts-0.5b-q8_0.gguf"], "fr en", {"family": "ming3_tts", **C}),
 ("audio8", "Audio8 TTS Realistic 0.6B", "audio-cpp/Audio8-TTS-Realistic-0.6b-GGUF", ["audio8-tts-realistic-0.6b-q8_0.gguf"], "fr en", {"family": "audio8_tts", **C}),
 ("zonos3-mini", "ZONOS3 Mini", "Zyphra/ZONOS3-Mini", ["gguf/backbone-ptq.gguf", "gguf/zac-keep2.gguf", "gguf/spk-encoder.gguf"], "fr en", {"family": "zonos3", **C}),
 ("chatterbox", "Chatterbox Multilingual", A, ["Chatterbox-GGUF/chatterbox-q8_0.gguf"], "fr en", {"family": "chatterbox", **C}),
 ("cosyvoice3", "CosyVoice 3", A, ["CosyVoice3-GGUF/cosyvoice3-q8_0.gguf"], "fr en", {"family": "cosyvoice3", **C}),
 ("qwen3-tts", "Qwen3-TTS 1.7B", A, ["Qwen3-TTS-12Hz-1.7B-Base-GGUF/qwen3-tts-12hz-1.7b-base-q8_0_v2.gguf"], "fr en", {"family": "qwen3_tts", **C}),
 ("voxcpm2", "VoxCPM2 2B", A, ["VoxCPM2-GGUF/voxcpm2-q8_0.gguf"], "fr en", {"family": "voxcpm2", **C}),
 ("fireredtts3", "FireRedTTS3", A, ["FireRedTTS3-Base-GGUF/fireredtts3-base-q8_0.gguf"], "fr en", {"family": "fireredtts3", "lang": {"fr": "French", "en": "English"}, **C}),
 ("voxtral-tts", "Voxtral 4B TTS (Mistral)", A, ["Voxtral-4B-TTS-2603-GGUF/voxtral-4b-tts-2603-q8_0.gguf"], "fr en", {"family": "voxtral_tts", "voice": {"fr": "fr_female", "en": "casual_female"}}),
 ("higgs3", "Higgs Audio v3 4B", A, ["Higgs-Audio-v3-TTS-4B-GGUF/higgs-audio-v3-tts-4b-q8_0.gguf"], "fr en", {"family": "higgs_audio_tts", **C}),
]
trees = {}
def size(repo, f):
    if repo not in trees:
        out, url = {}, f"https://huggingface.co/api/models/{repo}/tree/main?recursive=1"
        while url:
            with urllib.request.urlopen(url) as r:
                out |= {x["path"]: x.get("size", 0) for x in json.load(r)}
                link = r.headers.get("Link", "")
            url = link[1:link.index(">")] if 'rel="next"' in link else None
        trees[repo] = out
    return trees[repo][f]
def entry(kind, id, name, engine, repo, files, langs, extra):
    fs = [{"path": f, "size": size(repo, f)} for f in files]
    mb = sum(f["size"] for f in fs) / 1e6
    return {"id": id, "kind": kind, "name": name, "engine": engine, "repo": repo, "files": fs, "mb": round(mb),
            "class": "léger" if mb < 600 else "moyen" if mb < 2000 else "lourd", "langs": langs.split(), "family": id, **extra}
cat = [entry("stt", *m) for m in STT] + [entry("live", *m) for m in LIVE if len(m) > 4] + [entry("tts", m[0], m[1], "audiocpp", *m[2:]) for m in TTS]
cat.append({"id": "edge", "kind": "tts", "name": "Edge TTS (en ligne, gratuit)", "engine": "edge", "mb": 0, "class": "en ligne", "langs": ["fr", "en"], "files": [], "voice": {"fr": "fr-FR-VivienneMultilingualNeural", "en": "en-US-AvaMultilingualNeural"}})
for id, name, extra in (("web", "Web Google (Chrome)", {}), ("web-ms", "Web Microsoft (Edge)", {"cortx": "web"})):  # CortX's own web dictation runs on Edge's engine
    cat.append({"id": id, "kind": "live", "name": name, "engine": "web", "mb": 0, "class": "en ligne", "langs": ["fr", "en"], "files": [], **extra})
cat.append({"id": "claude", "kind": "stt", "name": "Claude (dicté à la main)", "engine": "manual", "mb": 0, "class": "en ligne", "langs": ["fr", "en"], "files": []})
facts = json.loads(pathlib.Path(__file__).with_name("facts.json").read_text("utf-8"))
for m in cat: m |= facts[m["id"]] | ({"nvoices": "celle que tu lui donnes"} if m.get("clone") else {})
by_id = {m["id"]: m for m in cat}
cat += [{**by_id[of], "id": id, "kind": "live", "name": name, "files_of": of, **extra} for id, name, of, extra in (m for m in LIVE if len(m) == 4)]
cat.sort(key=lambda m: (m["class"] == "en ligne", m["mb"]))
pathlib.Path(__file__).with_name("catalog.json").write_text(json.dumps(cat, ensure_ascii=False, indent=1), "utf-8")
for c in ("léger", "moyen", "lourd"):
    for k in ("live", "stt", "tts"): print(c, k, [f"{m['name']} {m['mb']}" for m in cat if m["class"] == c and m["kind"] == k])
print("total Go", sum(m["mb"] for m in cat if "files_of" not in m) / 1000)

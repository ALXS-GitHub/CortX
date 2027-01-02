# voice-bench

How CortX chooses its voice models: a page to compare them on your own voice, in both directions, dictation (speech to text) and reading aloud (text to speech), in French and in English. The last results are in [RESULTS.md](RESULTS.md), and the same numbers, for a script, in `scores.json`.

The bench is not part of the app. Only `scores.json` is built into it, for the "?" beside each model in the settings.

## What was chosen

January 2027, 40 dictation models and settings and 14 voices tested.

- **Voices.** Libra-TTS by default: the best rated in both languages, with tones and a free licence. Its "clear and informative" tone with a fast pace, because its usual delivery sounds like a children's story. Gradium Phonon as the light choice: as well rated in French, eight times smaller, quicker, but its licence excludes commercial use. Supertonic 3 and Pocket, which CortX had before, were rated below both. The heavy voices (over 2 GB) were left out: too big to keep loaded for reading answers.
- **Dictation.** CortX offers every model that came first in at least one column here, and the other sizes of the same families. These are marked as recommended:
  - After the fact: Whisper Large v3 in its Q5 version (the fewest mistakes in French with a list of your own words, and no more than the Q8 one), its compact Turbo version (close, at a third of the size), Cohere Transcribe 2.0 (the best without a list), Fluid Speech Pro (close, and live too), Cohere Transcribe 2.0 Nano (for a computer without a graphics card: 23 times the speed of speech on the processor alone, where Whisper Large v3 barely keeps up).
  - Live: Confucius4-R2T2 (a second behind, text that does not change, takes a list of words), Fluid Speech Pro (the fewest mistakes, but each word settles two seconds late), Kroko (French, 156 MB, on the processor).
  - Left out: Fluid Speech Mini (English only), and the models that were first in nothing. Nemotron Unified stays, without the mark: live, it drifts to English in long French sentences.

## Run it

Needs Windows, [uv](https://docs.astral.sh/uv/), `ffmpeg` and a Vulkan graphics card.

```bash
uv run voice_bench.py
```

Then open http://127.0.0.1:8765 in Chrome (the page is in French):

1. **Enregistrer**: read the 26 phrases once (short, medium, long, technical, with hesitations and numbers). Every dictation model hears these same recordings. The microphone is taken raw, and a copy without the background noise (RNNoise) shows whether cleaning helps.
2. **Modèles**: your own words (names, technical terms), then run one model or all of them. Dictation has two lists: **live** (the words are written while you speak, with how late they come) and **after the fact** (the model hears the whole recording). Each model is downloaded the first time it runs. Tick models to read their answers side by side. *Claude* has no model to run: dictate to it in the page, to compare.
3. **Dictée**: every model on the same phrase, or each model with its share of wrong words by kind of phrase, technical terms written right, and speed. Models that accept a list of words listen twice, without and with yours.
4. **Écoute à l'aveugle**: rate the voices without knowing which one is speaking.
5. **Voix**: your ratings, sizes and abilities, how well a dictation model understands each voice, and all the voices each model comes with, to listen to and rate. Testing a model again only adds the missing phrases, so your ratings stay.

Without the page:

```bash
uv run voice_bench.py --run cohere2 libra        # some models, by id (see catalog.json)
uv run voice_bench.py --run live stt tts judge   # everything (about 125 GB of downloads)
uv run voice_bench.py --get stt                  # only downloads
uv run voice_bench.py --clean                    # deletes the models and the engine, keeps the rest
```

## When a new model comes out

1. Add a line to the right list of `build_catalog.py` (`STT`, `LIVE` or `TTS`): its Hugging Face repository, its file, its languages. A model [transcribe.cpp](https://github.com/handy-computer/transcribe.cpp) runs is `tcpp`, one [audio.cpp](https://github.com/0xShug0/audio.cpp) runs is `audiocpp`. If it is newer than the engines, raise `transcribe-cpp` at the top of `voice_bench.py` or `ENGINE_URL` in it.
2. Add what its author says of it (licence, abilities, published scores) to `facts.json`, then `python build_catalog.py`.
3. Run only that model: the recordings and the results of the others are still there.
4. `uv run --no-project report.py` rewrites `scores.json` and `RESULTS.md`. A model that was not tested on this computer keeps the line it had.
5. In CortX, run `cargo test --lib as_the_bench -- --ignored` (see it in `voice_local.rs`), then `uv run --no-project --with num2words as_cortx.py`: the model must do as well there as here.
6. `--clean` when you are done, and put the winner in CortX: `frontend/crates/cortx-core/resources/voice-models.yaml` for dictation, `frontend/src-tauri/src/speech/mod.rs` for voices.

## Good to know

- Recordings, clips, transcripts and ratings stay in `%LOCALAPPDATA%\voice-bench` (or `VOICE_BENCH_DIR`). This repository is public: **never commit a recording**. `report.py` only takes the scores.
- Everything runs on the computer, except **Web** (sends your recordings to Google from Chrome, to Microsoft from Edge) and **Edge TTS** (sends the phrases to Microsoft).
- Scores depend on the voice and the microphone: compare models within one person's results, not with someone else's. Speeds were measured on a computer that was also doing other things.
- Live models of transcribe.cpp get the recording a tenth of a second at a time, on a computed clock; those of audio.cpp get it at the speed of speech. How late a word is: from its end (according to Parakeet Ultra) to the moment it is on screen for good.
- Models that imitate a voice all imitate the same two: [Kyutai's samples](https://huggingface.co/kyutai/tts-voices) from CML-TTS and VCTK, under CC BY 4.0.
- The phrases are in `phrases.json`, the default list of words in `vocabulary.json`.
- Published scores come from the model cards and the transcribe.cpp catalog. For voices, each author uses another test: compare them loosely.
- The bench gives Whisper the bare list of words, which makes it drop its full stops (Turbo: 3 phrases out of 17 ended by one). CortX adds a short, punctuated sentence before it: 17 out of 17, and no more mistakes. Scores ignore punctuation, so read the texts too.

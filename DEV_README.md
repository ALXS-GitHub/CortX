# Dev README

How the repository is laid out, how to check a change, and how a version is released.

## Layout

```
frontend/
  src/                  React 19 + TypeScript: the main window, the Terminal window, the agent view
    content/            guide.md and changelog.md, shipped in the app (Info page)
  src-tauri/            the Tauri 2 app (commands, windows, PTYs, tray, updater)
  crates/
    cortx-core/         models, storage, settings, terminal themes, agent transcripts — shared by everything
    cortx-tui/          the `cortx` command and its TUI (shipped as a sidecar)
    cortx-mcp/          CortX's MCP server (`cortx mcp`, sidecar)
    cortx-shim/         the launcher behind "callable from anywhere" aliases (Windows)
    cortx-cursor/       the cursor companion: the rabbit and the pointer effects (Windows, sidecar)
  scripts/
    screenshots/        the demo mode and the README's pictures (see below)
images/                 the README's pictures
```

The design system, [Zinc](https://github.com/ALXS-GitHub/Zinc), is read from a clone next to this repository (`../Zinc`, see `frontend/vite.config.ts`). Clone it and run `bun install` in it once. CortX is not on Zinc 1.0 yet: check out `e5dee6e` there, the commit the workflows are pinned to.

## Running

From `frontend/`:

```bash
bun install
bun run tauri:dev
```

## Checks

CI (`.github/workflows/ci.yml`) runs on every push to every branch. It stays at **0 errors**, and these are the same commands, from `frontend/`:

| What | Command |
| --- | --- |
| Lint | `bun run lint` |
| Types | `npx tsc --noEmit -p tsconfig.app.json` |
| Frontend tests | `bun run test` (Node's test runner over `src/**/*.test.ts`) |
| Rust tests | `cargo test --lib` in `crates/cortx-core` |
| The app compiles | `cargo check` in `src-tauri` |

A few test files run on their own harness rather than `node:test`; they run directly: `node src/components/terminal/agent-view/surfaces.test.ts`.

## Local dictation (native code)

The **Local realtime** and **Local offline** voice modes (`src-tauri/src/voice_local.rs`, catalog in `crates/cortx-core/src/voice.rs` and `resources/voice-models.yaml`) builds native code:

- **transcribe.cpp** (crate `transcribe-cpp`, on ggml) for the GGML models — Whisper's `.bin`, and the `.gguf` of Cohere Transcribe, Voxtral, Parakeet Ultra… — compiled with CMake: on Apple Silicon with Metal; on Windows with Vulkan behind the `voice-vulkan` feature, which needs the [Vulkan SDK](https://vulkan.lunarg.com/) (`VULKAN_SDK` set); elsewhere on the CPU. Its CMake options come from `TRANSCRIBE_CMAKE_ARGS` (the release sets `-DGGML_NATIVE=OFF`). `vulkan-1.dll` is delay-loaded, so CortX still starts on a machine without it.
- **ONNX models** (Parakeet through `transcribe-rs`, Nemotron 3.5 Streaming through `parakeet-rs` 0.3.6, both on `ort` 2.0.0-rc.12).
- **ONNX Runtime** is *not* in the app (`ort`'s `load-dynamic`): it is downloaded at run time from NuGet, one DLL out of the package by range requests, like a model.
- **audio.cpp** (Fluid Speech, R2T2, Kroko…) is a program apart, the one of the natural voices (`src-tauri/src/speech/engine.rs`): downloaded at run time, started for the model in memory and spoken to over HTTP (`voice_audiocpp.rs`). Kroko's files are converted once, after the download (`voice_kroko.rs`).
- On Linux, the microphone needs `libasound2-dev`.

macOS releases target 10.15 at least (`bundle.macOS.minimumSystemVersion`): the native code uses `std::filesystem`. Release builds set `GGML_NATIVE=OFF`, or ggml would target the runner's own processor and crash on older ones. `.github/workflows/voice-build.yml` builds the app for Windows (Vulkan) and macOS (Apple Silicon, and Intel cross-built) whenever this code or its build changes, without publishing anything.

Which models are offered, and the figures under their "?", come from `tools/voice-bench`: `bench` in `voice-models.yaml` names a model's lines in its `scores.json`, which is built into the app. To check that the models do as well in CortX as in the bench, `cargo test --lib as_the_bench -- --ignored` in `src-tauri` runs them over your recordings (see that test), and `as_cortx.py` in `tools/voice-bench` compares the scores.

An end-to-end test (network, models on disk) runs with `CORTX_VOICE_TEST_MODELS=<folder with parakeet/, whisper/ and fr16.wav> cargo test --lib voice_local -- --ignored` in `src-tauri`.

## The orchestrator (alpha)

- `crates/cortx-core/src/orchestrator.rs`: settings, instructions, the sessions by project, where something said goes, the client of the control channel. `wake.rs`: the wake word and the end of speech, without any sound or model.
- `src-tauri/src/orchestrator.rs`: the control channel (loopback, token in `runtime/control.json`), writing to sessions, following up. `ear.rs`: microphone, models, quick write, the bubble.
- `src-tauri/src/speech/`: the natural voices (Libra, Phonon), their catalog and downloads. They run in [audio.cpp](https://github.com/0xShug0/audio.cpp)'s server, a program of its own downloaded with the first voice (`engine.rs`: started when something is read, on a loopback port, on a real graphics card or else the processor, stopped after 5 minutes). `src/lib/speech.ts` and `pcmPlayer.ts` play the sound as it comes; `naturalVoice.ts` chooses the voice of a language. `cargo test --lib speech::tests::downloads -- --ignored` downloads them where CortX looks for them, then `SPEECH_OUT=<folder> cargo test --lib speech::tests::speaks -- --ignored --nocapture` makes each voice say a sentence.
- `tools/voice-bench/`: how the voices and the dictation models were compared, the results, and the tool to try new ones.
- `src/lib/orchestratorHost.ts`: what the windows do for it, none shown.

`.github/workflows/orchestrator-build.yml` runs on a real Windows desktop what Linux cannot: the key held, the clipboard, the focused field. The wake word over recordings: `CORTX_EAR=<folder> cargo test --lib words_on_real_speech -- --ignored --nocapture` (layout in `ear.rs`).

## Releasing a version

Releases are built by `.github/workflows/release.yml`, for macOS (Apple Silicon and Intel) and Windows.

1. **Bump the version** in the three files that carry it: `frontend/package.json`, `frontend/Cargo.toml` and `frontend/src-tauri/tauri.conf.json`.
2. **Write the changelog**: in `frontend/src/content/changelog.md`, rename `## Unreleased` to `## <version> — <date>`. The app shows this file on its Info page.
3. **Push to `main`**.
4. **Run the Release workflow** (Actions → Release → Run workflow, on `main`). It reads the version from `tauri.conf.json` and creates a **draft** release `CortX v<version>`, or finds the existing one. Every build then uploads its installers into that release, along with the updater's `latest.json`, signed with the `TAURI_SIGNING_PRIVATE_KEY` secret.
5. **Publish the draft** on GitHub. Publishing pushes the tag `v<version>`, which runs the workflow again; it finds the release already published and builds nothing. Installed copies see the update at their next start.

If a build failed, run the workflow again by hand: a manual run always builds and fills in the release it finds.

Linux is left out of releases but still built by CI. Adding it back is one matrix entry in `release.yml`; the comment there says what it needs.

## README pictures

The README's pictures come from a **demo mode**: the real frontend running in a browser, with Tauri mocked (`@tauri-apps/api/mocks`) and made-up data. Nothing in them comes from a real machine.

```bash
cd frontend
node scripts/screenshots/capture.cjs          # every picture, into images/readme/
node scripts/screenshots/capture.cjs agent    # only the ones whose name contains "agent"
```

The script starts Vite on port 5199 if nothing answers there. To look at a scene yourself, run `npx vite --port 5199` and open, for example, `http://localhost:5199/scripts/screenshots/demo.html?window=terminal&mode=dark&theme=ember&scene=terminal`.

| File | What it holds |
| --- | --- |
| `demo.ts` | The mocked IPC: settings, themes, projects, and which page the main window opens on |
| `fixtures.ts` | The made-up projects, scripts, tools, apps, aliases and agent sessions |
| `scenes.ts` | The Terminal window's tabs, the running services, what each terminal prints |
| `ansi.ts` | That output: prompts, OSC 7 / OSC 133 markers, colours |
| `conversation.ts` | The Claude Code conversation shown in the agent view |
| `themes/*.yaml` | Six demo themes (Petal, Lagoon, Dune, Ember, Abyss, Aurora) |
| `wallpapers.cjs` | Draws their wallpapers in a canvas: `node scripts/screenshots/wallpapers.cjs [names]` |
| `fixtures.generated.json` | The default settings and every theme, as the Rust side gives them |

After a change to the settings' defaults or to a theme, regenerate `fixtures.generated.json`. From `frontend/crates/cortx-core`:

```bash
cargo run -q --example demo_fixtures -- ../../scripts/screenshots/themes ../../scripts/screenshots/fixtures.generated.json
```

# CortX — frontend

The CortX desktop app: a [Tauri 2](https://tauri.app/) shell in Rust (`src-tauri/`, `crates/`) around a React 19 + TypeScript interface (`src/`). See the [root README](../README.md) for what CortX does, and [DEV_README.md](../DEV_README.md) for the checks and the release process.

## Stack

- **React 19** with the React Compiler, **Vite**, **Tailwind CSS 4**
- **Zinc**, the design system, read from a clone at `../../Zinc`
- **Zustand** for state, **xterm.js** for the terminals, **Streamdown** and **Shiki** for Markdown and code in the agent view
- **Rust**: `cortx-core` (data, settings, themes, transcripts), the Tauri app, the `cortx` CLI / TUI and the MCP server as sidecars

## Running

```bash
bun install
bun run tauri:dev     # the desktop app (Vite on port 12321)
bun run tauri:build   # installers for this OS
```

`bun run dev` serves the interface alone, in a browser. Without Tauri it has no backend, so most screens stay empty. For a browser version with data, use the demo mode in `scripts/screenshots/` (see DEV_README).

## Checks

```bash
bun run lint
npx tsc --noEmit -p tsconfig.app.json
bun run test
```

## Where things are

| Path | What |
| --- | --- |
| `src/views/`, `src/components/` | The main window's screens |
| `src/windows/TerminalWindow.tsx` | The Terminal app's window |
| `src/components/terminal/` | Terminals, tabs, splits, settings, the agent view (`agent-view/`) |
| `src/lib/terminalSessions.ts`, `terminalBlockView.ts` | xterm sessions and the command blocks |
| `src/stores/` | Zustand stores |
| `src/content/` | The guide and the changelog shown in the app |
| `src-tauri/src/` | Tauri commands, windows, PTYs, tray, updater |
| `crates/cortx-core/` | Models, storage, settings, terminal themes (`resources/themes/`) |
| `scripts/screenshots/` | The demo mode and the README's pictures |

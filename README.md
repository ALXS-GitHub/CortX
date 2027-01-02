<p align="center">
  <img src="images/cortx-logo.png" alt="CortX" width="96">
</p>

<h1 align="center">CortX</h1>

<p align="center"><b>One brain for all your builds.</b><br>
Your projects, services, scripts and coding agents in one desktop app, with a real terminal built in.</p>

<p align="center">
  <a href="https://github.com/ALXS-GitHub/CortX/releases">Download</a> ·
  <a href="frontend/src/content/guide.md">Guide</a> ·
  <a href="frontend/src/content/changelog.md">Changelog</a>
</p>

![CortX: the project list](images/readme/projects.jpg)

CortX is a desktop home for local development. It keeps your **projects** (with their services, scripts and env files), your **scripts**, **tools**, **apps** and **shell aliases** in one place, and runs them in real terminals. It also includes a full **Terminal app**, with tabs, splits, command blocks and themes. Coding agents are first-class: CortX sees every Claude Code and Codex session on your machine, and runs Claude Code either in its own terminal interface or as a conversation view.

Built with [Tauri 2](https://tauri.app/), Rust and React. Available for macOS and Windows.

---

## The app

### Projects and services

A project points at a folder and groups everything you run in it: a front-end dev server, an API, a worker, a database. You can start one service or all of them. Each service runs in a real terminal, with its ports detected and its status in the sidebar. From the project page you can also open the project in VS Code, open its folder, or launch a **dev session**: a saved set of terminals with their tabs, splits and commands.

![A project with its services running](images/readme/project.jpg)

- **Services**: a command, a working directory, env files and variables, a colour. Stopping a service sends `Ctrl+C` first so dev servers shut down cleanly.
- **Environment**: the project's `.env` files, found on their own, with the keys missing from `.env.example`.
- **Project scripts**: one-off commands such as migrations, seeds or end-to-end runs.
- **The terminal dock**: the terminals of everything you start, at the bottom of the window.

### Scripts

Scripts are the commands you run everywhere: resize a folder of photos, print the weather, clean up `node_modules`. Each one can take parameters, which CortX turns into a form, and saved presets. Run them from the app, from the command palette (`Ctrl+K`) or from any shell with `cortx run <name>`.

![The script library](images/readme/scripts.jpg)

### Agents

The Agents page lists every Claude Code and Codex session on your machine, grouped by project: which ones are running, which are waiting for you, and what each was about. You can open a transcript, rename or pin a session, or resume it in a terminal.

![Agent sessions, by project](images/readme/agents.jpg)

### The library

- **Tools**: a registry of your command-line tools (where they are installed, their configuration files, their docs). It can scan Scoop, Chocolatey and Homebrew.
- **Apps**: the desktop apps you use, launchable from the palette.
- **Shell Config**: aliases, functions and init lines (`zoxide`, `starship`…) generated into PowerShell, Bash, Zsh and Fish by `cortx init`. An alias can also be made callable from anywhere through a shim, so the agents CortX starts can use it too.
- **Utilities**: small offline tools: case converter, regex tester, text diff, colour converter and palettes, icon sets, image compression and conversion, video to GIF, archives, PDF compression, ID and QR code generators.
- **Screen**: what works over any app: a pen, a color picker, a ruler, captures, text extraction and a zoom; and on Windows animated cursors, a rabbit that follows the pointer and click effects.

---

## The Terminal app

A separate window for real terminal work. Sessions are grouped by project in a rail, and a **Global / project** scope switcher sits at the top. Tabs split right and down, and can be renamed, pinned and coloured. Quit and come back: the window reopens with the same tabs and splits, each shell in the directory it was in.

![The Terminal app: a shell and a service log side by side](images/readme/terminal.jpg)

- **Real terminals**: a PTY rendered with xterm.js, so colours, progress bars, prompts and TUIs behave as they do anywhere else. Sixel and iTerm2 images render in place.
- **Command blocks**: with shell integration (`cortx init`), each command and its output form a block, like in Warp. You can copy a block, fold it, run it again, or jump from prompt to prompt with `Ctrl+↑` / `Ctrl+↓`. A failed command is easy to spot, and the command stays pinned at the top while you scroll through its output.
- **Typing help**: ghost-text suggestions from your history, completions, an optional input editor at the prompt, and history search across every terminal.
- **Launch configurations**: presets of tabs, splits, directories and commands, opened from the project page, the palette, or `cortx terminal --layout <name>`.
- **Notifications**: a toast, or an OS notification, when a long command ends in a tab you are not looking at.
- **Shortcuts**: Warp-like defaults, all rebindable.

### Claude Code, as a terminal or as a conversation

An agent pane runs Claude Code either in its own terminal interface or as a **conversation view** in the style of the Claude desktop app. In the conversation view you get live answers, tool steps folded with their diffs, and cards for permissions, questions and plans. A side panel shows the session's context, tasks and changes, and the composer offers slash commands, `@` mentions, `!` shell commands, pasted images and a status bar with the model, effort and context. Switch a pane between the two modes with `Ctrl+Shift+M`; the session carries on.

You can also dictate your prompts. The **Local** modes run a speech model on your machine, on the graphics card when it can: a realtime one that writes as you speak (R2T2, Fluid Speech, Kroko), or an offline one that writes out the best text when you stop (Whisper, Cohere Transcribe, Parakeet), with a preview meanwhile. Claude can tidy a dictation up, and each dictated passage keeps its versions. It is free, works offline and has no limit. Models are downloaded and deleted from the settings, and you can add your own to the catalog.

![The conversation view, on the Petal theme](images/readme/agent-view.jpg)

![The same view on Aurora, in dark mode](images/readme/agent-view-dark.jpg)

### Themes

The Terminal app reads Warp's YAML theme format, so the whole Warp themes library imports as is. Eight themes are bundled. A theme dresses the whole window, from the title bar and rail to the panes, with its wallpaper behind everything. It can also suggest **materials**: clear, tinted, blurred or frosted surfaces for the tabs, the window chrome and the conversation view. Pick one with a live preview from the palette, or from the command line with `cortx theme set`.

![Six themes: Petal, Lagoon, Dune, Ember, Abyss, Aurora](images/readme/themes.jpg)

<sub>The six themes above, their wallpapers and every project in these pictures are made up for this README: they come from the demo mode in [`frontend/scripts/screenshots`](frontend/scripts/screenshots).</sub>

---

## The `cortx` command

CortX ships a `cortx` command that reads and writes the same data as the app; a change shows in the app at once. Every command accepts `--json`.

| Command | What it does |
| --- | --- |
| `cortx` | An interactive TUI: projects, scripts, tools, aliases, apps |
| `cortx run <script> [args]` | Runs a global script (`--preset`, `--detach`) |
| `cortx terminal [--project P] [--layout L]` | Opens the Terminal window |
| `cortx session list` / `send` / `open` | The sessions open in the running app (alpha, with the orchestrator on) |
| `cortx init <shell>` | The shell integration and your aliases, for your profile |
| `cortx agents list` | Claude Code and Codex sessions |
| `cortx theme list \| set \| import` | Terminal themes |
| `cortx mcp` | CortX's MCP server, for agents |
| `cortx docs` | The full reference, written for AI agents |

Add shell integration to your profile to get command blocks, the live directory and your aliases:

```bash
eval "$(cortx init zsh)"     # ~/.zshrc  (bash: ~/.bashrc)
```

```powershell
cortx init powershell | Out-String | Invoke-Expression   # $PROFILE
```

## Install

Download the latest version from the [Releases](https://github.com/ALXS-GitHub/CortX/releases) page:

- **macOS**: Apple Silicon and Intel (`.dmg`)
- **Windows**: x86_64 (`.msi` or `.exe` installer)

CortX updates itself: a new version is offered in the app when it is out.

Linux still builds (CI checks it on every push) but is not attached to releases. Build it from source to get a `.deb` and an `.AppImage`.

### Build from source

You need [Bun](https://bun.sh/), [Rust](https://www.rust-lang.org/tools/install) and the [Tauri prerequisites](https://tauri.app/start/prerequisites/) for your OS. The design system, [Zinc](https://github.com/ALXS-GitHub/Zinc), is read from a clone next to this repository.

```bash
git clone https://github.com/ALXS-GitHub/Zinc.git
git clone https://github.com/ALXS-GitHub/CortX.git
cd Zinc && bun install && cd ..
cd CortX/frontend
bun install
bun run tauri:dev      # run in development
bun run tauri:build    # build the installers
```

See [DEV_README.md](DEV_README.md) for the repository's layout, the checks and the release process.

## License

MIT. See [LICENSE](LICENSE).

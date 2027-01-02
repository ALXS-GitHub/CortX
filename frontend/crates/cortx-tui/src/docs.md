# CortX CLI — Full Documentation

> **If you're an AI agent: read this first.** This document explains everything CortX is and every CLI command available. After reading, you can directly execute `cortx <command>` to interact with the user's local data.

## What is CortX

CortX is a personal local app launcher and script manager. It has four interfaces backed by the same data:

- **GUI** — Tauri desktop app (React + Rust)
- **TUI** — Terminal interface (ratatui), launched via `cortx` with no arguments
- **CLI** — Subcommands on the same `cortx` binary
- **MCP server** — `cortx-mcp` binary exposed as a Model Context Protocol server for LLM agents

All four read/write the same JSON files in the user's app data dir. Changes made via any interface propagate to the others through a file watcher.

## Data model

CortX manages ten types of entities:

| Domain | What it is |
|---|---|
| **Project** | A folder on disk with a `root_path`. Groups services + scripts scoped to that project. |
| **Service** | Long-running process (server, watcher) attached to a project. Has a command, working dir, modes, env vars, port. |
| **Script** (project-scoped) | One-shot command attached to a project (build, test, deploy). Can be linked to a service. |
| **GlobalScript** | Standalone script, not attached to any project. Has parameters, presets, env vars. The "scripts" domain in the CLI refers to these. |
| **Tool** | Registry entry for an installed CLI utility (git, ripgrep, etc.). Metadata: version, install method, config paths. |
| **App** | GUI application registry (VS Code, Discord, etc.). Has executable path and launch args. |
| **ShellAlias** | Shell shortcut synced into `cortx init <shell>`. Types: `function`, `script`, `init`. A `function` alias can also be **shimmed** (`shim: true`) — written as a real launcher file so it's callable from any process, not just `cortx init` shells. |
| **TagDefinition** | Named tag with optional color and sort order. Used across all entities. |
| **StatusDefinition** | Named status (Active, WIP, Deprecated…) with color + order. |
| **Settings** | App-wide config: terminal preset, theme, launch method, toolbox base URL, backup repo path, script scan config, shim directory (`shimDir`). |

### Key concepts

- **Name vs ID**: Most entities can be addressed by name OR UUID in `get`/`update`/`delete` commands. Name lookup is case-insensitive. Use ID when names may conflict.
- **Tags**: Free-form strings. The first tag on an item is the "primary tag" (used for grouping/sorting). `TagDefinition` enriches a tag name with a color and display order.
- **Statuses**: Same pattern as tags. `StatusDefinition` enriches status strings.
- **`execution_order` on aliases**: Controls ordering inside `cortx init <shell>` output. Aliases with `execution_order` set run first (sorted ascending); others run after by insertion order. Used to force, e.g., `oh-my-posh init` before `zoxide init` so zoxide can hook the prompt AFTER oh-my-posh sets it.
- **Shims on aliases**: A plain alias only exists inside a shell that sourced `cortx init`, so a non-interactive process (an agent, a scheduled task) **cannot call it**. Enabling the alias's `shim` writes a real launcher file to the shim dir; once that dir is on PATH, the alias is callable from anywhere. **If you need to invoke an alias yourself and it isn't found, enable its shim** — see `cortx shim`.

### Choosing the right entity type

| Kind of command | Put it in | Why |
|---|---|---|
| One-shot script that produces logs (build, test, deploy, batch) | `Script` / `GlobalScript` | Process manager captures stdout/stderr line-by-line for display in GUI/TUI |
| Long-running process tied to a project (dev server, watcher) | `Service` | Process manager + project attachment + modes/port |
| Interactive / TUI app (lazygit, btop, yazi, speedtype…) | **`ShellAlias`** | Runs in the user's real terminal via `cortx init <shell>` — full TTY, stdin/raw mode, ANSI sequences all work |

**Never register a TUI app as a Script.** CortX's process manager pipes stdout/stderr and sets `CREATE_NO_WINDOW` on Windows, which breaks any app that needs a real terminal (no PTY attached, line-buffered output, no stdin). Use an alias instead — the shell executes the binary directly so the TTY is preserved.

## CLI conventions

- **Global flag `--json`**: structured JSON on stdout instead of tables — on every `list`, `get`, `create`, `update`, the process commands (`run -d`, `stop`, `ps`, `service start/stop/status`, `project run/stop/status`) and the voice, theme and shim reads. Commands that only print a message (`delete`, `alias add/remove`, `settings set`, `theme set`, `logs`, a foreground `run`) print it as text. Errors are JSON on stderr with `--json`: `{"error":{"code":"NOT_FOUND",…}}`.
- **Verbs**: `create`/`add`, `delete`/`remove`/`rm`, `get`/`show` and `list`/`ls` are the same command wherever one of them exists (`cortx alias create`, `cortx script rm`, `cortx project show`…).
- **`--yes` on delete commands**: Skips the interactive confirmation prompt. Always pass `--yes` when calling from an agent/script.
- **Clearing a field on `update`**: an omitted flag leaves the field untouched; an **empty value clears it** — `--toolbox-url ""`, `--notes ""`, `--port ""`, `--execution-order ""`. For list and map flags the empty value empties the list/map: `--tag ""`, `--env ""`, `--mode ""`, `--config-path ""`, `--link-service ""`. Same rule as the app and the MCP server.
- **`--favorite true|false`** on `update` (projects, scripts, tools, apps, aliases) pins or unpins the item, like the star in the app.
- **Everything the app and the MCP server can edit is editable here.** If a field seems missing, check `cortx <domain> <command> --help`.
- **Backward compat shortcuts**:
  - `cortx scripts` = `cortx script list`
  - `cortx tools` = `cortx tool list`
  - `cortx <name> [args]` = `cortx run <name> [args]` (external subcommand fallback)
- **TUI mode**: `cortx` with no subcommand launches the interactive TUI. To disable this when scripting, always pass a subcommand.

## Command reference

### Top-level

| Command | What it does |
|---|---|
| `cortx` | Launch the interactive TUI (see **The TUI**). Not a terminal (piped, an agent's tool call): prints a hint instead. |
| `cortx run <name> [args]` | Run a global script — see **Running a global script** below. |
| `cortx run <name> -d` | Run it detached: returns at once with the PID; `cortx logs <name> [-f] [--tail N]`, `cortx stop <name>`. |
| `cortx ps` | Every process CortX runs now (services, project scripts, global scripts), whoever started it. |
| `cortx <name> [args]` | Shortcut for `cortx run <name> [args]` (defaults only: no flag of `run` is read, they go to the script) |
| `cortx terminal [-p PROJECT] [-l LAYOUT]` | Open the app's Terminal window (starts the app), scoped to a project, or running a launch configuration. |
| `cortx session list [-p PROJECT]` | Alpha, with Settings > Orchestrator on and the app running: the sessions open in its terminals, by project (id, state, title, last prompt). `--json` gives everything. |
| `cortx session read ID [-n N]` | A session's last messages, or its screen. |
| `cortx session send ID TEXT…` | Hands a prompt to a session (`-`: from stdin). Nothing comes to the front. Refused while the agent waits for a permission or an answer. |
| `cortx session open -p PROJECT [-a claude\|codex] [-m gui\|cli] [-t TITLE] [TEXT…]` | Opens a session in the background, with its first prompt; prints its id. `--in DIR`: a folder instead of a project. |
| `cortx session interrupt\|rename\|show ID` | Stops its turn; gives its tab a title; brings it to the front. |
| `cortx session voice [ID]` | What you say goes straight to this session, without the orchestrator; with no id, to the orchestrator again. |
| `cortx orchestrator TEXT…` | Tells the orchestrator something, as if said aloud. |
| `cortx mcp serve` | Run the MCP server on stdio (what an MCP client launches). |
| `cortx init <shell>` | Generate shell init script (aliases + setup). Shells: `powershell`, `pwsh`, `ps`, `bash`, `zsh`, `fish`. |
| `cortx shim <list\|sync\|path\|install>` | Manage alias shims — launcher files that make aliases callable from any process (agents, tasks). See `cortx shim`. |
| `cortx export [--file PATH]` | Export all data as JSON — to stdout, or to the file given. |
| `cortx import <file> [--all]` | Import from an export file: shows what it holds, then asks; `--all` imports without asking. |
| `cortx backup` | Git-backup all data files to the configured `backupRepoPath` (add + commit + push). |
| `cortx theme <list\|get\|set\|import\|path>` | Terminal themes (see `cortx theme`). |
| `cortx docs [--guide]` | Print this documentation to stdout. `--guide`: the app's complete user guide instead. |
| `cortx agents list [--all] [--json]` | List coding-agent sessions (Claude Code, Codex) discovered from `~/.claude` / `~/.codex` — beta. `--all` includes old and hidden sessions. `cortx agents show <id> [--limit N]` prints the end of a transcript. |

### `cortx script` — global scripts

| Command | Args / Flags |
|---|---|
| `script list` | `[--tag X]` filter by tag |
| `script get <name_or_id>` | Show full details (command, description, tags, parameters, presets) |
| `script create <name> <command>` | `[--dir X] [--script-path X] [--color X] [--tag X...] [--description X] [--status X] [--env KEY=VALUE...] [--parameters JSON \| --detect-params] [--presets JSON]` |
| `script update <name_or_id>` | Same flags as create + `[--name X] [--command X] [--default-preset NAME_OR_ID] [--favorite true\|false]`. `--tag`, `--env`, `--parameters`, `--presets` replace all. |
| `script delete <name_or_id>` | `[--yes]` |
| `script detect-params <command>` | `[--script-path X]` — runs `<command> --help` and prints the parameters it finds (saves nothing) |

Scripts can have CLI parameters (e.g. `--input`, `-n 5`) and named presets of parameter values:
- `--detect-params` runs `<command> --help`, parses it, and saves the parameters (what the app's auto-detect does).
- `--parameters '[{"name":"input","paramType":"path","longFlag":"--input","required":true}]'` sets them by hand. `paramType`: `string`, `bool`, `number`, `enum` (+ `enumValues`), `path`. Optional: `shortFlag`, `description`, `defaultValue`, `nargs`.
- `--presets '[{"name":"fast","values":{"n":"5"}}]'` sets the presets (`id` is generated when omitted; optional `description`, `enabled`). `--default-preset fast` picks the default, which every run applies unless another preset is given.
- `--dir` is the script's own folder (where it runs by default); without one, a script with a file runs in its file's folder.

#### Running a global script

`cortx run <name_or_id> [flags] [-- args…]` runs it the way the app and the TUI do (they share the code, `cortx_core::run_prep`):

- **Values**: each parameter's default, then the default preset over them, then what you give: `--preset P` (name or id) in place of the default one, `-P name=value` (repeatable; a switch: `-P name` or `-P name=false`), `--off name` to leave an optional one out, `--last` to start from the script's last run instead (from the CLI, the TUI or the app — they share it). A required parameter left empty, a number that isn't one, a value not in an enum's list: an error before anything runs.
- **Where**: the script's own folder (its `--dir`, else its file's folder, else here); `--here` for the current folder; `--in DIR` for another.
- **Arguments** after the parameters: after `--` (`cortx run bot -P token=x -- --verbose`).
- **Output**: the script's on stdout, as it comes; CortX's two lines (the command, the folder) on stderr. What you type is passed to the script a line at a time. **cortx exits with the script's exit code.**
- `--dry-run` prints the command and the folder (with `--json`: `{program, args, workingDir}`) and runs nothing.
- `-d` / `--detach`: in the background (the same choices), logs to `<data>/runtime/<id>.log`.
- Each run is remembered as the script's last run (what `--last`, the TUI's `r` and the app's quick run repeat).

### `cortx project` — projects

| Command | Args / Flags |
|---|---|
| `project list` | `[--tag X]` |
| `project get <name_or_id>` | Shows services + scripts count |
| `project create <name> <path>` | `[--description X] [--tag X...] [--status X] [--toolbox-url X] [--image-path X]` |
| `project update <name_or_id>` | `[--name X] [--path X] [--description X] [--tag X...] [--status X] [--toolbox-url X] [--image-path X] [--favorite true\|false]` |
| `project delete <name_or_id>` | `[--yes]`. Deletes project AND all its services/scripts. |
| `project run <project> <script> [args]` | Run a project script detached (returns the PID). `project stop/status/logs <project> <script>` control it. |

### `cortx project script` — scripts within a project

| Command | Args / Flags |
|---|---|
| `project script list <project>` | |
| `project script add <project> <name> <command>` | `[--dir X] [--description X] [--script-path X] [--color X] [--link-service NAME_OR_ID...]` — `--dir` is relative to the project root (default `.`) |
| `project script update <project> <script>` | `[--name X] [--command X] [--dir X] [--description X] [--script-path X] [--color X] [--link-service NAME_OR_ID...]` — `--link-service` replaces all links |
| `project script delete <project> <script>` | `[--yes]` |

### `cortx service` — services within a project

| Command | Args / Flags |
|---|---|
| `service list <project>` | Project name or ID |
| `service add <project> <name> <dir> <command>` | `[--mode name=cmd...] [--default-mode X] [--extra-args X] [--arg-preset name=args...] [--default-arg-preset X] [--port N] [--color X] [--env KEY=VALUE...]` |
| `service update <id>` | Same flags as add + `[--name X] [--command X] [--dir X]` — takes service ID only (see `cortx project get <p> --json`). `--mode`, `--arg-preset`, `--env` replace all. |
| `service delete <id>` | `[--yes]` |
| `service start <project> <service>` | `[--mode X] [--arg-preset X]` — with CortX open, the app runs it in its terminal (as its Start button); otherwise detached. Returns the PID. `service stop/status/logs <project> <service>` control it. |

The `--mode` flag is repeatable: `--mode dev="npm run dev" --mode prod="npm start"`, paired with `--default-mode dev`. **A mode's command replaces the base command** (as in the app); then come the extra args, then the argument preset (`--arg-preset name=args`, `--default-arg-preset`). A service runs in its folder under the project root. An unknown mode or preset is an error. The app, the TUI, the CLI and the MCP server start a service the same way (`run_prep::service_launch`).

### `cortx tool` — installed CLI tools registry

| Command | Args / Flags |
|---|---|
| `tool list` | `[--tag X] [--scan]` — `--scan` auto-discovers from Scoop/Chocolatey |
| `tool get <name_or_id>` | |
| `tool create <name>` | `[--description X] [--tag X...] [--status X] [--install-method X] [--install-location X] [--version X] [--homepage X] [--color X] [--config-path label=path[:dir]...] [--toolbox-url X] [--notes X] [--replaced-by TOOL]` |
| `tool update <name_or_id>` | Same flags as create + `[--name X] [--favorite true\|false]`. `--tag` and `--config-path` replace all. |
| `tool delete <name_or_id>` | `[--yes]` |

`--config-path` format: `"label=path"` for files, `"label=path:dir"` for directories. Example: `--config-path "config=C:/Users/me/.config/fastfetch:dir"`.

`--toolbox-url` is the tool's documentation link: a full URL, or a path starting with `/` that the app joins to the `toolboxBaseUrl` setting. Example: `cortx tool update fd --toolbox-url /tools/dev/cli/fd`; `--toolbox-url ""` removes it.

`--replaced-by` takes another tool's name or ID (stored as its ID), typically for a tool whose status is Deprecated.

### `cortx app` — GUI apps registry

| Command | Args / Flags |
|---|---|
| `app list` | |
| `app get <name_or_id>` | |
| `app create <name>` | `[--description X] [--executable X] [--tag X...] [--status X] [--version X] [--homepage X] [--launch-args X] [--color X] [--config-path ...] [--toolbox-url X] [--notes X]` |
| `app update <name_or_id>` | Same flags as create + `[--name X] [--favorite true\|false]`. `--tag` and `--config-path` replace all. |
| `app delete <name_or_id>` | `[--yes]` |
| `app launch <name>` | Launch the app's executable (case-insensitive partial match on name) |

### `cortx alias` — shell aliases

| Command | Args / Flags |
|---|---|
| `alias list` | |
| `alias get <name>` | |
| `alias add <name> <command>` | `[-d DESC] [-t TYPE] [--setup shell=code...] [--script shell=code...] [--tool-id TOOL] [--shim] [--tag X...] [--status X] [--execution-order N]` |
| `alias update <name_or_id>` | `[--name X] [--command X] [-d DESC] [-t TYPE] [--setup shell=code...] [--script shell=code...] [--tool-id TOOL] [--execution-order N] [--tag X...] [--status X] [--shim true\|false] [--favorite true\|false]` — `--setup`/`--script`/`--tag` replace all; `--tool-id ""` unlinks |
| `alias remove <name>` | No confirmation — removes directly |

Alias types:
- **`function`** (default): Wraps `command` as a shell function. Command is the body, `@args`/`$@` is appended.
- **`script`**: Raw per-shell code from the `--script shell=code` map. Injected as-is.
- **`init`**: Eval output of the command in `--script shell=code`. Example: `zoxide init powershell` — its output is eval'd.

`--setup shell=code` runs BEFORE the alias definition (e.g., `Remove-Alias ls -Force` to clear a builtin before redefining).

Use `--execution-order N` to force ordering in `cortx init` output. Lower numbers come first; aliases without it run at the end by insertion order.

### `cortx shim` — make aliases callable from any process

A normal alias only exists inside shells that source `cortx init`. A **shim** is a real launcher file written to the shim directory (default `%LOCALAPPDATA%\CortX\bin`, `~/.local/share/CortX/bin`), so a `function`-type alias becomes callable by ANY process — AI agents, scheduled tasks, non-interactive shells — once that directory is on PATH. On Windows two files are written per alias: `<name>` (POSIX `sh`, for Git Bash/agents) and `<name>.cmd` (for PowerShell/cmd). Shims are written/removed in real time whenever an alias is created/updated/deleted.

| Command | Notes |
|---|---|
| `alias add <name> <cmd> --shim` | Create a shimmed alias (function type only) |
| `alias update <name> --shim true` | Toggle shim on/off for an existing alias |
| `shim list` | Show shim dir, PATH status, and shimmed aliases |
| `shim path` | Print the shim dir + whether it is on PATH |
| `shim sync` | Reconcile the shim dir with current aliases |
| `shim install` | Add the shim dir to the user PATH (one-time; restart shells after) |

Only `function` aliases are shimmable (`script`/`init` inject shell state and can't be a file). The shim dir is configurable via the `shimDir` setting. After `cortx shim install`, restart shells once; subsequent enable/disable of a shim is instant.

### `cortx tag` — tag definitions

| Command | Args / Flags |
|---|---|
| `tag list` | |
| `tag create <name>` | `[--color #hex] [--order N]` |
| `tag update <name>` | `[--name NEW_NAME] [--color X] [--order N]` — `--color ""` / `--order ""` clear |
| `tag delete <name>` | `[--yes]` — items keep the tag string but lose color/order |

### `cortx status` — status definitions

Same shape as tag. `create/update/delete` with `--color` and `--order`.

### `cortx theme` — terminal themes

| Command | What it does |
|---|---|
| `theme list [--json]` | The themes: key, name, light or dark, bundled or yours, and which mode uses it |
| `theme get <key> [--json]` | Print a theme's YAML (or JSON) |
| `theme set <key> [--mode dark\|light\|both]` | Use a theme (default: both modes) |
| `theme import <file-or-folder>` | Import a Warp YAML theme, or a whole folder of them |
| `theme path` | Print the themes folder |

### `cortx voice models` — local dictation models

| Command | What it does |
|---|---|
| `voice models list [--json]` | The models: id, engine, installed or not, download size, memory, in use (`*`), built-in or yours |
| `voice models add <file.yaml \| ->` | Add models to the user's catalog (one model, a list, or a catalog with `models:` / `components:`); the same id replaces |
| `voice models remove <id> [--catalog]` | Delete a model's downloaded files; `--catalog` also takes it out of the user's catalog |
| `voice models path` | The user's catalog file, the models folder, the runtime folder |

Downloading is the app's (Settings › Agents › Voice › Local). See *Local voice models* below for the format.

### `cortx settings` — app settings

| Command | Args / Flags |
|---|---|
| `settings get` | The main settings; `--json` prints all of them |
| `settings set <key> <value>` | Set a setting value by key path |

**Any** key shown by `cortx settings get --json` can be set, as a dotted camelCase path (snake_case also works): `terminal.fontSize 14`, `terminal.cursorBlink false`, `terminal.customArgs '["-NoLogo"]'`, `scriptsConfig.mainFolder D:/scripts`, `agents.recentDays 14`, `shimDir D:/bin`, `globalHotkey "Alt+F1"`. The value is read as JSON when that gives a valid setting (`true`, `14`, `null`, `["a"]`), otherwise as a plain string. `""` (or `null`) clears an optional setting. An unknown key or an invalid value is rejected.

Keys with friendly values:
- `terminal.preset` — `windowsterminal`, `powershell`, `cmd`, `warp`, `macterminal`, `iterm2`, `custom`
- `appearance.theme` — `light`, `dark`, `system`
- `toolboxBaseUrl` — URL prefix for `toolbox_url` fields (tools, apps, projects) starting with `/`
- `backupRepoPath` — local path to a git repo for `cortx backup` (`""` clears)

A running app picks up a changed `globalHotkey` the next time it starts.

## Common workflows

### Add a CLI tool you just installed
```bash
cortx tool create "ripgrep" \
  --description "Fast recursive grep" \
  --tag "cli tool" --tag "utils" \
  --status "Active" \
  --install-method "scoop" \
  --install-location "C:/Users/me/scoop/apps/ripgrep/current" \
  --version "14.0.3" \
  --homepage "https://github.com/BurntSushi/ripgrep"
```

### Create a new alias that syncs to your shell
```bash
cortx alias add "gp" "git push" --description "Quick git push"
# Then reload your shell — cortx init is already sourced in your profile
```

### Run a script with a preset, a value, in a folder
```bash
cortx run deploy-staging --preset fast
cortx run bot -P token=$TOKEN -P env=prod --here -- --verbose
cortx run bot --last --dry-run      # what the last run was
```

### Script a bulk operation using JSON output
```bash
# List all projects tagged "web" as JSON, pipe to jq
cortx project list --tag web --json | jq '.[].name'
```

### Back up everything to git
```bash
cortx settings set backupRepoPath "C:/Users/me/dotfiles/cortx-data"
cortx backup
```

### Migrate data between machines
```bash
# On machine A
cortx export --file /tmp/cortx.json

# On machine B
cortx import /tmp/cortx.json --all
```

## Terminal themes and the look (for agents writing a theme)

A theme is a file. **To make one**: write `<key>.yaml` in the themes folder (`cortx theme path`), with the wallpaper next to it if any — or write it anywhere and `cortx theme import <file>`; it appears in the picker at once. **To check it**: `cortx theme get <key>` (a file that does not parse is refused with the reason). **To use it**: `cortx theme set <key>` (`--mode dark` or `light` for one mode; `cortx settings set terminal.themeFollowsApp false` keeps the dark one all the time).

A theme is one YAML file in the **themes folder** (`terminal/themes/` in CortX's data folder: `~/Library/Application Support/com.cortx.Cortx/terminal/themes` on macOS, `%APPDATA%\cortx\Cortx\data\terminal\themes` on Windows, `~/.local/share/cortx/terminal/themes` on Linux; **Themes folder** opens it). Its **key** is the file name without `.yaml`; a file saved there shows up at once, and its wallpaper sits next to it. The format is Warp's, plus an optional `cortx:` block Warp ignores:

```yaml
name: Aespa WDA              # shown in the picker; the file name when missing
background: "#713d39"        # or a gradient: { top: "#…", bottom: "#…" }
foreground: "#ffffff"        # the text
accent: "#2dd4bf"            # or a gradient: { left: "#…", right: "#…" }
details: darker              # darker (a dark theme) | lighter (a light one)
background_image:            # optional wallpaper
  path: aespa_wda.jpeg       # next to the yaml, or an absolute path
  opacity: 30                # %
terminal_colors:             # the 16 ANSI colours
  normal: { black: "#…", red: "#…", green: "#…", yellow: "#…", blue: "#…", magenta: "#…", cyan: "#…", white: "#…" }
  bright: { black: "#…", red: "#…", green: "#…", yellow: "#…", blue: "#…", magenta: "#…", cyan: "#…", white: "#…" }
cortx:                       # all optional: what is left out is worked out from the colours above
  cursor: "#2dd4bf"
  cursorText: "#0b0b0b"      # the text under a block cursor
  selection: "#ffffff40"
  selectionText: "#ffffff"
  selectionInactive: "#ffffff20"
  scrollbar: "#ffffff30"
  surface: "#1d1f24"         # panels, menus, cards
  chrome: "#16181c"          # title bar and sessions rail
  border: "#ffffff1f"
  mutedText: "#9aa0a6"       # hints, counts, labels
  tabActive: "#2dd4bf2e"
  blur: 6                    # px, on the wallpaper
  imageFit: cover            # cover | contain | stretch | fit-width | fit-height | tile | center
  window:                    # suggestions for the window (see Window look)
    opacity: 88              # 20–100 %
    effect: acrylic          # none | acrylic | mica (Windows) | vibrancy (macOS)
    chromeMaterial: frosted  # title bar and rail: clear | tint | blur | frosted | solid
    chromeOpacity: 60        # 0–100 %
    chromeBlur: 24           # px
  tabs:                      # suggestions for the tabs (see Tab look)
    current: { material: frosted, opacity: 60, blur: 16 }
    other: { material: clear }
    palette: ["#ff6b6b", "#4ecdc4", "#ffe66d"]   # the colours a tab can be given
  agentView:                 # suggestions for the agent view (see Agent view look)
    card: { material: blur, color: "#1d1f24", opacity: 70, blur: 14 }
    composer: { material: frosted, opacity: 60, blur: 20 }
    # also: bubble (your messages), code, table, panel (the side panel)
    # material: theme | clear | tint | blur | frosted | solid
```

- Colours are hex: `#rgb`, `#rrggbb`, or `#rrggbbaa` with an alpha (handy for `selection`, `border`, `tabActive`). Opacities are 0–100, blurs in px (at most 60 for a surface).
- `details` says which side the theme is on. Set it to match the background (`darker` for a dark one): it decides how far panels and cards are lifted towards white, so the wrong side paints pale cards under light text.
- `window` and `agentView` are **suggestions**: each user applies them or not (**Window look**, **Agent view look**), and each part is optional. A theme that sets none leaves everyone's own settings.
- A file with a bad value is refused with a message naming it (`cortx.agentView.card.material must be …`); the theme studio and the picker's legibility report check the contrast.

Rules an agent should follow:
- Check contrast: text on `background`, on `surface` and on `chrome` must stay readable (4.5:1 for text), and `details` must match the background's side.
- Leave a `cortx:` key out rather than guess it: every one has a derived default.
- Keep `window` / `agentView` to what the theme really needs: they are suggestions the user can refuse, never settings to force.

### The user's own look (settings)

Set with `cortx settings set terminal.<key> <value>`:

| Key | What |
|---|---|
| `themeWindowLook` | `theme` (apply the theme's `window` suggestions, default) or `settings` |
| `windowOpacity`, `windowEffect` | the window (20–100 %; `none` / `acrylic` / `mica` / `vibrancy`): shown in the app as Tinted / Blurred / Solid |
| `chromeMaterial`, `chromeOpacity`, `chromeBlur` | title bar and rail: `clear` / `tint` / `blur` (default) / `frosted` / `solid` |
| `themeAgentViewLook` | `theme` (apply the theme's `agentView` suggestions, default; the surfaces it styles are then locked in the app) or `settings` |
| `agentView<Surface>Material` | `theme` / `clear` / `tint` / `blur` / `frosted` / `solid`, for `Bubble`, `Code`, `Table`, `Card`, `Composer`, `Panel` |
| `agentView<Surface>Color`, `…Opacity`, `…Blur` | its colour (CSS), opacity (0–100), blur (px) |
| `themeTabsLook` | `theme` (the theme's tab materials and palette, default) or `settings` |
| `tabCurrentMaterial`, `tabCurrentColor`, `tabCurrentOpacity`, `tabCurrentBlur` (and `tabOther…`) | what the current tab (and the others) are made of |
| `tabCustomColors` | the tab colours you added (`["#ff0000"]`) |
| `themeWallpaperLook` | `theme` (the theme's wallpaper values, default) or `settings` |
| `wallpaperOpacity`, `wallpaperBlur`, `wallpaperFit`, `wallpaperDim` | your wallpaper values (`wallpaperDim` always applies); fits: `cover` `contain` `stretch` `fit-width` `fit-height` `tile` `center` |
| `wallpaperScale`, `wallpaperArea` | picture size for tile / center (%, 100 = its own size on screen); `window` (default) or `content` (the panes only) |
| `toastMaterial`, `toastOpacity`, `toastBlur` | toasts: `tint` / `blur` (default) / `frosted` / `solid` |
| `agentPromptMaterial`, `agentPromptColor`, `agentPromptOpacity`, `agentPromptBlur` | the agent prompt's bubble (Ctrl+G), same materials |
| `voiceInput` | experimental dictation in the agent composer: `off` (default), `web`, `native`, `realtime` (a local realtime model), `offline` (a local offline model) |
| `voiceLanguage` | its language: `fr-FR` (default) or `en-US` |
| `voiceOutput`, `voiceOutputRate`, `voiceOutputAuto` | reading answers aloud: `system` (default: a button under each) / `off`, speed % (50–200), read each answer as it ends |
| `voiceOutputFrench`, `voiceOutputEnglish` | what reads the answers in each language: `{ "voice", "tone", "pace" }`, all optional. `voice`: `cortx:libra:<nina, aliya, sofia, maya, omar, jon, bob, sam>`, `cortx:phonon:<name>` or a system voice's name; `tone` (Libra): `clear` (default), `warm`, `cheerful`, `calm`, `serious`, `documentary`, `wry`, `tender`, `excited`, `dramatic`, `whispering`, `sad`, `frightened`, `none`; `pace`: `slow`, `normal`, `fast` (default) |
| `voiceRealtimeModel`, `voiceOfflineModel` | the local realtime / offline model, by its catalog id (`voiceLocalModel`, before 1.0.18, is read as one of them) |
| `voicePreview` | Local offline: what shows while you speak — `web` (default), `local` (the realtime model), `off` |
| `voiceBackgroundPasses` | Local offline: write each phrase out at a one-second pause (default `true`) |
| `voiceLocalProcessor` | where it runs: `auto` (default: the GPU when there is a way to it, else the CPU), `gpu`, `cpu` |
| `voiceLocalUnloadMinutes` | minutes without dictation before the model leaves memory (default 10, `0` = never) |
| `voiceLocalReplacements` | `[{from, to}]`: words put right after a local dictation (whole words, any case); the `to` words, with `voiceVocabulary`, are given to the models that take a list |
| `voiceCleanup`, `voiceCleanupModel`, `voiceCleanupInstructions` | tidy a dictation up with Claude once it is over (default `false`), the model (`haiku` default, `sonnet`), its instructions (unset: CortX's) |
| `voiceContext`, `voiceVocabulary` | what the tidy-up is told: `project`, `branch`, `files`, `words` (unset: all); your own words |
| `voiceCleanupPreview` | Local offline: give Claude the words the preview heard differently (default `true`) |
| `voiceTagDictated` | send dictated passages between `<dictated>` tags, nothing else added (default `true`; their meaning: `cortx docs --guide`) |
| `voiceTagDisplay` | how the conversation shows them: `highlight` (default), `mic`, `plain`, `raw` |
| `voiceVersions` | the composer's versions of a dictated passage, tint and button on hover (default `true`) |

**Materials**: `theme` (shown as **Default**) leaves CortX's own look for the element, in the theme's colours — not the theme's suggestions; `clear` has no background; `tint` is the colour at the opacity, sharp behind; `blur` the same with what is behind blurred; `frosted` a stronger, brighter blur with a light top edge; `solid` the colour, opaque. Opacity counts for tint / blur / frosted, blur for blur / frosted — and a blur only shows over something (a wallpaper, a see-through window).

## Local voice models

The **Local realtime** and **Local offline** dictation modes run a speech model on the machine. CortX ships a
catalog (Whispers, Cohere Transcribe, Fluid Speech, R2T2, Parakeet, Nemotron, Voxtral…); the user's
own catalog, `<data>/voice/models.yaml` (`cortx voice models path`), goes over
it: an entry with a built-in id replaces it, `hidden: true` takes it out, a new
id adds a model. Add one by writing that file or with `cortx voice models add`;
no new version of CortX is needed, as long as its `engine` is one CortX runs:

- `parakeet`: NVIDIA Parakeet TDT, ONNX files (`encoder-model[.int8].onnx`,
  `decoder_joint-model[.int8].onnx`, `nemo128.onnx`, `vocab.txt`), with
  `quantization: int8` (or `fp32`). Needs ONNX Runtime, a component CortX
  downloads with the first such model.
- `whisper`: a whisper.cpp GGML file (`ggml-*.bin`), run by transcribe.cpp.
- `gguf`: a GGUF model transcribe.cpp 0.6 runs (Whisper, Cohere Transcribe,
  Voxtral, Nemotron Unified, Parakeet, Qwen3-ASR, Canary, Moonshine…: see its catalog), one `.gguf` file; add
  `realtime: true` for one built for streaming. On the GPU through Vulkan
  (Windows) or Metal (Apple Silicon).
- `nemotron`: NVIDIA Nemotron 3.5 ASR streaming, a **realtime** model (it writes
  out speech as it comes: for Local realtime, or the Local offline preview), ONNX files as
  parakeet-rs lays them out (`encoder.onnx`, `encoder.onnx.data`,
  `decoder_joint.onnx`, `tokenizer.model`, `config.json`). Needs ONNX Runtime.
  The language is set from the dictation language.
- `audiocpp`: a model audio.cpp 0.9 runs, in a program of its own (the natural
  voices' one, downloaded with the first such model). `family` says which
  (`fluid_speech`, `confucius4_r2t2`, `kroko_asr`, `crisperwhisper`,
  `vibevoice_asr`…), `language_as` how it is told the language: `code` (`fr`),
  `name` (`French`), or left out when it finds it.

A model of a family none of these runs needs code in CortX first.

```yaml
models:
  - id: whisper-large-v3-turbo-q8        # letters, digits, - _ .
    name: Whisper Large v3 Turbo (q8)
    engine: whisper                      # parakeet | whisper | nemotron | gguf | audiocpp
    description: One line shown under its name.
    languages: [multilingual]            # or ISO codes: [fr, en, de]
    quantization: q8_0                   # optional (Parakeet: int8 | fp32)
    ram_mb: 950                          # memory once loaded (an estimate)
    wer: 11.0                            # optional, % of words wrong
    speed: 8                             # optional, × real time
    recommended: false
    vocabulary: true                     # optional: it is given the user's words as a hint (a `whisper` is, unless `false`)
    realtime: false                      # optional: writes as you speak; `both: true` with it: after the fact too
    license: MIT                         # optional; `personal: true`: not for commercial use
    files:                               # into <models>/<id>/<path>
      - path: ggml-large-v3-turbo-q8_0.bin
        url: https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q8_0.bin
        size: 874188075                  # bytes, checked
        sha256: 317eb69c11673c9de1e1f0d459b253999804ec71ac4c23c17ecf5fbe24e259a1
```

Hugging Face gives a file's size and sha256 (`lfs.oid`) in
`https://huggingface.co/api/models/<repo>/tree/main`; pin the revision in the
url (`resolve/<commit>/…`) so the file cannot change under its checksum. A
file may also come out of a zip archive with `entry: <path in the archive>`
(only that file is downloaded, by range requests).

## The TUI

`cortx` with no command, in a terminal: what CortX knows, to run and follow.

- **Tabs** (`1`–`6`, `←→`, `Tab`): Scripts (global scripts), Projects (each opens on its services and scripts), Running (what runs now, whoever started it: the app, the TUI, `cortx run -d`, the MCP server), Apps, Tools, Aliases.
- Beside the list: the selected item's **details** (the command it runs, with the last run's values; its folder; its state) and its **output**, read from its log — so a script started from the app shows its output here too. The current run by default; `a` every run kept; `Shift+↑↓`/the wheel scroll, `End` follows again.
- **Keys, the same on every tab**: `Enter` the item's action (scripts: the run form; services: start, with a choice of mode and argument preset; project scripts: run; apps: launch; tools: open their location; projects: open/close), `r` run again as last time / restart, `s` stop (whoever started it), `o` its folder, `v` VS Code, `h` homepage, `y` copy its command (OSC 52), `*` favorite, `/` filter as you type, `t` a tag, `f` favorites only, `?` help, `q` quit (asked first when something started here still runs: it stops with the TUI). The mouse selects, double-clicks and scrolls; Shift+drag selects text in most terminals.
- **The run form** (`Enter` on a script): the preset (`←→`), each parameter by its type — a switch, a choice (`←→`), a number, a path, text (type, or `Enter` to edit; `Space` on/off) — with its flag and description, extra arguments, and where it runs (the script's folder, here, another folder); what it will run, live, at the top, and what is missing. `Enter` on **▶ Run**, or `Ctrl+R` anywhere, runs it. It starts from the script's last run (shared with the app and the CLI).
- It edits nothing but favorites: scripts, projects and the rest are created and changed in the app or with these commands.

## The app's own guide

`cortx docs --guide` prints the complete user guide of the CortX app (every screen, setting and shortcut: the Terminal window, agents and the GUI agent view, themes, settings…) — the same text as the app's **Info › Guide**. Read it when a question is about the app rather than the CLI.

## When to use CLI vs MCP

**CLI is preferred for:**
- Scripting, automation, pipelines (pipe `--json` into jq/other tools)
- Quick one-shot queries from an agent (cheaper than loading all 57 MCP tool schemas)
- Bash/PowerShell workflows where shell composition is natural

**MCP is preferred for:**
- Interactive agent sessions where you want type-safe structured calls
- Complex parameter parsing (nested objects, env var maps)

The CLI and MCP share the same backend — changes via one are immediately visible via the other.

## Tips for AI agents

1. **Always pass `--yes` to delete commands** — otherwise they block on confirmation.
2. **Use `--json` for parsing** — the table output is for humans; JSON is stable and structured.
3. **Name-or-ID lookup is case-insensitive on names** — but UUIDs are safer when names could collide.
4. **Check existing data before creating** — `cortx <domain> list` first to avoid duplicates.
5. **The TUI starts if you run `cortx` with no args** — always pass a subcommand when scripting.
6. **`cortx init <shell>` is meant to be eval'd in a shell profile** — don't run it as a standalone command; its output is shell code.
7. **For destructive bulk ops, prefer `cortx export` first** — you can always re-import if something goes wrong.
8. **Can't call an alias? Enable its shim.** Aliases are only defined inside shells that sourced `cortx init`, so from your own process they won't resolve. Run `cortx alias update <name> --shim true` (function-type only), make sure `cortx shim install` has been run once (check with `cortx shim path`), then call it directly. `cortx alias get <name>` shows the current shim state.
9. **Running a script for the user?** `cortx run <name> --dry-run` shows what would run and where; `cortx run` returns the script's exit code; `-d` for anything long-lived, then `cortx logs <name>` / `cortx stop <name>`.

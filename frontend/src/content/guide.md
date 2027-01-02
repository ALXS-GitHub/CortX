# CortX guide

CortX is a desktop home for your local development work. It keeps your **projects** (with their services, scripts and env files), your **scripts**, **tools**, **apps** and **shell aliases** in one place, launches them in real terminals, and gives you a full **Terminal app** with tabs, splits, themes and first-class support for coding agents: CortX sees every Claude Code and Codex session on your machine, and can run Claude Code either in its own terminal interface or as a conversation view.

This guide walks through every screen and setting. Use the search field on the left to find a word anywhere in it. Shortcuts are written for Windows and Linux: on macOS, read ⌘ wherever it says `Ctrl`.

## Getting started

### The main window

The main window has three parts:

- **The sidebar** on the left, in two groups:
  - **Workspace**: **Projects**, **Scripts**, **Agents** (beta), and **Terminal**, which opens the separate Terminal app window.
  - **Library**: **Tools**, **Apps**, **Shell Config**, **Utilities** and **Screen**.
  - At the bottom: **Settings** (its pages list ends with **Guide & changelog**, which opens this guide), a button that cycles the colour mode (light, dark, system), and the button that collapses the sidebar to an icon rail (`Ctrl+B`).
  - When something runs, an activity list appears in the sidebar: the services and scripts of each project, and your global scripts, each with start, stop and close buttons, and per-group **Start all**, **Stop all** and **Close all** buttons.
- **The screen** in the middle: the view you picked in the sidebar.
- **The terminal dock** at the bottom: the terminals of the services and scripts you start from the app, and any shell you open there (see *The terminal dock*).

The top bar holds the **command palette** button (`Ctrl+K`) and the **app menu** (Command palette, Hide to tray, Quit CortX).

### The command palette

Press `Ctrl+K` anywhere in the main window, or the **global hotkey** from anywhere on your computer (`Ctrl+Shift+Space` by default, `⌘+Shift+Space` on macOS; change it in **Settings > General**). The palette searches everything CortX knows:

- **Navigation**: Go to Projects, Scripts, Tools, Utilities, Screen, Agents, Shell Config, Apps, Settings, Info.
- **Projects**, **Services**, **Scripts**, **Tools**, **Apps**, **Shell Config** entries, **Utilities** and **Agents** sessions.

Type `@` and a category name to search one category only, for example `@tools yazi`, `@apps` or `@services api`. The search is strict: a word matches the start of a name first, then the start of any word, then any part of it.

`Enter` runs the main action of the selected item (start a service, run a script, launch an app, open a project…). Many items have more actions: press `Ctrl+K` again to show them, or use their shortcuts directly:

| Shortcut | Action |
| --- | --- |
| `Enter` | Main action |
| `Ctrl+Enter` | Open in CortX |
| `Ctrl+O` | Open the folder (or a tool's install location) |
| `Ctrl+Shift+C` | Open in VS Code |
| `Ctrl+,` | Open the config path |
| `Ctrl+H` | Open the homepage |
| `Ctrl+K` | Show or hide the actions of the selected item |
| `Esc` | Close |

### The tray and quitting

Closing the main window does not quit CortX: it hides to the **system tray** (the close button is labelled **Hide to tray**). The tray icon toggles the window on a click, and its menu has **Show CortX**, **Open Command Palette** and **Quit CortX**.

To quit, use **Quit CortX** from the app menu or the tray. If a command is still running in a terminal and **Ask before closing a busy terminal** is on, CortX lists what would be killed and asks first (**Keep running** or **Quit anyway**). CortX then stops the processes it started and shows **Closing CortX** while it does.

### Updates

CortX checks for a new version at startup and offers it in a dialog with its release notes (**Later** or install). You can also check on demand in **Settings > General > Updates**: **Check for updates**, then **Download and install**. CortX restarts on its own once the update is installed.

### Shell integration in one minute

Every shell CortX opens (PowerShell, bash, zsh, fish and nushell) gets the CortX **shell integration** automatically. It makes the shell report its current directory, the command that runs and its exit code. Tab titles, command blocks, suggestions, notifications, the command history and the universal input editor all depend on it. It is on by default (**Settings > Terminal > Shell & sessions > Shell integration**).

To load your **CortX aliases** in your own shells too (outside CortX), add one line to your shell profile: see *Shell Config (aliases)*.

### Sizes and zooms

Each part of CortX has a **size** (a setting, kept) and a **zoom** (a quick adjustment on top, back to 100 % of the size with `Ctrl+0`); the two never move each other, and no part's size changes another's:

- **The main window's interface** (menus, lists, settings, the dock's bars): **Settings > Appearance > Interface size** (80–150 %), zoomed with `Ctrl+=` / `Ctrl+-` / `Ctrl+0`.
- **The Terminal windows' interface** (rail, tabs, bars, panels), apart from the main window's: **Settings > Terminal > Theme & window > Interface size**, zoomed with the command palette's **Interface: zoom in / zoom out / reset zoom**.
- **The terminals**: their font size (**Settings > Terminal > Text**), and the Terminal window's zoom (`Ctrl+=` / `Ctrl+-` / `Ctrl+0`, `Ctrl+mouse wheel`).
- **The agent view (GUI mode)**: **Settings > Agents > Agent view > Size**, and each pane's zoom (`Ctrl+=` / `Ctrl+-` / `Ctrl+0` in the conversation).

## Projects

A **project** is a folder on disk with what you run in it: **services** (long-running commands), **scripts** (one-shot commands), **environment files**, and the **agent sessions** that ran there.

**Icons**: projects, scripts, tools and apps can have an icon. Click the square next to the name in the form, then pick a picture (from a file, pasted with Ctrl+V or dropped on the square), an emoji, or one of the logos found in the project's folder. **Remove the icon** goes back to the default look.

### The project list

**Projects** in the sidebar shows every project as a card, a list row or a compact row (the view toggle at the top right). The toolbar has:

- a search field,
- a status filter and a sort (**Recently used**, **Name**, **Date created**, **Status**),
- **Favorites** to show starred projects only,
- tag chips to filter by tag (click several; **Clear** resets).

A green dot on a project means some of its services run. Each card's menu has **Open in VSCode**, **Open folder**, **Edit project** and **Delete project**.

### Creating a project

Click **Add project** and fill in:

- **Project name** and **Project path** (the root folder; **Browse** picks it),
- **Description**, **Status** (free text, coloured by your status definitions), **Toolbox URL** (a documentation link; a path starting with `/` is joined to the base URL of **Settings > General > Toolbox documentation**),
- **Tags** (type and press `Enter` or `,`).

### The project page

The header shows the name, its status and its path, with:

- the star (favourite),
- **VSCode** (open the folder in VS Code) and the folder button (open it in your file manager),
- **Open a dev session**: runs the project's launch configuration (see *Launch configurations*). With several, it is a menu (with **Manage…**); with none, it opens one terminal at the project root,
- **Start all** / **Stop all**. When services have modes or argument presets, the arrow next to **Start all** lets you pick a **Mode** and a **Preset** for all of them at once,
- the menu: **Edit project**, **Open toolbox page**, **Delete project**.

Below are four tabs: **Services**, **Environment**, **Scripts** and **Agents**.

### Services

A **service** is a long-running command: a dev server, an API, a watcher. **Add service** asks for:

- **Service name** and a **Color**,
- **Working directory**, relative to the project root (`.` for the root),
- **Default command** (for example `npm run dev`),
- **Port** (optional),
- **Modes** (optional): named alternative commands, such as `dev` and `prod`. Star one to make it the default mode; the default command then comes from it,
- **Extra arguments** (optional), always appended,
- **Argument presets** (optional): named sets of arguments (`--config demo.toml`), one of them starred as default.

Each service row shows its state (stopped, starting, running, error), the active mode and preset, and the ports CortX detected it listening on. Its buttons:

- **Start** (with defaults), or the arrow next to it to pick a mode and a preset,
- **Stop**: CortX sends `Ctrl+C` first so dev servers shut down cleanly, then ends what is left,
- **Show terminal**, **Copy launch command**, **Open in external terminal** (the program set in **Settings > Terminal > External terminal**),
- the menu: **Edit service**, **Delete service**.

Services and scripts open in the dock by default; **Settings > Terminal > Shell & sessions > Services and scripts open in** can send them to the Terminal window instead.

### Environment

CortX finds the `.env` files in the project tree on its own (**Rescan** searches again) and you can **Add file** by hand. Each file is a card with its variant (Base, Local, Dev, Prod, Test, Staging, Example, Other), its variable count and, when it has one, the service it is linked to. On a card you can:

- switch between the parsed variables and the raw content,
- copy the whole content, export the file, refresh it, or remove it from tracking,
- copy a key or a value; values are masked until you click the eye.

When the project has a `.env.example`, CortX compares it with the base file and lists the keys **missing** from it and the **extra** ones.

### Project scripts

The **Scripts** tab holds one-shot commands of the project (build, test, deploy). Each has a name, a description, a **Command**, an optional **Script path** and **Working directory**, a colour, and **Linked services** (for reference). Run it, stop it, or view its output; the row shows whether it is running, completed or failed.

### Agents of a project

The **Agents** tab lists the Claude Code and Codex sessions that ran in this project's folder, as in the *Agents* view.

## Scripts

**Scripts** holds your **global scripts**: commands you run often, not tied to a project (a cleanup, a deploy, a CLI tool with options).

### The script list

The list has the same search, status filter, sort, favourites, tag chips and card / list / compact views as the projects. Each script shows whether it is running, done or failed, with **Run** and **Stop** buttons.

- **Add script** asks for a **Name**, a **Description**, a **Command**, an optional **Script file**, **Runs in** (its own folder, used by default: empty, it is the script file's folder), **Environment variables** (`KEY=value`, one a line — a bot token, a log level — on top of your shell's environment), **Tags**, a **Status** and a **Color**. In the command, `{{SCRIPT_FILE}}` stands for the script file (`python {{SCRIPT_FILE}} --verbose`). Emptying a field when editing clears it.
- **Scan folder** looks for script files in a folder you pick and lists the new ones; tick those to import. The command of an imported script comes from **Settings > Library > Script command templates**, by file extension.

### A script's page

The page has four tabs:

- **Overview**: how the script is launched.
- **Parameters**: the options the command takes. **Add parameter** by hand (name, type **String**, **Boolean**, **Number**, **Enum** or **Path**, short and long flags, description, default value, required, expected values, enum values), or **Import from --help**: CortX runs the command's `--help` and proposes what it finds. Changes save on their own.
- **Presets**: named sets of parameter values (**Production**, **Debug**…). One can be the default.
- **History**: every run with its duration and exit code (**Clear** empties it).

### Running a script

**Run** opens a dialog that shows the exact command it will run and the folder it runs in, updated as you go:

- **Runs in**: **the script's folder** (its own, else its file's, else your home folder), **the active terminal's folder**, a **project's** folder, or **another folder** (typed or browsed),
- a **preset** to fill the parameters (the reset arrow goes back to the defaults and the default preset), then each parameter (tick it to include it): a switch, a choice, a number, a path (with a browse button), text,
- **Extra arguments** appended to the command, split as a shell would.

What would stop it shows in red, and **Run** waits for it: a required parameter left empty, a number that is not one, a value not in its list, a folder that does not exist. The dialog opens on the script's last run — from the app, the TUI or `cortx run`: they share it — else on its defaults and its default preset. The command palette's **Run** (without the dialog) and restarting a finished script's terminal repeat that last run.

The run opens in a terminal like a service does. A script gets your shell's environment (the `PATH` your `~/.zshrc` or `~/.bashrc` sets, with pyenv, nvm and the like; the variables you export there), even when CortX was started from the Dock or the Start menu, then its own environment variables.

## Agents

**Agents** (beta) lists the coding-agent sessions found on your machine: **Claude Code** sessions from its config folder (`~/.claude`) and **Codex** threads from its home (`~/.codex`). CortX only reads these folders; it never writes to them.

### The session list

- **Running** sessions come first. The others are grouped by project (or by folder when no project matches), each group foldable.
- The dot shows the state: working, waiting for your next prompt, stopped.
- The search looks in titles, folders and your last prompt.
- **Recent** shows the sessions of the last days (7 by default, see **Settings > Agents > Finished sessions shown**); **All** shows every one. The refresh button rescans.

Click a session to open it in the Terminal window: if it already runs in a CortX terminal, that terminal comes to the front; otherwise CortX resumes it in a new tab, in the mode set in **Settings > Agents > New agent > Opens in**.

The menu of a session has:

- **Open in GUI mode** (Claude Code only) and **Open in the terminal**,
- **Rename**, **Pin** / **Unpin**,
- **Copy the resume command**, **Open the folder**,
- **Hide**: the session leaves the list (the CLI's `cortx agents list --all` still lists it).

From a terminal tab where an agent runs, the tab menu's **Open in Agents** jumps to its session here.

## Tools

**Tools** is a registry of the command-line tools you installed (git, ripgrep, starship…), with where they live and where their configuration is.

- **Add tool**: **Name**, **Description**, **Status**, **Color**, **Replaced by** (another tool, for a deprecated one), **Tags**; **Installation**: **Install method** (scoop, cargo, winget…), **Version**, **Install location**, **Homepage URL**; **Configuration paths** (a label and a file or folder each); **Documentation**: **Toolbox URL** and **Notes**.
- **Scan** finds tools installed by Scoop, Chocolatey (Windows) or Homebrew (macOS) and lets you import the new ones.
- The tool's page shows its information with buttons to open the install location (in VS Code or the file manager), the homepage and the toolbox page; its configuration paths, each openable; **Shell init**: the aliases linked to this tool (you can create one from here); and its notes.

The list has the same search, filters, favourites, tags and views as the other lists.

## Apps

**Apps** is the same kind of registry for desktop applications (a browser, Figma, Obsidian…).

- **Add app**: **Name**, **Description**, **Status**, **Color**, **Tags**; **Launch**: **Executable path**, **Launch arguments**, **Version**, **Homepage URL**; **Configuration paths**; **Toolbox URL** and **Notes**.
- The app's page has a **Launch** button, its information, its configuration paths and its notes.
- From the command palette, `Enter` on an app launches it.

## Shell Config (aliases)

**Shell Config** holds your shell shortcuts, generated into every shell that loads `cortx init`. There are three types:

- **Function**: wraps a command as a shell function; arguments are passed through. `gs` for `git status`.
- **Script**: raw code per shell (PowerShell, Bash, Zsh, Fish), injected as is, for full control.
- **Init**: a command whose output is evaluated, such as `zoxide init` or `starship init`.

Each entry also has an optional **Setup code** per shell (run before the definition, for example to remove a built-in alias), a **Description**, a **Linked tool** (it then shows on the tool's page), an **Execution order** (lower runs first in the generated script; empty runs after the ordered ones), a **Status** and **Tags**. The detail page shows the command (with a copy button), the per-shell code and the information.

### Loading your aliases in a shell

**Settings > Shell & aliases > Shell profile** gives the line to add to your profile, for each shell:

| Shell | Add to | Line |
| --- | --- | --- |
| PowerShell | `$PROFILE` | `cortx init powershell \| Out-String \| Invoke-Expression` |
| Bash | `~/.bashrc` | `eval "$(cortx init bash)"` |
| Zsh | `~/.zshrc` | `eval "$(cortx init zsh)"` |
| Fish | `~/.config/fish/config.fish` | `cortx init fish \| source` |

**Generated script > Show** previews what the line runs. New aliases are available in shells opened after the change.

### Callable from anywhere (shims)

A plain alias only exists in a shell that ran `cortx init`, so an agent, a scheduled task or a non-interactive shell cannot call it. Turn on **Callable from anywhere (shim)** on a **Function** alias and CortX writes a real launcher file for it in the **shim directory**. Once that directory is on your PATH, the alias works from any process.

In **Settings > Shell & aliases > Alias shims**:

- **Shim directory**: empty uses the default (`%LOCALAPPDATA%\CortX\bin` on Windows, `~/.local/share/CortX/bin` elsewhere),
- **On your PATH**: shows whether it is; **Add to PATH** adds it once. Restart your terminals and agents after that; turning a shim on or off is then instant.

This is how an alias such as `cc` (for `claude` with your favourite flags) becomes usable by the agents CortX starts.

## Utilities

**Utilities** are small offline tools: nothing is uploaded, nothing goes to an online converter, and none needs a program of yours. Search them by name or keyword. They are grouped as:

- **Text & data**: **Case Converter & Slugify** (camelCase, snake_case, kebab-case, Title Case, URL slug), **Regex Tester** (live matches, capture groups, replace preview), **Text Diff** (side by side or inline, by line, word or character), **Encode / Decode** (Base64, URL, HTML entities, hex, Unicode escapes, both ways; and a JWT decoder that shows its dates and whether it has expired, without checking the signature).
- **Color**: **Color Converter** (hex, rgb, hsl, hsv, oklch, WCAG contrast, tint scale; its pipette is the screen Color Picker), **Palette Generator** (from a base color or extracted from an image, exportable).
- **Image**: **Icon Set Generator** (a favicon.ico and every PNG size a web or Tauri app needs), **Image Compression** (to a quality or a target size, with before/after sizes), **Crop & Rotate**, **Image Resize & Convert** (PNG, JPEG, WebP, one file or a batch), **Strip Metadata** (EXIF, GPS and the rest, without recompressing).
- **Media**: **Video**: a GIF from a clip, trim, extract the audio (MP3, M4A, WAV, OGG, FLAC), compress, or convert (MP4, WebM, MOV, MKV). It runs ffmpeg: the one on your PATH if you have it, otherwise CortX downloads its own copy in one click (about 60 MB, removable from the same page).
- **Files**: **Archives**: pack files and folders into a ZIP, 7z or TAR (gz, xz, zst), with an AES-256 password for ZIP and 7z, or look inside an archive and extract it. **Bulk Rename**: rename many files at once — search and replace (regex too), change the case, number them with `${n}` — with a preview of every new name, conflicts flagged before anything changes, and an undo of the last batch. **PDF Compression**: lossless, **Balanced** (images around 150 dpi) or **Strong** (around 100 dpi); text, forms and links stay as they are, diagrams and screenshots stay sharp, and a result that is not smaller is not kept.
- **Dev**: **ID & Secret Generator** (UUID, ULID, nano IDs, passwords, API keys), **QR Code Generator** (URL, Wi-Fi network, contact card; PNG or SVG), **Hash & Checksum** (MD5, SHA-1, SHA-256/384/512, CRC32 of a text or of files; paste the expected value to check it), **JSON Formatter** (format, minify, sort keys, the exact position of an error, a tree view; comments and trailing commas on request), **Timestamp Converter** (a Unix timestamp or a date to every common format, relative time and another time zone).

Each file utility has the same layout: the common options on the left (the rare ones under **Advanced**), the files and the main button on the right, then what came out, with **Show in folder**.

## Screen

What works over the screen, whatever the app: the screen tools, and on Windows the **Cursors**.

### Screen tools

Six tools work over any app, on the screen under the pointer. Open one from its page in **Screen** (**Open now**), with its shortcut from anywhere, even when CortX is in the background, or from the command palette (`Enter` opens the tool, `Ctrl+Enter` its page):

| Tool | Default shortcut | What it does |
| --- | --- | --- |
| **Screen Pen** | `Ctrl+Alt+Shift+D` | Draw over the screen |
| **Color Picker** | `Ctrl+Alt+Shift+C` | Copy a color of the screen |
| **Screen Ruler** | `Ctrl+Alt+Shift+M` | Measure in pixels |
| **Region Capture** | `Ctrl+Alt+Shift+S` | Copy or save part of the screen |
| **Text Extractor** | `Ctrl+Alt+Shift+T` | Copy the text of part of the screen |
| **Presentation Zoom** | `Ctrl+Alt+Shift+Z` | Magnify the screen and draw on it |

No need to remember the shortcuts: open the command palette, from anywhere with its global shortcut (`Ctrl+Shift+Space`), type a few letters (`zoom`, `text`, `color`…) and press `Enter`. When CortX was only brought up for the palette, it steps aside and the tool opens over the app you were in.

(`Cmd` instead of `Ctrl` on a Mac.) Change a shortcut on the tool's page: click the field and press the new keys, or clear it to have none. If another app already holds a combination, the page says so. Each page also lists the keys the tool answers to, and its options.

- **Screen Pen**: pen, highlighter, laser (its ink fades away after a moment), line, arrow, rectangle, ellipse and text, in 8 colors or any other, 4 thicknesses; an eraser that removes whole strokes; undo and redo; a whiteboard or blackboard over the screen. A stylus's pressure is used. In **mouse mode** (`M`, or `Esc`) your clicks go through to the apps while the drawing stays on top; press the pen's shortcut again to switch between drawing and the mouse. `Ctrl+C` copies the screen with the drawing, `Ctrl+S` saves it. The toolbar can be moved (drag its handle) or folded. Closing the pen clears the drawing.
- **Color Picker**: a magnifier follows the pointer; click to copy the color (HEX, RGB, HSL, HSV or OKLCH, `Tab` to switch), `Shift`+click to copy and keep picking, the arrows move by one pixel, the wheel zooms. The page keeps your recent colors.
- **Screen Ruler**: measures the space between the edges around the pointer (both ways, only horizontal or only vertical), or the size of a box you drag. A click keeps the measure and copies it (`300 × 140`).
- **Region Capture**: drag an area, then move it or resize it by its handles; copy it, save it as a PNG, or both. `Enter` does what you chose on the page (the whole screen when nothing is selected). Captures are saved in `Pictures/CortX` unless you choose another folder.
- **Text Extractor**: drag over text that cannot be selected (an image, a video, a scanned PDF, a dialog) and it is read and copied at once. The card shows the text so you can fix a word, or join the lines into one paragraph, then `Enter` copies it again and closes. It uses the system's own text recognition, on your computer: Windows' OCR (in the languages of your Windows profile), Apple's Vision on a Mac; on Linux, Tesseract if it is installed (`sudo apt install tesseract-ocr`, plus a language pack such as `tesseract-ocr-fra`). The page keeps your recent texts.
- **Presentation Zoom**: the screen magnified around the pointer, following it, for a talk or a screen share. The wheel (or `+` and `-`) zooms from 1× to 12×; a click or `Space` holds the view still so you can draw on it (`R` `Y` `G` `B` `W` `K` pick the ink, `Ctrl+Z` undoes, `E` erases), and `Space` again follows the pointer. `H` hides its bar, `Esc` closes. The page sets the starting zoom and the ink color.

Each tool works **live**, over the screen as it goes on (a video keeps playing), or **frozen**, on an image of the screen taken as it opens. The pen, the picker and the ruler are live by default; the capture, the text extractor and the zoom are frozen. The tool's page sets which, and `F` switches while the tool is open, for that time only. In the ruler and the zoom too, `M` is a mouse mode: your clicks go to the apps below, and the tool's shortcut or its bar ends it. On Windows, a live picker, ruler or zoom does not show in screen shares and recordings: to present with the zoom, keep it frozen.

On macOS the tools that read the screen (all but the pen, unless you freeze or copy the screen with it) need the **Screen Recording** permission (System Settings › Privacy & Security): after turning it on, quit CortX and open it again, macOS only applies it then. The tools also show over an app in full screen, and when you close one, the app you were in gets the focus back. On Linux they need an X11 session (Wayland is not supported yet), and the picker, the ruler and the zoom are always frozen.

### Cursors (Windows)

**Pointers** changes what Windows shows for each of its 17 pointers.

- Click a **set** to choose it for all of them, and its variant: color, light or dark. **Apply** draws the pointers and gives them to Windows, for your account only; no administrator is needed. They stay after a restart, and with CortX closed.
- **Size** is for all of them, from 24 to 96 pixels; your screen's scale is added to it. It replaces the pointer size of Windows' accessibility settings.
- **One by one**: for each pointer, another set, another size, or a file of yours. **My previous one** leaves that pointer as it was before CortX.
- **Import files** or **a folder** brings in pointers you downloaded (`.cur`, `.ani`). What each is for is read in the pack's `.inf`, or from the names (`Link Select.cur`, `aero_busy.ani`…). They are copied in CortX's folder; the pack's installer is never run.
- **My previous pointers** puts back the ones you had before the first **Apply**.

**Rabbit and effects** draws around the pointer. The rabbit trails behind it, on the side it came from; go back over it to stroke it, click and it jumps, stop for a few seconds and it falls asleep. **Ribbon**, **Sparks**, **Waves** and **Elastic** can be on together, with the rabbit or without. **Elastic** bends the pointer itself: it stretches in fast moves, then springs back when it stops; for that time the companion draws it in place of Windows. When you aim slowly, it is the normal pointer.

They are drawn by a small program of its own, the companion: it starts with Windows, does not need CortX open, and CortX updates it. Windows still moves the pointer, so it is no slower. The page shows what the companion uses. It steps aside while an app fills the screen (you can turn that off), and is not drawn on the lock screen. Its icon near the clock has **Pause** and **Quit**; turning it off in CortX also takes it out of Windows' startup. Uninstalling CortX removes it too.

## The terminal dock

The dock is the terminal panel at the bottom of the main window. It holds the terminals of what you start from the app (services and scripts, unless you send them to the Terminal window) and the shells you open there.

- **Resize** it by dragging its top edge; **Minimize** collapses it to a thin bar (click the bar to bring it back).
- **New terminal** (the `+`) opens a shell in the project of the active tab, else the project selected in the sidebar, else your home folder.
- **Tabs**: each shows its type, its name, a spinner while a command runs, the detected ports of a service, and a result pill (ok or exit code) for a command that finished while you were looking elsewhere. Drag tabs to reorder them; drag a tab to the left or right edge of a pane to open a new pane side by side; drag the divider between panes to resize them.
- **Hide tab** (the eye on a tab) removes it from view without stopping the process; the **Hidden terminals** button brings it back.
- **Clear output**, **Stop service** / **Stop script** / **Kill shell** for the active tab, **Close all terminals** (asks first when commands still run).

The dock and the Terminal window are separate: each has its own terminals. Typing, copying and pasting work the same in both (see *Typing, copying and pasting*), and so does the agent prompt (`Ctrl+G`). The keyboard shortcuts of the shortcuts table, the agent view and the find bar belong to the Terminal window.

**Settings > Terminal > Theme & window > In the dock, the theme colours** decides how much of the terminal theme the dock wears: **Nothing** (the app's colours), **The terminals only**, or **The whole dock**.

## The Terminal app

The Terminal app is a separate window for real terminal work. Open it with **Terminal** in the main window's sidebar, or run `cortx terminal` from any shell (it starts CortX if needed). Its title bar holds:

- the **scope switcher** in the middle,
- **Other windows** (when more Terminal windows hold sessions),
- the **Agent mode** button, and in agent mode the agent counter and the grid controls,
- the **command palette** (`Ctrl+K`), **Terminal settings** (`Ctrl+,`) and **Open CortX** (brings the main window up).

### Windows and session restore

- Closing the Terminal window **only hides it**: its shells keep running, and it comes back as you left it.
- When CortX starts again, the Terminal window reopens with the same tabs and splits, each shell in the directory it was in, with the end of its previous output above a "restored session" rule. Nothing is re-run. Services and scripts show as ended with a **Restart** button. (**Settings > Terminal > Shell & sessions**: **Restore sessions on start**, **Restore scrollback**, **Lines replayed on start**.)
- When the last tab of the scope closes, a new shell opens right away.

### Detached windows

You can have several Terminal windows ("Terminal 2", "Terminal 3"…):

- drag a tab out of the window and drop it on the desktop, or use **Move to new window** in its menu,
- **Move to window** sends a tab to another existing Terminal window; dragging a tab onto another window works too.

Moving a tab never touches the shell: it is only drawn elsewhere. A detached window closes when its last tab leaves; closing it with its X closes its tabs too (asking first if a command runs). Opening the Terminal brings every window that still holds tabs back up, and **Other windows** in the first window's title bar lists them.

### Tabs and splits

- `Ctrl+Shift+T` opens a **new terminal** in the current scope, in the directory of the active pane.
- `Ctrl+Shift+D` **splits right**, `Ctrl+Shift+E` **splits down**. Drag a divider to resize; `Ctrl+Alt+arrows` move the focus between panes, `Ctrl+Alt+Shift+arrows` resize the active one, `Ctrl+Shift+Enter` maximizes it (and restores the layout).
- Each pane has floating buttons at its top right on hover: **Claude here, in GUI mode** (or **Continue in the GUI mode** when Claude runs there), **Split right**, **Split down**, **Maximize pane**, **Close**.
- `Ctrl+Shift+W` closes the active pane; the last pane closes the tab. `Ctrl+Shift+O` **reopens the last closed tab** (same project, title, colour and splits, with fresh shells in their last directories).
- `Ctrl+Tab` / `Ctrl+Shift+Tab` go to the next / previous tab; `Ctrl+1` to `Ctrl+8` go to that tab and `Ctrl+9` to the last one. While `Ctrl` is held, the tabs show their numbers.
- A split shows in the tab list as a group of its panes.
- When a service or script has ended, its pane says **Process ended** with its exit code, a **Restart** button and **Close**.

Right-click a tab (or click its menu) for:

- **Rename** (`Ctrl+Shift+R`, or double-click the tab), **Pin** / **Unpin**, **Duplicate tab**,
- **Open in Agents** when an agent session runs in it,
- **Shell integration here**: types the CortX integration into a shell started inside this one (ssh, docker, a plain `bash`); pick its shell (bash, zsh, fish, PowerShell). Only do it at a shell prompt. When CortX notices such a sub-shell, a banner offers the same.
- **Project**: which group of the rail the tab sits in. **Automatic** follows the shell's directory; picking a project (or **No project**) pins it there.
- **Move to new window**, **Move to window**,
- **Copy path** and **Open in Explorer** (the working directory),
- **Colour**: a tint for the tab,
- **Close**, **Close others** (pinned tabs stay), **Close all in** the tab's project.

Bulk closes (**Close others**, **Close all in…**) reach the tabs of the current scope in every Terminal window, and say so before they do.

### The sessions rail and scopes

By default the tabs live in the **sessions rail** on the left (or in a **tab strip** at the top: **Settings > Terminal > Tabs > Terminal window tabs**). `Ctrl+B` collapses or expands the rail.

- Tabs are grouped by **project**, with the tabs of no project under **No project**. Fold a group by its header (a folded header still shows when a tab inside needs you); drag a group header to reorder the groups; drag tabs to reorder them within a group. Pinned tabs come first.
- Right-click a tab › **Colour**: none, the palette (the theme's or CortX's), the colours you added, and **+** for any colour (kept among yours).
- Each tab shows its title and, depending on **Settings > Terminal > Tabs > What a tab shows**: the directory, the running command, the status (spinner, finished pill, runtime dot), the detected agent and what it is at, a colour bar, and its number.
- With **Tabs follow the working directory** on, `cd` into another project's folder moves the tab to that project's group (a tab you placed yourself stays).
- In the top strip, a middle-click closes a tab.

The **scope switcher** in the title bar decides which tabs the window shows:

- **Global**: every terminal,
- **Agents** (when an agent runs): only the sessions an agent runs in,
- one **project**: only its tabs. Projects with open tabs show as pills; the `…` menu has a search field (type, then `Enter` for the first match) and lists the **Active** projects (those with tabs, with their count), then the **Other projects**.

New terminals open in the scope's project; picking a project that has no tab yet opens a shell in it. Closing the last tab of a project's scope takes the window back to **Global**. `cortx terminal --project <name>` opens the window scoped to a project.

### The command palette

`Ctrl+K` (or `Ctrl+Shift+P`) opens the Terminal window's palette:

- **Terminal**: New terminal, Split right, Split down, Maximize pane / Restore layout, Find in terminal, Clear terminal, Rename tab, Duplicate tab, Copy path, Open in Explorer, Close pane, Reopen closed tab, Zoom in / out / reset, **Command history…**, Toggle sessions rail, **Agent mode (grid)**, **New agent**, **Claude here, in GUI mode (or back to the terminal)**, **Next agent that needs you**.
- **Tabs**: jump to any tab of the window.
- **Launch configurations**: **Save these tabs as a launch configuration…**, and **Run** each saved one.
- **Scope**: Global or any project.
- **Window**: **Open theme picker**, **Terminal settings…** (`Ctrl+,`), **Open CortX**.

Each entry shows its current shortcut.

### Typing, copying and pasting

The terminal is a real terminal (colours, progress bars, prompts and full-screen programs all work):

- **Copy on select** is on by default: a mouse selection (a drag, a double or triple click) goes to the clipboard as soon as you release the button — in the terminals and in the agent view's conversation (not in its composer). A click that only brings the window back copies nothing. `Ctrl+C` then stays the interrupt your programs (and Claude Code) need; `Ctrl+Shift+C` copies. With copy on select off, `Ctrl+C` over a selection copies.
- `Ctrl+V` or `Ctrl+Shift+V` pastes. **Right-click** copies the selection if there is one, otherwise pastes.
- Pasting an image with no text hands it to Claude Code (it reads the clipboard itself).
- **Drop files** on a pane: their paths are typed into that terminal, quoted when needed.
- `Shift+Enter` sends a new line (`ESC` + `Enter`, what Claude Code's `/terminal-setup` binds and a new line in zsh and fish). **Settings > Terminal > Keyboard & mouse** can make it send a plain `Enter`.
- On macOS, **⌥ as the Meta key** takes only the word keys (⌥B, ⌥F, ⌥D, ⌥V, ⌥⌫) by default, so `[ ] { } | @` stay typable on French, Swiss and other layouts.

### Links and file paths

- URLs and file paths that exist on disk (`src/main.rs:42:7`, `C:\dev\build.log`, `./scripts/build.ts`) are underlined on hover. **`Ctrl+click`** opens them: a URL in your browser, a web page (`.html`, `.htm`, `.svg`) as a page in your browser, a text file in your editor at the line the output pointed at, any other file with its default program, a folder in the file manager. **`Ctrl+Alt+click`** reveals the file in its folder instead.
- A plain click never opens anything: it places the caret and selects text.
- Hovering a link shows its target with **Open** and **Open folder** buttons (**Show a link's target on hover**); a web page also has **Code**, its source in your editor.

### Command blocks

With shell integration, each command and its output form a **block** (**Settings > Terminal > Blocks**):

- **Block layout** (default) turns each finished command into a block of the page, with real spacing, folds and native selection, like Warp. A full-screen program still gets the whole pane.
- **Overlay** draws blocks over the terminal, so no line moves: a divider at the top of each block, a coloured **gutter** bar per block (green or red by exit code), a light red tint on failed blocks, a plate behind each block (Terminal window only), the command **pinned at the top** while you scroll through its output (click it to go back), and a **jump to the end** button on long output.
- **Off** keeps plain scrollback.

What you can do with blocks:

- `Ctrl+↑` / `Ctrl+↓` jump from prompt to prompt and select that block; `Shift` with the same keys extends the selection.
- Scrolled up in a terminal (an agent's conversation in Claude Code's own interface, a long output), a round **↓** arrow at the bottom of the pane brings you back to the latest output.
- Click a gutter bar to select a block, double-click it to fold, `Shift+click` to extend, right-click for the menu.
- Hovering a block shows a small toolbar; its `⋯` opens the full menu: **Copy command**, **Copy output**, **Copy command and output** (`Ctrl+Shift+C` on a selected block), **Copy as Markdown**, **Run again**, **Put back at the prompt**, **Fold output** / **Unfold output**, **Select block**, **Scroll to top of block**, **Scroll to bottom of block**.

### Suggestions and completion

- **Ghost text**: while you type, CortX suggests the rest of the line from your command history, dimmed after the cursor. `→` accepts it, `Ctrl+→` accepts one word, `Esc` hides it until the next key. It also suggests what the last command's output told you to run (a `git push --set-upstream…`, a `claude --resume <id>`). It only shows when it is confident enough (**Suggest only when sure**: only when certain, balanced, or guess more often).
- **Completion menu**: `Ctrl+Space` (or `Tab`, set in **Settings > Terminal > Input & completion**) lists every candidate: history, subcommands and flags learned from a program's own `--help`, git branches, `package.json` scripts, file paths. `↑`/`↓` move, `Enter`/`Tab` accept, `Esc` closes.
- PowerShell's own prediction is turned off inside CortX so the two do not compete.

### The universal input editor

**Universal input editor** (beta, off by default; **Settings > Terminal > Input & completion > Input line**) lets you type commands in a CortX editor instead of the shell's own line editor:

- accents and dead keys behave, and a multi-line paste never runs by accident; the whole line goes to the shell at once on `Enter`,
- ghost text (`→`) and the completion menu (`Ctrl+Space`) work inside it,
- `Ctrl+R` opens the *command history* to pick a command, which replaces your line,
- `Cmd+A` on a Mac, `Ctrl+A` on Windows selects the command you typed (never the prompt): `Delete`, typing or a paste then replaces it. On Linux `Ctrl+A` stays the start of the line, as in the shell,
- with **Hand unknown keys back to the shell** on, `Tab`, `Ctrl+R`, `↑` and `↓` hand your line to the shell so its own completion and search still work.

It only appears at a prompt the shell announced: over `ssh`, inside a REPL or in a full-screen program the terminal behaves as usual. **Input line position** keeps the line you type pinned to the bottom of the pane (default) or following the output.

### Command history

Every command run in a CortX terminal is recorded with when, where, in which project, on which git branch, its exit code and how long it took. `Ctrl+Shift+H` (or **Command history…** in the palette) opens the history view:

- search (every word has to appear), filter by **project** and **directory**, **Failures only**, **Longer than** a number of seconds, **Clear** the filters,
- columns: Command, Directory, Project, Branch, Took, Exit, When,
- `↑`/`↓` move, `Enter` puts the command at the prompt, `Ctrl+Enter` runs it,
- each row has the block actions (copy, run again, put back at the prompt) plus **Copy directory** and **Open directory**.

From the universal input editor, `Ctrl+R` opens the same view in "pick" mode.

**Settings > Terminal > History** sets the file's **Size cap** (10 MB by default; past it the file keeps its most recent half) and **Mask secrets**: what looks like a token, a password or an API key is replaced with bullets before it is written (on by default). **Mask now…** runs the same filter once over the history already on disk; it cannot be undone.

### Find, clear and zoom

- `Ctrl+Shift+F` opens the **find bar** over the active pane: **Match case**, **Whole word**, **Regular expression**, `Enter` / `Shift+Enter` for the next / previous match, `Esc` to close.
- `Ctrl+Shift+L` clears the terminal.
- `Ctrl+=` / `Ctrl+-` / `Ctrl+0` zoom every terminal of the window in, out, or back. `Ctrl+mouse wheel` does the same. (In a pane in GUI mode, they zoom that conversation only.)

### Images in the terminal

Programs can draw images inline with the **Sixel**, **iTerm2** (`imgcat`) and **Kitty** graphics protocols. Kitty graphics can be turned off in **Settings > Terminal > Keyboard & mouse > What programs may do**, along with **Clipboard access (OSC 52)**: denied by default, **Write only** is enough for tmux and neovim.

### Notifications

CortX tells you when a command or an agent is worth your attention (**Settings > Notifications**):

- **Commands**: **Notify me when** never, **a command fails** (default), a command fails or takes long (**"Long" starts at** 10 seconds by default), or any command ends. **Never notify for these commands** lists programs to ignore (agents, editors and remote shells, whose exit code only says you closed them).
- **Agents**: when an agent **needs you** (a question, a plan to approve, a permission) and when it is **done** (its turn ended).
- **Delivery**: **Show it as** a toast inside CortX, a system notification, or both (default: a toast, plus a desktop notification when the window is in the background); **Only when out of sight** (nothing for the terminal or agent you are looking at); where agent toasts appear (top right by default); what **Toasts** are made of (Tinted, Blurred by default, Frosted or Solid, with their opacity and blur).
- **Bell**: when a program rings the bell, ignore it, **flash the pane** (default) or flash and beep.

An agent toast has an **Open** button that brings its terminal to the front. Tabs also show what happened: a spinner while a command runs, a result pill for a command that finished out of sight.

### Themes and appearance

The Terminal window wears its theme everywhere: title bar, rail, panes, with an optional wallpaper behind everything. Themes use **Warp's YAML format**, so Warp themes import as they are. Eight themes ship with CortX: Dark Modern (the dark default), Light Modern (the light default), Dracula, Gruvbox Dark, Halcyon Dark, Halcyon Light, Nord and Solarized Dark.

- **Open theme picker** (palette) or **Settings > Terminal > Theme & window > Choose theme…**: search, preview live, pick one for dark mode and one for light mode. **Import file…**, **Import folder…** (a whole Warp themes library), **Themes folder** (edit, rename or delete themes there; a `.yaml` dropped there shows up), **New theme…**.
- **Follow the app's light / dark mode**: off, the dark-mode theme is used all the time.
- **The theme studio** (**New theme…**, or edit a theme) builds a theme without touching YAML: start from **an image** or **the background colour** (five readings are offered: Dark, Light, Vivid, Muted, High contrast, each checked for contrast), then adjust the **core colours** (background, text, accent, cursor, selection), **light or dark**, the **wallpaper** (opacity, blur, fit) and the 16 **terminal colours**. Every colour is checked against what it sits on, and a legibility report names the problems.
  - **More colours**: the text under the cursor, the selected text, the selection when the pane is not focused, the scrollbar, panels and menus, the title bar and rail, borders, secondary text and the active tab. Left empty, each is worked out from the core colours.
  - **Window (suggested)**: the window opacity, backdrop effect, and title bar and rail material, opacity and blur the theme suggests. Each is optional, and none is imposed (see *Window look* below).
  - **Cursor and padding (suggested)**: the cursor shape, its blink, the cursor in an unfocused pane and the terminals' padding (with the **selection** colour above). Optional, one by one (see *Cursor and selection look* below).
  - The **wallpaper** also takes a dimming, an image size (Tile, Centre) and an area, each optional.
  - **Agent view (suggested)**: a material for any of the agent view's surfaces. Optional surface by surface, never imposed (see *Agent view look* in Settings > Agents).
- **Cursor and selection**: cursor shape (bar by default, block, underline), blink, the cursor in an unfocused pane (outline by default), padding, selection colour (empty: the theme's).
  - **Cursor and selection look**: a theme may suggest the cursor, the selection colour and the padding. It works like *Window look* below: **Theme's suggestions** (the default) applies what it suggests, locked, and your settings for the rest; **My settings** always uses yours (an empty selection colour then takes the theme's); **Use the theme's values** and **Edit the suggestions** as for the window. If you had chosen a selection colour before this choice existed, it starts on **My settings**, so your colour stays.
- **Terminal window**: what the **Window** is made of over the desktop — **Tinted** (the theme colour at an opacity, the desktop sharp behind), **Blurred** (the system's blur: Acrylic or Mica on Windows, Vibrancy on macOS) or **Solid** — and what the **Title bar and rail** are made of: Transparent, Tinted, Blurred (the default), Frosted or Solid, with the opacity and blur that material uses (see *Materials* below). **Interface size** is yours alone: no theme changes it.
  - **Window look**: a theme may *suggest* values for these. **Theme's suggestions** (the default) applies the ones it suggests, and your settings for the rest; **My settings** always uses yours. Switching asks first, listing each value that changes, from → to.
  - While the theme's suggestions apply, what it suggests is **locked** (its hint says so); what it does not suggest stays yours and editable. To change a suggested value for yourself, choose **My settings**: your own values are there, untouched. **Use the theme's values** (in My settings) copies the theme's suggestions into your settings, after listing what changes, with an undo.
  - **Edit the suggestions** (in Theme's suggestions) changes what the **theme** suggests: the controls unlock on a draft, **Save to the theme** writes it into the theme's file after listing what changes, **Cancel** drops it. Your own settings are never touched; the theme's file only ever changes from there.
- **Wallpaper**: opacity, blur, dimming and **Fit**: Cover, Contain, Stretch, Fit width, Fit height, Tile or Centre. For Tile and Centre, **Image size** sets the picture's size (100 % is its own size on this screen). **Area**: the whole window (default), or the panes only (the title bar and the rail keep the theme colour). **Wallpaper look** works like Window look: **Theme's suggestions** uses the theme's own wallpaper values (locked, with **Edit the suggestions** to change them in the theme's file), **My settings** yours (what you have not set takes the theme's). A theme may set every one of them: opacity, blur, fit, dimming, image size and area.
- **Video wallpaper**: a theme can play a video over its picture (which is its poster and its picture-picker preview). In the theme studio, under Wallpaper › **Video**: **Choose a video…** (MP4 or WebM; its path is kept relative to the themes folder or CortX's data folder when it is inside one, absolute otherwise; a frame becomes the poster when the theme has no picture), or paste a **YouTube link**: its thumbnail becomes the picture, and CortX **downloads** the video with **yt-dlp** (fetched once into its data folder, `tools/`; the picture in up to 1080p) — a badge at the bottom right shows how far. Only **one** YouTube video is kept: choosing a theme with another deletes it and downloads the new one. The wallpaper's opacity, blur, fit, dimming and area apply to the video as to a picture (Tile covers). It plays **muted**: **Video sound** (Settings › Terminal › Theme & window › Wallpaper) turns its sound on, with a volume — a YouTube video then downloads its sound too. It pauses while the window is hidden. YouTube videos need a JavaScript runtime for yt-dlp: Deno, or Node or Bun on your PATH.
- **Text** (**Settings > Terminal > Text**): font (pick the "Nerd Font Mono" build of a Nerd Font), size, line height, text and bold weight, letter spacing, ligatures, renderer (**Canvas** by default, **GPU**, **Browser**), minimum text contrast, screen reader support.

#### Theme files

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
  imageDim: 20               # 0–90 %, the wallpaper toned down in the theme colour
  imageScale: 100            # 5–400 %, the picture's size for tile and center
  imageArea: window          # window | content (the panes only)
  video:                     # a video as the wallpaper; background_image is its poster
    path: rain.mp4           # relative to the themes folder, then CortX's data folder; or absolute
    # youtube: https://www.youtube.com/watch?v=…   (instead of path: CortX downloads it)
  terminal:                  # suggestions for the cursor and padding (see Cursor and selection look)
    cursorStyle: bar         # block | underline | bar
    cursorBlink: true
    cursorInactiveStyle: outline   # outline | none | bar | block | underline
    padding: 8               # px, 0–48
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
    # also: bubble (your messages), code, table, panel (Activity and the workspace)
    # material: theme | clear | tint | blur | frosted | solid
```

- Colours are hex: `#rgb`, `#rrggbb`, or `#rrggbbaa` with an alpha (handy for `selection`, `border`, `tabActive`). Opacities are 0–100, blurs in px (at most 60 for a surface).
- `details` says which side the theme is on. Set it to match the background (`darker` for a dark one): it decides how far panels and cards are lifted towards white, so the wrong side paints pale cards under light text.
- `window`, `terminal`, `selection`, `tabs`, `agentView` and the wallpaper values (`background_image.opacity`, `blur`, `imageFit`, `imageDim`, `imageScale`, `imageArea`; the `video` comes with the theme) are **suggestions**: each user applies them or not (**Window look**, **Cursor and selection look**, **Tabs look**, **Agent view look**, **Wallpaper look**), and can change them from Settings with **Edit the suggestions**, and each part is optional. A theme that sets none leaves everyone's own settings.
- A file with a bad value is refused with a message naming it (`cortx.agentView.card.material must be …`); the theme studio and the picker's legibility report check the contrast.

### Launch configurations

A **launch configuration** opens a set of terminals in one go: tabs, splits, a directory and an optional command for each (typed into its shell, so your profile and aliases apply).

- **Save these tabs as a launch configuration…** (Terminal palette) captures the current scope's tabs.
- **Settings > Terminal > Launch configurations** lists them with **Run**, **Edit**, **Duplicate** and **Delete**, and **New configuration**. The editor has a **Form** (name, project or Global, **Opens in** the Terminal window or the dock, tabs with a title, a split direction, and terminals with a directory and a command) and a **YAML** tab for nested splits.
- Run one from the project page (**Open a dev session**), the Terminal palette, the main palette, or `cortx terminal --layout <name>`.
- **Settings > Terminal > Shell & sessions > Dev sessions open in** sets where they open by default (the Terminal window); one configuration can pick its own target.

Launch configurations are stored as YAML in CortX's data folder and included in the git backup.

### Agent mode (the grid)

**Agent mode** shows the agents of the scope as live tiles — every tab Claude Code (or Codex) runs in, in the terminal or in GUI mode; the other shells stay in the rail — to keep an eye on several agents at once. Toggle it with the robot button in the title bar or `Ctrl+Shift+G`.

- Tiles are the real terminals, with no background of their own (the wallpaper shows through): output keeps streaming. With **Type into grid tiles** on (default), you can type into a tile; click its header to open it full size. A bar above an opened tile (or `Ctrl+Shift+G`) goes back to the grid.
- The **counter** in the title bar ("2 need you · 1 done") opens the **inbox**: the agents **waiting for you** first, then those that finished and you have not looked at, then those working. Click one to open it. `Ctrl+Shift+J` jumps to the next agent that needs you, from anywhere in the window.
- The **grid view** menu: **Sort** (rail order, needs you first, latest activity first), **Filter** (hide idle agents), **Tile header** (project, what it is doing, git branch, model, your last prompt, its last reply) and **Group by project**. Pick a project in the scope switcher for that project's grid.
- **Settings > Agents > Grid**: **Hide the rail in agent mode**, **Tiles keep the session's size** (a terminal tile shows its session scaled down, so the grid never resizes it; a GUI tile is shown at its own size, as a conversation reflows to any width), **Tile text size** (Whole page, Small, Readable, Large).

## Claude Code in the terminal

CortX detects **Claude Code** and **Codex** running in any of its terminals. The tab then shows the agent's icon, its session title and its state dot:

- **working**: pulsing while the agent is busy,
- **needs you**: a calling ring (a question, a plan to approve, a permission prompt),
- **done, not seen**: solid once its turn ended, until you look at it,
- **idle**: a ring, finished and seen, waiting for your next prompt.

When the turn is over but the agent left work running in the background (a sub-agent, a background command), a thin ring turns around its dot, whatever its state; the dot's tooltip says how many tasks and which. The agent is still waiting for you: the ring only says it is not entirely idle.

These colours are only used by agents; change them in **Settings > Agents > Dot colours**.

### New agent

`Ctrl+Shift+A` (**New agent** in the palette) opens a new terminal in the current scope and starts an agent there:

- in **TUI mode** (default), CortX types the command of **Settings > Agents > New agent > TUI mode runs** (`claude` by default, or an alias such as `cc`, or `codex`) once the shell shows its prompt;
- in **GUI mode** (**Opens in: GUI**), the pane opens directly as a conversation view.

### TUI and GUI modes

A pane running Claude Code can be in one of two modes:

- **TUI mode**: Claude Code's own terminal interface, exactly as in any terminal.
- **GUI mode**: a conversation view in the style of the Claude desktop app. CortX runs Claude Code itself, in the session's folder, and speaks to it over its stream-json protocol (the way the Agent SDK does). The pane's shell stays underneath, unused.

**Switch** with `Ctrl+Shift+M`, the pane's **Continue in the GUI mode** button, or the **Terminal** button of the GUI header. The session is the same: CortX quits Claude Code in one mode (in the TUI, the way you would, with `Ctrl+C` twice) and resumes the session in the other with `--resume`. If Claude is in the middle of a turn, CortX asks before interrupting it.

In a pane where no agent runs, `Ctrl+Shift+M` (or **Claude here, in GUI mode**) starts a new Claude session in GUI mode, in the shell's directory. Only Claude Code has a GUI mode; Codex runs in its TUI.

### The agent prompt (Ctrl+G)

While an agent runs in its TUI (Claude Code or Codex), `Ctrl+G` opens the **agent prompt**: a real text field over the agent's last rows, in the dock as in the Terminal window. What you write is handed to the agent as if you had typed it in its own input and pressed `Enter`, so the agent's own input stays usable as before.

- `Enter` sends, `Shift+Enter` adds a line, `Esc` goes back to the terminal.
- `↑` / `↓` on an empty field walk the prompts you already sent to this agent.
- **Images**: paste or drop them; they sit in the text as `[Image #N]` markers, the way Claude Code shows them, and are sent in place. **Other files** go in as paths. The paperclip attaches files or images.
- Right after a send, `Esc` goes to the agent (it stops it) and a prompt still queued comes back into the field.
- The **status bar under the terminal** names the agent, says what it is doing and shows a draft waiting to be sent; click it to open the prompt.

In a pane in GUI mode, `Ctrl+G` focuses the composer instead. **Settings > Agents > Agent prompt** turns the prompt and its status bar on or off and sets what its **Bubble** is made of (Tinted, Blurred by default, Frosted or Solid, its colour, opacity and blur).

## The GUI mode

The GUI mode is a conversation view of a Claude Code session: your messages in bubbles on the right, Claude's answers as text across the column, its tool calls folded into quiet step rows ("Read 3 files, ran a command") that open on a click, with commands, outputs and diffs. An empty conversation shows "What are we building?" and the folder Claude works in.

It uses the same `claude` program as the terminal, signed in with your account: see the *FAQ*.

**MCP Apps**: an MCP tool that brings its own interface (a chart, a form, a map…) shows it under its step, in a sandboxed frame (no access to CortX; no network but what the app declares). When the app wants to run one of its tools or open a link, CortX asks you first; a message it wants to send goes into the composer for you to send or not. In a resumed conversation, **Show … app** loads it (this starts the session).

**Export**: the view options (the sliders button of the header) **Copy as Markdown** or **Save as Markdown…** the conversation — your prompts and the answers in full, each step in one line.

**Reply to a passage**: select words in the conversation — Claude's answer or one of your own messages — and click **Reply** over them. The passage goes into the composer, in full, as a quote (`> …` lines, tinted) where your caret is; what you type below answers it. Quote several passages in one message to answer each in turn. Claude reads the quote as part of your message, and your bubble shows it set apart above your words. Tables, code blocks and inline code are quoted as Markdown: a row or a few cells come under the table's header row (one cell is just its text), a code block keeps its fences and language (a few words of one line become inline code). Selecting still copies the text, as before. An image — yours, or one Claude read or made — has its own **Reply**, on its thumbnail and in the viewer: it is attached to your message and quoted at the caret (`> [Image #N]`).

**Find** (`Ctrl+F`, as in a terminal): a bar over the conversation highlights every match and the current one; `Enter` / `Shift+Enter` go through them, `Esc` closes.

**Paths and links** work as in the terminal: they show in the theme's link colour (a path once it is found on disk); hover a file path that exists (in an answer, inline code, a code block, a step), a URL or a markdown link, and a panel shows its target with **Open** and **Open folder** (a path; a web page opens in your browser, and **Code** opens its source), or **Open** and **Copy** (a URL). **`Ctrl+click`** opens it, **`Ctrl+Alt+click`** reveals a file in its folder; a plain click on a markdown link to a file opens it too. Relative paths are read from the agent's folder, and `file.ts:42` opens the editor at that line.

### The header

From left to right:

- **Claude**, the model, and a dot for the agent's state (starting, working, ready), plus a badge when the session is in **Plan mode** or **Accept edits**,
- **View options**: **Zoom** for this pane, **Width** (narrow, wide, full), **Line spacing** (compact, normal, relaxed) and **Permissions** (the session's permission mode),
- the gauge: show or hide the **status bar** under the composer,
- **Activity**: show or hide the activity panel (the session's facts),
- **Workspace**: show or hide the workspace (changes, files, side chat, background tasks, sub-agents…),
- **Terminal**: continue this session in the terminal (TUI mode),
- then the pane's own buttons: **Split right**, **Split down**, **Maximize pane**, **Close**.

### The composer

Write at the bottom and press `Enter` to send; `Shift+Enter` adds a line.

- **Images and files**: paste an image, drop files on the view, or use the paperclip. Images are sent as images, other files as paths. Attachments show as chips you can remove.
- `↑` / `↓` on an empty composer walk the prompts you already sent.
- **Autocorrect** (the system's) is off by default; turn it on in **Settings > Agents > Agent view**.

### Slash commands

Type `/` at the start of the composer for the list of commands, with what each does: first the view's own panels, then every command Claude Code announces (built-ins, skills, plugins, your own commands). `↑`/`↓` move, `Tab` or `Enter` picks. A command sent runs as in the terminal (`/compact`, `/init`, `/review`…).

The commands that are an interactive screen in the TUI open a **panel** of the view over the composer instead (`Esc` closes it). The lists (skills, plugins, connectors, sub-agents, permissions, hooks) read like the terminal's menus: a **search** field first (type right away; `Esc` clears it), filters by state and by **scope** — **user** (yours, everywhere), **project** (shared with git), **local** (yours, this project), **plugin**, **claude.ai** (synced from your account), **managed** (your organization), **built-in** —, one line per item with its switch, its details a click away:

- `/mcp`: the connectors (MCP servers) by scope, with their state (connected, failed, needs you to sign in, off) and the error when there is one; a switch turns one on or off, **Reconnect** at the end of its line; **Need attention** lists the ones that failed.
- `/model`: choose the model of this session.
- `/effort`: how hard Claude thinks, from low to max.
- `/context`: what fills the context window, by category, with the total.
- `/skills`: Claude Code's own skills menu: every skill by where it comes from, what its listing costs in tokens, and its state. The switch turns it on or off; in its details, **Name only** (Claude sees only its name) and **Only when you type it** (Claude does not use it by itself). Saved for you in this project (`.claude/settings.local.json`), as the terminal's `/skills` does; a plugin's skills are turned on or off with the plugin (a padlock says why). Double click, `Enter` or the arrow inserts it.
- `/plugins`: **Installed** — every plugin by scope (user, project, local, claude.ai, built-in), on or off with its switch, its version and folder; **Update** and **Uninstall** in its details. **Discover** — what your marketplaces offer, to **Install** for you everywhere (user), for the project (shared) or for you in this project (local). Changes go through `claude plugin`, as in the terminal, and the session reloads its plugins at once.
- `/agents`: the sub-agents Claude can start, yours, the plugins' and the built-in ones; double click or the arrow inserts "Use the … agent to".
- `/usage` and `/cost`: what this session cost and your plan's usage. On a Claude plan the cost is what the same usage would cost on the API: it is not billed.
- `/memory`: the `CLAUDE.md` files Claude reads (yours, the project's, the project's local one), with a preview; **Open** or **Create** each in your editor, and **Ask Claude to remember something…**.
- `/permissions`: the permission rules (allowed, asks first, denied, with a search and filters) and where each comes from, plus the other folders Claude may work in. Rules are edited in the settings files, which the panel opens.
- `/hooks`: the hooks that run, by event, with a search.
- `/config`: the settings this session runs with, and the files to change the rest.
- `/fast`: turn fast mode on or off (faster answers from the same model).
- `/btw`: a side chat (see below). `/btw <question>` opens it with that question.
- `/rc` or `/remote-control`: **Remote Control**, as in Claude Code — this session can be continued from claude.ai/code or the Claude app on your phone. The command turns it on and the panel shows the session's link and a QR code to scan, with **Open**, **Copy link** and **Turn off**; `/rc <name>` names the session there. A **Remote** chip in the status bar says it is on (click it for the panel). It lasts as long as the pane's agent runs, and needs Claude Code signed in with a Claude account.
- `/resume`: the earlier conversations of this folder, the latest first; type to search them (`/resume <words>` opens the list already searched), `↑`/`↓` and `Enter` or a click to resume one in this pane. The conversation you leave stays in the history. `Tab` or **All projects** lists every folder's: one of another folder opens in a new tab, in its folder, and one already open in CortX is brought into view rather than run twice.
- `/login`, `/logout` and `/status`: the **Account** panel — what Claude Code is signed in with (method, organization, email) and what this session runs with (version, session, folder, model, permission mode). **Sign in** (Claude account, Anthropic Console or SSO) runs Claude Code's own sign-in in the pane's terminal — your browser opens; once you are signed in the conversation opens again there, and the pane's mode button brings it back to this view. **Sign out** signs Claude Code out (asked first). An agent keeps the sign-in it started with: **Restart the agent** after a change.
- `/help`: every command with what it does, searchable; one chosen goes in the composer.
- `/rewind` (or `/checkpoint`): your messages, the latest first, each with the three ways back (conversation, code, both) — the same as under each message.

Some of Claude Code's commands do not run when a program drives it (it answers "isn't available in this environment"): the view does them itself, marked **CortX** in the list:

- `/export`: save the conversation as Markdown. `/copy [n]`: copy Claude's last answer (or the nth latest). `/plan [what]`: plan mode, and what follows is sent. `/add-dir <folder>`: Claude may work in that folder too (no folder: a picker; the agent restarts on the same conversation). `/tasks`, `/bashes`, `/todos`: the background work, in the workspace's **Background tasks** tab. `/exit`, `/quit`: leave the conversation view. `/release-notes`: what is new in Claude Code. `/feedback`, `/bug`: report to Claude Code.

The screens only Claude Code's terminal has (`/theme`, `/vim`, `/statusline`, `/terminal-setup`, `/keybindings`, `/ide`, `/doctor`, `/privacy-settings`, `/upgrade`, `/sandbox`, `/install-github-app`…, marked **terminal**): the pane switches to Claude Code's terminal on this same conversation and the command is typed there; the pane's mode button brings it back to this view. A command Claude Code still refuses in the view gets a button under its answer that does the same.

### Mentions and shell commands

- `@` lists **files** and **folders** (Claude Code's own fuzzy search) and **sub-agents** (`@agent-<name>`). `↑`/`↓` move, `Tab` or `Enter` inserts. A folder keeps completing.
- `!` at the start runs a **shell command** in the session's folder (`!ls`, `!git status`): the command and its output go into the conversation without starting a turn, and Claude reads them with your next message.

### Queued messages, send now, stop

- While Claude works, `Enter` **queues** your message: Claude takes it after its current step. A queued message shows as **Queued** with two buttons: **Send now** (`Ctrl+Enter`) and **take it back** to edit (`↑` on an empty composer takes the queue back too).
- `Ctrl+Enter` in the composer sends at once, making room for the prompt instead of queueing it.
- **Stop** (the square button, or `Esc`) interrupts the turn. A prompt stopped before Claude answered anything comes back to the composer and leaves the conversation; once Claude answered, the answer stays, marked as interrupted.

### Copy, edit and rewind

Hover one of your prompts for its time and buttons:

- **Copy** the prompt.
- **Edit**: the prompt becomes editable in place (`Enter` sends, `Shift+Enter` new line, `Esc` cancels). The conversation goes back to before it and the new text is sent.
- **Rewind** to before this prompt:
  - **Rewind the conversation**: back to before the prompt, which returns to the composer. The session branches off there; the original stays as it was.
  - **Restore the code**: the files go back to their state before the prompt, from Claude Code's checkpoint.
  - **Rewind both**.

Rewinding during a turn asks first, since it stops it. Each answer of Claude also has a **Copy** button.

### Suggested next prompt

After a turn, Claude Code may guess what you will ask next: it shows greyed in the empty composer, and **Tab** takes it into the field (edit it or send it). There is none on the first turn, in plan mode, or near your plan's usage limit. Turn it off in **Settings > Agents > Suggest the next prompt** (for agents started afterwards).

### Pasted images

Paste an image into the composer and it goes in as **`[Image #1]`** where the cursor is, as in Claude Code's terminal: Claude gets the image at that place in your message, so you can write around it ("compare [Image #1] with [Image #2]"). It shows in the text as a pill, **Image #1**, which goes as one piece (`Backspace` erases it whole, the arrows step over it); erasing it drops the image. Hover the pill to see the picture larger, click it to open it in the viewer. Images you drop or pick with the paperclip go after your text. Once sent, your message shows the pill where the image was, the same way (hover, click), and the thumbnails above it carry their numbers; images dropped or picked are thumbnails only.

Typing or pasting in the view while no field has the focus (after a click in the conversation, say) goes into the composer, at its caret: text, and images too, as above.

### Long tables and code

A table taller than about 300 px, or a code block taller than 400 px, scrolls inside its box. When an answer has one, a **Show in full** button under it shows them whole; **Collapse** puts the boxes back. The full-screen button of a table (or a diagram) still opens it over the whole window.

### Ctrl+C twice: back to the terminal

As in Claude Code's terminal, **`Ctrl+C`** stops the turn under way (or clears the composer when Claude is idle), and a second **`Ctrl+C`** within a second quits: the GUI agent stops and the pane shows its shell again (the session stays in the history, to resume later). With text selected, `Ctrl+C` copies it instead. It works from anywhere in the view — the composer, or after a click in the conversation.

### The status bar

The line under the composer (on by default) shows, each as a control:

- **Context used**: a ring; click for the `/context` panel,
- **Model** and **Effort**: menus to change them,
- **Permission mode**: **Ask permissions**, **Accept edits**, **Plan mode**, **Bypass permissions**,
- **Plan usage this week** and **Plan usage, 5 hours**: how much of your Claude plan's weekly and 5-hour limits you used (off by default; hover for when the window resets, click for the usage panel). Shown only with a Claude plan, not with an API key,
- **Cost (API equivalent)**: click for the usage panel,
- **Git branch**.

The last button chooses what shows. By default: context, model, effort and permission mode. The same choice is in **Settings > Agents > Agent view**.

### Permissions, questions, plans and workflows

When Claude needs you, a card appears above the composer (and the composer waits: "Answer Claude above first…"):

- **Permission**: what Claude wants to run or change, with a preview (the command, the diff). **Deny**, **Always allow** (when Claude Code offers a rule), **Allow once**.
- **Question**: Claude's question with its options; pick one (or several), or type **Something else…**; **Skip** or **Submit**.
- **Plan** (plan mode): the plan to read, then **Keep planning** (with what to change), **Approve, ask before edits**, or **Approve, auto-accept edits**.
- **Workflow**: "Run the workflow …?" with a warning that a workflow runs several agents at once and can use a large share of your usage; **Deny**, **Always**, **Once**.

### Activity and workspace

Two things can sit beside the conversation, as in the Claude desktop app: a narrow **activity panel**, to glance at, and a wide **workspace**, to work in.

**Activity** shows the session's facts, in foldable sections: **Environment** (model, mode, folder, branch, Claude Code version, account, session id), **Context**, **Plan usage** (this week, the last 5 hours and a model's own weekly limit, each with when it resets), **Tasks**, **Background tasks**, **Sub-agents** (a click opens one's conversation), **Background** commands, **Documents** Claude wrote (a click reads it in the **Files** tab; PDF and Office files open in their app), or show it in its folder, **Changes** (**Review in the workspace** opens the diff), **Images**, **Sources** (web pages) and **Connectors**. In a wide pane it is a column beside the conversation; in a narrow pane, or while the workspace is open, it is a card over the view (`Esc` or a click outside closes it).

**Workspace** opens a wide area with tabs. Its **+** (or `Ctrl+Shift+K` from anywhere in the view, then a letter) opens:

- **Changes** (`D`): what the folder changed since the last commit, file by file, as a diff. Click the `+` on a line to **comment** on it; **Send N comments to Claude** sends them as one review (**Discard** drops them). Then **Commit…** (write a message and **Commit all** with `Ctrl+Enter`, or **Let Claude write it**), **Push**, and **Create PR** (Claude commits what is left, pushes the branch and opens the pull request with `gh`).
- **Files** (`F`): the project's tree (as git sees it: ignored files stay out), with a **filter**; the file you pick is read beside it: code as an editor shows it (line numbers, highlighted, **Wrap long lines** on or off), Markdown **Rendered** or as **Source**, images shown; its bar copies the contents or the path, shows it in its folder, or opens it in your **Editor**. The **@** on a file mentions it in your message. A path in the conversation opens here too: its link panel has **Show in Files**.
- **Side chat** (`B`): see below.
- **New agent** (`A`): an agent you start yourself, see below.
- **Background tasks** (`T`): every task of the session, finished ones included, each opening on its detail.
- **Plan** (`P`): the plan Claude proposed last, to read beside the work.
- **Preview** (`W`): a web page in the pane, typically the dev server Claude started (its address shows up on its own). Type an address, **Reload**, or **Open in the browser**. The page shows at 100 %, whatever the agent view's own size. Its width: **Fit the pane** (laid out at the pane's width, as a browser window that size), **Desktop** (1280 px, scaled down to the pane), **Tablet** (768 px) or **Phone** (390 px); **−** / **+** zoom it (a click on the percentage goes back to 100 %). Zoomed out, a page made for a wide screen fits a narrow pane.

A **sub-agent**'s conversation opens as a tab of its own, so several can stay open. Drag the workspace's left edge to resize it (double-click: its default width; the width is kept for every pane); **Fill the view** gives it the whole pane, and its last button hides it — its tabs stay, and the header's **Workspace** button shows how many. In a narrow pane it opens over the conversation.

### Background tasks and the task list

- **Background tasks** (sub-agents, background commands, workflows) show as chips over the composer while they run, with their time, their tokens and a **Stop**. Click one to see what it is doing: a sub-agent's prompt and progress, a command's latest output. A task the turn is waiting on can be **moved to the background** (the turn goes on; `Ctrl+B` in the terminal does the same). The workspace's **Background tasks** tab lists them all, finished ones included.
- **Task list**: when Claude keeps a to-do list, it is pinned over the composer while Claude works through it: how far along it is, what it is doing now, five rows at a time; it folds to one line. **Settings > Agents > New agent > Task list in GUI mode** gives Claude these tools (on by default; recent Claude Code versions no longer offer them on their own).

### Claude in Chrome

When Claude uses your browser (Claude in Chrome), its calls of an answer are gathered under one line: **Used Claude in Chrome**, how many actions and how long. Under it, a card shows the site, "Chrome on your computer", the latest screenshot (click to open it) and the others beside it. Click the line to see every call as a row in words, a **batch** ("Batch · 3 actions") with what it did, each row's screenshot at its end, and what Claude wrote between them; click a row for its details (the address, the text typed, what came back). While Claude works in the browser, the line says what it is doing.

In the agent view, Claude in Chrome is on when Claude Code turns it on by default (its own `/chrome` › Enabled by default, in the terminal) — Claude Code itself only does so in its terminal, so CortX starts the agent with it. **`/chrome`** shows whether it is on for this conversation and whether the extension is connected (**Reconnect**), and turns it on or off for this conversation: the agent restarts on the same conversation, which goes on where it was.

### Sub-agents and side chats

- Click a **sub-agent** step or row to open its own conversation in a tab of the workspace, beside the main one: its **task** and every **message from the main agent** as cards, what it read and ran, and its **report** (its final words) as a card of its own. It refreshes while the sub-agent works (its tab spins). Several can stay open, one tab each.
- In the main conversation, a **message to a sub-agent** (the step "Messaged …") opens on what was said, and a **sub-agent's report** comes as a card of its own — "Report from a sub-agent", folded when long — never as a message of yours. Both lead to the sub-agent's conversation.
- **Write to a sub-agent** from the field under its conversation: it reads your message at its next step, and one that is over goes back to work on it. Your messages show on the right, as in the main conversation; **Stop** stops the sub-agent, not Claude. Files and images go as paths. If your version of Claude Code refuses the message, **Have Claude pass it on** asks Claude to send it instead.
- **New agent** (the workspace's **+**, then `A`) starts an agent of your own beside the conversation: give it a task and go on with Claude meanwhile. Before its first message, choose what it starts from (**A blank page**, or a copy of **This conversation**) and, once Claude has started, which of Claude Code's agents it runs as. It works in the same folder, asks its permissions in its own tab, and you can go on talking to it. **Bring to the conversation** puts its answer in the main composer, for you to send to Claude. While its tab is hidden, a chip over the composer says whether it works, waits for you or answered. Each one is a Claude Code session of its own: closing its tab stops it, its conversation stays in the history.
- A **message from another Claude session** (two sessions can write to each other) shows as one small line above the answer it gets: the session's name and the start of the message. Click it to read it whole. A message this session sends to another one shows the same way, “To …”.
- A **side chat** (`/btw`, or the workspace's **+** › **Side chat**) asks something beside the work: it is answered by a copy of the conversation so far, and what you ask there stays out of the main conversation and its context. It opens as a tab of the workspace, beside the conversation, with the same conversation and composer as the agent view (hiding the workspace, or another tab, keeps it; closing its tab does too — it comes back as it was). There is one per pane, kept while the pane lives; **New** starts it again from the conversation as it is now.

### Images and zoom

- Images in the conversation (yours, and those in Claude's answers) show small; click one to open it full size: zoom with the wheel or the buttons, drag to move, `←`/`→` between the images of the same message, **Fit** (`0`). Click beside the image to close it, or near the left or right edge to go to the previous or next image when there is one; `Esc` closes too.
- Links in Claude's answers open in your browser.
- A file named in an answer (`src/main.py`, `package.json`, a link to a file) shows as a file chip, its small logo before its name — Python, JSON, Rust, React… as editors show them; the **Files** tab shows them too. A name alone (`service.yaml`) is a link when exactly one file fits it: one the conversation read or wrote, else one of the project's; two candidates, and it stays text. Off in **Settings > Agents > Agent view > File logos in answers**.
- `Ctrl+=` / `Ctrl+-` / `Ctrl+0` and `Ctrl+mouse wheel` zoom this conversation only (also in **View options**). The zoom is remembered per pane.
- Its base size is **Settings > Agents > Agent view > Size**, for every pane; the zoom is a quick adjustment on top, and `Ctrl+0` brings it back to that size.

### Errors

If Claude Code stops, the view says **Claude Code stopped** with its error output and a **Start again** button. If a turn ends with an error, the message shows under the conversation.

### Settings of the GUI mode

**Settings > Agents** holds everything about agents in the terminal:

- **New agent**: **Opens in** (Terminal (TUI) or GUI), **TUI mode runs** (the command typed in a new terminal), **GUI mode runs** (the command CortX starts with the stream-json flags, `claude` by default), **GUI agents start in** (the permission mode: **As the command says**, **Ask**, **Accept edits**, **Plan**, **Bypass permissions**; one session can change it from its view options), **Task list in GUI mode**.
- **Agent view**: **Background** (the terminal's theme, wallpaper and opacity, or the app's), **Font** (interface or terminal), **Size** (the whole view, 80–150 %, whatever the interface's size; the pane's zoom comes on top), **Width**, **Line spacing**, **Autocorrect when writing to an agent**, **File logos in answers**, **Status bar under the composer** and what it shows.
- **Agent view surfaces**: what each surface is made of (your messages, code, tables, cards, the composer, the side panels: Activity and the workspace, also when they float over the conversation), each in its own card with a preview: **Default** (CortX's own look for it, in the theme's colours), **Transparent**, **Tinted**, **Blurred**, **Frosted** or **Solid**, plus its colour, opacity and blur where the material uses them (see *Materials* below).
  - **Agent view look**: a theme may suggest a material for some surfaces. **Theme's suggestions** (the default) applies them to those surfaces, your settings to the others; **My settings** always uses yours. Separate from the window look; switching asks first, listing what changes. A surface the theme styles says **from the theme · locked** while they apply; the others stay yours and editable. To change a styled one for yourself, choose **My settings**: your own values are there, untouched. **Use the theme's values** (in My settings) copies the suggestions into your settings and **All to default** puts every surface back to **Default**, both with an undo. **Edit the suggestions** (in Theme's suggestions) edits what the theme suggests, on a draft saved into its file with **Save to the theme**.

### Materials

One model for every see-through surface (the agent view's, the Terminal window's title bar and rail):

| Material | Background | What is behind |
| --- | --- | --- |
| **Default** | CortX's own, in the theme's colours | as CortX draws it |
| **Transparent** | none | shows as it is |
| **Tinted** | the colour at the opacity | shows, sharp |
| **Blurred** | the colour at the opacity | shows, blurred |
| **Frosted** | the colour at the opacity, lifted towards white | blurred more, colours brightened, a light edge on top |
| **Solid** | the colour, opaque | hidden |

The opacity only counts for Tinted, Blurred and Frosted, the blur only for Blurred and Frosted: the settings show only those. A blur only shows where something is behind the surface (a wallpaper, a see-through window, the conversation scrolling under the composer); over a plain background Blurred and Frosted look like Tinted.
- **Voice (experimental)**, dictation off by default:
  - **Dictation**: **Off**, **Web** (the window's speech recognition: Apple's on macOS, which asks for the microphone and speech recognition the first time; Microsoft's online service on Windows, which often fails inside an app) or **Built-in** (the system's own dictation, typing into the composer with its own panel: macOS dictation — turn it on in System Settings › Keyboard › Dictation — or Windows voice typing, Win+H, which needs Settings › Privacy & security › Speech › Online speech recognition), **Local realtime** or **Local offline** (below). A microphone button then sits beside the paperclip in the agent view's composer: what you say is written in the text, at the caret (after the text when the field had no caret, in place of a selection); the phrase being heard shows there and updates until it is finished. The microphone again stops. **Enter while it listens** stops the microphone and sends the prompt once the text is final: written out (local modes), tidied up by Claude when that is on, its dictated passages marked as ever; the status line says so meanwhile. At its full height, the field scrolls with the words as they are written. **Language**: Français (default) or English — the web dictation listens for one language at a time; the built-in one follows the system's.
  - **Local realtime** and **Local offline** dictation: a model on this machine, free, offline and without a limit. A **realtime** model is built for streaming and writes out what you say as it comes, half a second to two seconds behind depending on the model: with **Local realtime**, its text is the text (when the microphone stops, it writes out the last words). An **offline** model writes out a recording once it is whole, and writes it best: with **Local offline**, it writes out what you said when you stop — the whole of it at once when the model can take it (Parakeet in pieces of 20 seconds at most, cut at pauses) — and its text takes the place of a **preview** that shows what you say meanwhile, dimmed and dotted-underlined at the caret. **Preview while you speak**: **Web** (default: the window's speech recognition, only for show — on Windows Microsoft's online service, which may fail inside an app, and the dictation goes on without it), **Realtime model** (a realtime model of yours, chosen under **Preview model**: everything stays on this machine) or **Off**. **Write phrases out at long pauses** (on by default): each time you pause for a second, the offline model writes out the phrase before it in place of its preview, so only the last one is left when you stop ("Writing out what you said…" meanwhile); off, all of it is written out when you stop. Move the caret while dictating and what was said so far stays where it was, as it showed; the rest goes to the new place. **Model** lists the mode's models, from light (under 600 MB) to heavy (over 2 GB): first the recommended ones and those you have, and all of them with **See all … models**. Each shows its download size, the memory it takes once loaded (the measured figure once it is), its languages and the share of wrong words in our tests. Hover its **?** to know what it is good at and see its figures, in French and in English: those its authors publish, and those we measured (with your words, on technical terms, its speed or its delay). A model that does both, as Fluid Speech Pro, is in both modes. **Download** it (a progress bar, **Cancel**; an interrupted download resumes), choose it with its round button, delete it with the bin. Recommended, realtime: **Confucius4-R2T2** (2.5 GB, about a second behind, takes your words as a hint), **Fluid Speech Pro** (920 MB, the fewest mistakes, two seconds behind) and **Kroko** (156 MB, without a graphics card, in French). Recommended, offline: **Whisper Large v3 compact** (1.2 GB, the most accurate with your words) and its **compact Turbo** version (574 MB), **Cohere Transcribe 2.0** (2.4 GB, the most accurate without a list of words), **Fluid Speech Pro**, and **Cohere Transcribe 2.0 Nano** (528 MB) without a graphics card. Some models need one more program, downloaded with the first of them: **ONNX Runtime** (20 to 35 MB) for Parakeet V3 and Nemotron 3.5 Streaming, **audio.cpp** (50 to 80 MB, the one of the natural voices) for Fluid Speech, R2T2, Kroko, CrisperWhisper and VibeVoice. **Runs on**: **Automatic** (the graphics card when there is a way to it — DirectML or Vulkan on Windows, Core ML or Metal on macOS — else the processor, and the processor again if the card fails), **GPU** or **CPU**; the line under it says which models are in memory, where, and what they take, with **Load now** / **Unload**. **Free the memory after**: the models leave memory after that long without a dictation (10 minutes by default; **Never**). **Words to correct**: put right after each dictation (`cortex` → `CortX`), whole words in any case. **Your words**: the names and terms you say, one per line (Zorg, CortX…); with the corrected words, they are given as a hint to the models that take a list (Whisper, R2T2, VibeVoice), and to Claude when it tidies the dictation up. More models: add them to your catalog file (`cortx voice models path`) or with `cortx voice models add` — `cortx docs` gives the format.
  - **Tidy up with Claude** (all modes but Built-in, off by default): when a dictation is over, Claude puts it right — punctuation, misheard words, hesitations, what you took back, numbers and file names as written — without rewriting it. A second or two, the dictated text dimmed and "Claude is tidying it up…" meanwhile; if you edit that text before it is back, your edit stays (Claude's version is in its versions). With Local offline, **Give Claude the preview** (on by default) sends along the words the preview heard that the model wrote differently, marked as a rougher recognizer's — not the text: Claude uses one only where the model seems to have misheard a name or a term; off, Claude gets the model's text alone. It goes through your Claude Code (`claude -p`, with no tools, no MCP servers, no settings files, not saved as a session); **Model**: Haiku (default) or Sonnet. **Instructions**: what it is asked, yours to change (the reset arrow brings CortX's back). **Context given**: what it is told to spell names right — the project's name, the git branch, the names of the files you changed and of the last commits', and **Your words**, with the corrected words of Words to correct.
  - **Versions of a dictation** (on by default): hover text you dictated and a small button shows after it (nothing shows otherwise, and the field stays yours to edit; the button stays while the pointer crosses empty parts of the composer, and goes when you type, or leave the composer). It lists the versions there are — the live preview, what the model wrote, what Claude tidied up — and one click puts that one in place of the passage; Ctrl+Z takes it back. The passage keeps its versions as you edit around it. Turn it off when you trust the dictation: no tint and no button any more.
  - **Tag dictated text** (on by default): each passage you dictated in the composer is sent to the agent between `<dictated>` and `</dictated>` tags — nothing else is added to your message, no instructions. **What the tags mean, for an agent reading this:** the words between them came from speech-to-text (and may have been tidied up by Claude); they can hold recognition errors — a word heard as another that sounds the same, a name, file name, command or identifier written out in words ("voice local point RS" for `voice_local.rs`) or misspelt, a number in letters. Read them for what was meant; where a doubtful word would change what to do, ask. Text outside the tags was typed. The passages keep their tags in the queue, when a prompt is rewound or recalled with ↑, and when you edit it. **Dictated text shows**: how your messages show them in the conversation — **Tinted** (default, as in the composer), after a **Microphone**, **Plain**, or with the **Tags** as sent; the agent gets the tags whatever you choose. Copying a message copies it as it shows; the history and exports leave the tags out.
  - **Read answers aloud** (on by default) puts a **Listen** button under each answer, in sight under the last one; it becomes **Stop** while it reads. Only the prose is read: code blocks and tables are skipped. CortX finds the language of each answer, and **Answers in French** and **Answers in English** each have their **voice**, its **tone** (clear by default, warm, calm, serious…) and its **pace** (quick by default). **Speed** applies to all of them, and **Read each answer as it ends** needs no click. **Natural voices** run on your computer, free and offline, to download there: **Libra** (760 MB, 8 voices and 13 tones, the most natural; best with a graphics card) and **Phonon** by Gradium (200 MB, 15 French voices and 9 English ones, quick even without a graphics card; not for commercial use). Their **?** gives their rating by ear and their figures. With no voice chosen, Libra is used when it is there, then Phonon. The first voice also downloads the program that makes the sound (audio.cpp, 50 to 80 MB); it starts when something is read and leaves memory after 5 minutes without a word. Without a model, or if it fails, one of the system's voices reads.
- **Agent prompt**, **Grid** and **Dot colours**: see above.

## The orchestrator (alpha)

One agent you talk to, that hands your requests to the sessions of your projects. Off by default: **Settings › Orchestrator**. It is a Claude Code session of its own. Its place is at the top of the Terminal, above the projects: a click brings it in front, the cross closes it. Closed, it leaves the list, and a small icon in the title bar opens it again; its conversation goes on when you open it again or at your next request. It works in the background: no window comes to the front, and the Terminal does not have to be open.

- **How it finds the session**: it sees the open sessions by CortX project (not the terminals without an agent), with their title, state, last prompt and last answer. It picks the project by its name, then the session that fits; else the project's **main session** (Settings › Orchestrator › Projects), else the one used last. With none open, it opens one. **Guidance** you write for a project is part of what it is told.
- **Answers**: **Short** (a sentence or two, made to be heard) or **Full** (a normal agent). **Read the orchestrator's answers** uses the voice chosen in **Answers read aloud**. **Only hand work over**, on by default, keeps it from editing files or running commands. Its **instructions** can be replaced by yours. These apply at its next start (**Restart it**).
- **Follow up**: it tells you when a session it wrote to has finished, or needs you. In its conversation, this news from CortX shows apart, not as your messages. It never answers a permission request or a question for you.

**The wake word**

1. Download the listening models (about 5 MB, plus ONNX Runtime if you do not have it).
2. Record your word: four times, then fifteen seconds of ordinary speech. Two or three words you never say by chance work best. CortX says when a word is too close to ordinary speech.
3. Turn on **Listen for the wake word**. Say it, then your request.

Your recordings stay on this computer as numbers, outside the data folder. Before the wake word nothing is written down, and no sound leaves the computer. A **shortcut** does the same without the word: **Right Ctrl** on its own (on Windows; with another key it is still an ordinary Ctrl) or a **combination**. **How you use it**: **Hold** (you talk as long as the key is down, silences included; let go, the message goes), **Press** (once to talk, once more to send), or **Both**.

**The wake word takes over** (on by default):

- **While an answer is read**, it stops and listens to you. Say nothing and it goes on from where it was. On Windows, CortX also listens to what your speakers play, so that it does not cut itself off when an answer holds your word.
- **While you dictate, or it writes you down**, said alone between two silences, it means “I go on”: everything is kept, and you have 7 s to carry on. In a sentence it is a word like any other.
- **While your message is tidied up**, it comes back instead of going: add to it. Say nothing and it goes as it is.
- **It never erases anything.** To cancel it all takes a word that cancels: “wake word, annule”, or “annule” said last, after a pause.

**Dictation**

- **CortX** (the default): a model on this computer. Nothing takes the focus. With a **live** model, your words show in the bubble as you say them.
- **Claude's quick write** (Windows, experimental): does not work yet on some computers, where Claude Desktop ignores the simulated key. CortX holds its key while you speak. Claude Desktop must be running with **Dictate anywhere** on (Settings › Desktop app). Its text comes through the clipboard, which then gets back the text it held. When your cursor is in a text field, quick write would type there: the bubble takes the keyboard for the time of the dictation, then gives it back. **Where its text goes** changes that. If nothing comes back, the local model takes over, when you have one, and the bubble says so; **Fall back to the local model** turns that off.

**Dictation and voice settings**: the settings of Agents › Voice, or **Its own**, separate: **Web**, **Built-in**, **Local realtime** or **Local offline** (the same as in Agents › Voice), model, preview, language, words to correct, tidying up with Claude, the voice that answers. For example a light, live model here and a bigger one in your terminals. Two different models both stay in memory. With **Local offline**, the **Web** preview (the default) shows your words in the bubble while you speak; the model's text takes its place. With **Web**, the bubble listens; with **Built-in**, the system's dictation types into the bubble, which takes the keyboard while you speak, then gives it back. If either gives nothing, your local model writes down what you said (**Fall back to the local model**).

The bubble goes by itself, four seconds after your request is sent. Its cross closes it at once and cancels what has not gone.

**When it goes**

- A silence (2 s) ends a passage, which is written down and shown. You then have 2.5 s to go on, and what you add joins the request. The two add up, plus the time to write it down. What you say while it is being written down is not lost: it is added.
- **Your message goes**: **By itself** (the default), or **When you say so**: it stays in the bubble until “send”, the shortcut or the bubble's button. Without an answer after a minute and a half, it is not sent and its text goes to the clipboard.
- **Words that send at once** (none by default) and **words that cancel** (“annule”): they count only when said last, after a pause. “cancel the last change” is still a request. You can have several, with commas between them. A **sending word** can also be recorded and known by its sound.
- If you are already saying something else when the message before goes, the bubble keeps what you say, and tells what became of the other on a line of its own.

**Answers read aloud**

- Those of the orchestrator are read (**Read the orchestrator's answers**). For a session you talk to directly, nothing is read by default; you can choose **Only “finished”** or **Read its answer** (without code blocks and tables).
- To stop a reading, wherever it comes from: **Stop** in the bubble, **Stop reading** in CortX's title bar, or your wake word.
- **Bubble while reading**: **Always** (the default), **Outside CortX** (when none of its windows is in front) or **Never**.

**Straight to a session**, without the orchestrator. Also works with it off: the microphone is then open only while your voice goes to a session, and closes with it.

- A **code word** said first sends the rest to its project or session: “Penguin, add a jump”.
- **Your voice goes to** keeps it on one session: from the settings, a tab's menu (right-click, **Talk to this session**), or aloud, “stay on” (“reste sur”) and a code word. Say your wake word before each message as usual. “stop direct” (“fin du direct”) ends it, and so do a click on the microphone of its tab and restarting CortX; “orchestrator, …” still reaches the orchestrator meanwhile.
- Your words reach it between `<dictated>` tags, as from the composer, so that it knows they may have been misheard (**Tag dictated text**; not in a session in terminal mode).
- When the session is closed, or waits for you to answer it, the orchestrator gets the message instead. With it off, the bubble says so and your text is on the clipboard.

From a terminal or a script: `cortx session list`, `read`, `send`, `open`, `interrupt`, `rename`, `show`, `voice`, and `cortx orchestrator "…"` (see `cortx docs`).

## Settings

Open **Settings** from the sidebar. Pages are listed on the left, with a search field that finds any setting by name. Changes apply instantly and are saved on their own. Terminal pages show how many settings you changed, with a reset (which lists what it would change before doing it); changed settings are marked.

The Terminal window has its own settings panel (`Ctrl+,`, or the sliders button) with the same Terminal, Notifications and Agents pages. A change made in one window shows in the other.

### General

- **Command palette**: the **Global hotkey** (record a combination; `Backspace` while recording disables it; on macOS the system may ask for Accessibility access).
- **Updates**: the installed version, **Check for updates**, **Download and install**.
- **Toolbox documentation**: the **Base URL** that toolbox links starting with `/` are joined to.

### Appearance

- **Mode**: Light, Dark or System.
- **Interface size**: 80 to 150 % for the main window (the Terminal windows have their own, in their Appearance settings); the terminals and the agent view keep their own sizes (see *Sizes and zooms*).
- **Accent**: Yellow, Teal, Blue, Violet, Green, Pink, Graphite, or any custom colour.
- **Neutral**: the temperature of the greys (Pure, Slate, Warm, Tinted).

### Library

- **Tags**: **Manage** them (name, colour, order). Tags colour-code projects, scripts, tools, apps and aliases.
- **Statuses**: **Manage** them (name, colour, order).
- **Script command templates**: the command used when a script is imported, by file extension; `{{SCRIPT_FILE}}` stands for the script path. **Add extension**, **Reset defaults**.

### Shell & aliases

- **Shell profile**: the line to add to your profile for each shell, with a copy button, and the generated script.
- **Alias shims**: the shim directory and whether it is on your PATH (**Add to PATH**).

### Agents

- **Sources**: **Claude Code** (on/off and its **Config directory**, `~/.claude` by default), **Codex** (on/off, **Codex home**, `~/.codex` by default, and its **Running threshold**: Codex has no live registry, so a thread updated within this many minutes shows as running), **Finished sessions shown** (from the last N days).
- **While an agent works**: **Keep awake** (off by default) stops the computer from going to sleep while Claude works — its turn, or sub-agents still running after it — as during a video: the computer alone (the screen may turn off), or the screen too. It does not hold while Claude waits for you (a question, a permission), nor for a command left running in the background; you can still put the computer to sleep yourself.
- Then the agent settings described in *Settings of the GUI mode*.

### Notifications

Commands, Agents, Delivery and Bell: see *Notifications*.

### Terminal

- **Shell & sessions**: **Shell** (the command line a new tab runs, such as `pwsh -NoLogo`, `nu` or `/bin/zsh -l`; empty detects it), **Shell integration**, **Restore sessions on start**, **Restore scrollback**, **Lines replayed on start**, **Ask before closing a busy terminal**, **Services and scripts open in** (dock or Terminal window), **Dev sessions open in**.
- **Text**: font, size, line height, weights, letter spacing, ligatures, renderer, minimum text contrast, screen reader support.
- **Theme & window**: theme per mode, the dock's theme, cursor and selection, the Terminal window's opacity and effects, wallpaper.
- **Blocks**: the block mode and its parts (spacing, dividers, actions on hover, failed tint, pinned command, gutter, cards, jump to the end).
- **Input & completion**: inline suggestions, suggestions from the last output, confidence, completion menu key, learning a command's flags (runs its `--help` once, only for programs on your PATH that do not read input), completing from the directory, input line position, universal input editor.
- **Keyboard & mouse**: **Shift+Enter sends**, **⌥ as the Meta key** (macOS), **Ctrl+Tab goes to** (next tab, or recently used like Alt+Tab), copy on select, smooth scrolling, clickable file paths, link tooltips, clipboard access (OSC 52), Kitty graphics.
- **Tabs**: rail or top strip, tabs follow the working directory, what a tab shows (directory, running command, status, agent, agent activity, colour bar, tab number: never, while Ctrl is held, always).
- **Tab look**: what the **Current tab** and the **Other tabs** are made of (a material each: Default, Transparent, Tinted, Blurred, Frosted, Solid, with colour, opacity and blur), and the **Tab colours** a tab's menu offers. A theme may suggest both (its palette replaces CortX's); **Tabs look** applies its suggestions (locked) or your settings, as for the window. A tab you coloured keeps its colour whatever the materials.
- **History**: **Lines kept per terminal** (scrollback, 25,000 by default; also how far back blocks reach), the command history size cap and secret masking.
- **Shortcuts**: every Terminal window shortcut (see below).
- **External terminal**: the program a service opens in when launched outside the app: **CortX Terminal** (default), Windows Terminal, PowerShell, Command Prompt, Warp, Terminal.app, iTerm2, or **Custom** (a path and arguments, with the placeholders `{dir}`, `{command}` and `{full_command}`).
- **Launch configurations**: see *Launch configurations*.

### Data

- **Export** everything (projects, scripts, tools, apps, shell config, tags, statuses and settings) to one JSON file, and **Import…** from one: pick the categories to bring in. Items that already exist are kept; imported settings replace the current ones.
- **Git backup**: a local git repository with a remote; **Back up now** copies your CortX data files (terminal sessions, themes and launch configurations included) into it and commits them.

## Keyboard shortcuts

These are the shortcuts of the Terminal window. Every one can be changed in **Settings > Terminal > Shortcuts** (**Change**, then press the keys; `Esc` cancels, `Backspace` clears). You can give an action several combinations separated by commas, or none. A shortcut used by two actions is flagged: only the first one in the list runs. A dot marks a changed shortcut; each has a reset, and **Reset all** puts the defaults back. On macOS, ⌘ stands in for `Ctrl`.

### Tabs

| Action | Default shortcut |
| --- | --- |
| New terminal | `Ctrl+Shift+T` |
| New agent | `Ctrl+Shift+A` |
| Close pane (last pane closes the tab) | `Ctrl+Shift+W` |
| Next tab | `Ctrl+Tab` |
| Previous tab | `Ctrl+Shift+Tab` |
| Go to tab 1 to 8 | `Ctrl+1` to `Ctrl+8` |
| Go to last tab | `Ctrl+9` |
| Rename tab | `Ctrl+Shift+R` |
| Duplicate tab | none |
| Reopen closed tab | `Ctrl+Shift+O` |

### Panes

| Action | Default shortcut |
| --- | --- |
| Split right | `Ctrl+Shift+D` |
| Split down | `Ctrl+Shift+E` |
| Focus pane left / right / above / below | `Ctrl+Alt+←` / `→` / `↑` / `↓` |
| Resize pane left / right / up / down | `Ctrl+Alt+Shift+←` / `→` / `↑` / `↓` |
| Maximize / restore pane | `Ctrl+Shift+Enter` |

### Terminal

| Action | Default shortcut |
| --- | --- |
| Previous block | `Ctrl+↑` |
| Next block | `Ctrl+↓` |
| Agent prompt (write to the running agent) | `Ctrl+G` |
| Agent view (Claude in GUI mode in this pane, or back to the terminal) | `Ctrl+Shift+M` |
| Agent view workspace: its **+** menu, then a letter (`D` Changes, `F` Files, `B` Side chat, `A` New agent, `T` Background tasks, `P` Plan, `W` Preview) | `Ctrl+Shift+K` |
| Find in terminal | `Ctrl+Shift+F` |
| Clear terminal | `Ctrl+Shift+L` |
| Zoom in | `Ctrl+=` |
| Zoom out | `Ctrl+-` |
| Reset zoom | `Ctrl+0` |
| Copy working directory | none |
| Open working directory in Explorer | none |

`Ctrl+G` and `Ctrl+Shift+M` are only taken while an agent runs in the pane (or the pane is in GUI mode); anywhere else the key reaches the program.

### Window

| Action | Default shortcut |
| --- | --- |
| Command palette | `Ctrl+K`, `Ctrl+Shift+P` |
| Command history | `Ctrl+Shift+H` |
| Toggle the sessions rail | `Ctrl+B` |
| Agent mode (grid of every terminal) | `Ctrl+Shift+G` |
| Next agent that needs you | `Ctrl+Shift+J` |
| Scope: global | none |

### Other keys

These are fixed:

| Where | Key | Action |
| --- | --- | --- |
| Main window | `Ctrl+K` | Command palette |
| Main window | `Ctrl+B` | Collapse or expand the sidebar |
| Anywhere | `Ctrl+Shift+Space` | Global hotkey: the command palette (configurable in **Settings > General**) |
| Terminal window | `Ctrl+,` | Terminal settings |
| Terminal window | `Ctrl+mouse wheel` | Zoom |
| Terminal | `Ctrl+Shift+C` / `Ctrl+Shift+V` | Copy / paste |
| Terminal | `→` / `Ctrl+→` | Accept the ghost text / one word of it |
| Terminal | `Ctrl+Space` | Completion menu (configurable) |
| Terminal | `Shift+Ctrl+↑` / `Shift+Ctrl+↓` | Extend the block selection |
| Terminal | `Ctrl+click` / `Ctrl+Alt+click` | Open a link or path / reveal it in its folder |
| Universal input editor | `Ctrl+R` | Pick a command from the history |
| Agent prompt | `Enter` / `Shift+Enter` / `Esc` | Send / new line / back to the terminal |
| GUI composer | `Enter` / `Shift+Enter` | Send (or queue) / new line |
| GUI composer | `Ctrl+Enter` | Send now |
| GUI composer | `Esc` | Stop Claude |
| GUI composer | `↑` | Take the queued messages back, or walk your past prompts |
| Find bar | `Enter` / `Shift+Enter` / `Esc` | Next / previous match / close |

## The cortx CLI

CortX ships a `cortx` command that reads and writes the same data as the app; changes show in the app at once. Every command accepts `--json` for structured output and `--no-color`; an error comes back with a code (`NOT_FOUND`, `INVALID_ARGUMENT`…). `cortx docs` prints the full reference.

### Everyday commands

| Command | What it does |
| --- | --- |
| `cortx` | Opens the interactive TUI (see below) |
| `cortx run <name> [-P name=value…] [--preset P] [--last] [--here \| --in DIR] [--dry-run] [-d] [-- args]` | Runs a global script as the app and the TUI do: its defaults and default preset (or the preset, the values, or its last run), in its own folder (or here, or a folder); its output on stdout, and cortx ends with its exit code. `--dry-run` shows the command and the folder; `-d` runs it in the background |
| `cortx <name> [args]` | Shortcut for `cortx run <name>` |
| `cortx stop <name>`, `cortx logs <name>`, `cortx ps` | Stop a script, follow its log, list everything CortX runs now (whoever started it) |
| `cortx service start <project> <service> [--mode M] [--arg-preset A]` | Starts a service as the app does (a mode's command in place of the base one). With CortX open, the app runs it in its terminal, as its **Start** button would; otherwise in the background |
| `cortx terminal [--project <name>] [--layout <name>]` | Opens the Terminal window (starting CortX if needed), scoped to a project or running a launch configuration |
| `cortx init <shell>` | Prints the shell init script (aliases and setup) for `powershell`, `bash`, `zsh` or `fish`; meant for your profile |
| `cortx shim list \| sync \| path \| install` | Lists shims, re-syncs them, shows the shim directory, adds it to your PATH |
| `cortx agents list [--all]`, `cortx agents show <id>` | Lists Claude Code and Codex sessions, shows the end of a transcript |
| `cortx export [--file PATH]`, `cortx import <file> [--all]` | Exports or imports all data |
| `cortx backup` | Commits your data to the backup repository |
| `cortx mcp serve` | Runs CortX's MCP server on stdio, for agents |
| `cortx theme list` / `get` / `set` / `import` / `path` | Terminal themes: list them, print one, use one (`--mode dark`, `light` or both), import a file or a folder, find the themes folder |
| `cortx docs` | Prints the full CLI documentation, written for AI agents (with the theme file format and the look settings) |
| `cortx docs --guide` | Prints this guide |

### Managing your data

Each kind of item has its commands: `cortx project`, `cortx service`, `cortx project script`, `cortx script` (global scripts), `cortx tool`, `cortx app`, `cortx alias`, `cortx tag`, `cortx status` and `cortx settings`, with `list` (`ls`), `get` (`show`), `create` (`add`), `update` and `delete` (`remove`, `rm`) — each command answers to all its names. Items are addressed by name (case-insensitive) or id. A few useful ones:

- `cortx alias add gp "git push" --description "Quick git push"`, then `--shim` to make it callable from anywhere,
- `cortx tool list --scan` to discover installed tools,
- `cortx app launch <name>`,
- `cortx settings get` and `cortx settings set terminal.fontSize 14` (any setting, as a dotted path).

Pass `--yes` to delete commands when scripting; run `cortx <command> --help` for every flag.

### The TUI

`cortx` with no argument, in a terminal, opens a keyboard (and mouse) interface to run things and follow them. It edits nothing but favorites: items are created and changed in the app or with the commands above.

- **Tabs**: **Scripts** (`1`), **Projects** (`2`, each opens on its services and scripts), **Running** (`3`, everything CortX runs now, whoever started it — the app, the TUI, `cortx run -d`), **Apps** (`4`), **Tools** (`5`), **Aliases** (`6`); `←`/`→` and `Tab` too.
- Beside the list, the selected item's **details** — the command it runs (with its last run's values), its folder, its state — and its **output**, read from its log: a script you started in the app shows its output here too. The current run, or every run with `a`; `Shift+↑↓` or the wheel scroll it, `End` follows again.
- **The same keys everywhere**: `Enter` the item's action (scripts: the run form; services: start, with a choice of mode and argument preset; project scripts: run; apps: launch; tools: open their location; projects: open or close), `r` run again as last time or restart, `s` stop it (whoever started it), `o` its folder (apps and tools: a config file), `v` VS Code, `h` homepage, `y` copy its command, `*` favorite, `/` filter as you type (the arrows still move), `t` a tag, `f` favorites only, `Esc` clears them, `?` help, `q` quit — asked first when something started from the TUI still runs, as it stops with it. A double click acts too; `Shift`+drag selects text in most terminals.
- **The run form** (`Enter` on a script): the preset (`←`/`→`), each parameter by its type — a switch, a choice (`←`/`→`), a number, a path, text (type, or `Enter` to edit; `Space` turns an optional one on or off) — with its flag and description, extra arguments, and where it runs: **the script's folder** (its own, else its file's), **here** (where you started `cortx`), or **another folder**. What it will run shows at the top as you go, with what is missing. `Enter` on **▶ Run**, or `Ctrl+R` anywhere, runs it. It starts from the script's last run — the same one the app's Run dialog and `cortx run --last` use.

## Troubleshooting and FAQ

### Does the GUI mode use my Claude subscription?

Yes. The GUI mode runs the same `claude` program you run in a terminal, with your own login, settings, `CLAUDE.md` files, skills, plugins and MCP servers. CortX only drives it over its stream-json protocol, the way the Claude desktop app and the Agent SDK do. Usage counts against your plan exactly as in the terminal. The "cost" shown is what the same usage would cost on the API; on a Claude plan it is not billed.

### My `cc` alias does not work in GUI mode

The GUI command is not run by an interactive shell, so shell aliases are not loaded there (and outside such a shell, `cc` is the system's C compiler). CortX expands its own one-line **Function** aliases for you; for anything else, turn on the alias's **shim** (**Callable from anywhere**) and make sure the shim directory is on your PATH, or put `claude` (with its flags) in **Settings > Agents > GUI mode runs**. If Claude Code "stopped" right after starting with odd errors, this is usually why.

### Tools are not found (bun, python, node…)

CortX gives the programs it starts (services, scripts, the GUI agent) the environment of your own shell: it asks your login shell for its PATH and variables once, so what your `~/.zshrc` or `~/.bashrc` adds is there, even when CortX was launched from the Dock or the Start menu. On Windows it reads your user environment. If you just changed your PATH, restart CortX. The project's local bins (such as `node_modules/.bin`) come first.

### Tab titles, blocks or suggestions are missing

They need the shell integration. Check that **Settings > Terminal > Shell & sessions > Shell integration** is on, and that your shell is one CortX supports (PowerShell, bash, zsh, fish, nushell); for another shell, a banner says it has no integration. Inside `ssh` or a sub-shell, use **Shell integration here** in the tab menu.

### Ctrl+C copies instead of interrupting (or the opposite)

With **Copy on select** on (default), selecting copies and `Ctrl+C` always interrupts; use `Ctrl+Shift+C` to copy. Turn copy on select off if you prefer `Ctrl+C` to copy a selection.

### What happens to my terminals when I close or quit?

- Closing the main window hides CortX to the tray; everything keeps running.
- Closing the Terminal window hides it; its shells keep running and it comes back as it was.
- Quitting stops what CortX started, after asking when a command is still running. On the next start, the Terminal window restores its tabs and directories; nothing is re-run.

### Where is my data?

In CortX's data folder (projects, scripts, tools, apps, aliases, settings, terminal sessions, themes, launch configurations and the command history). Use **Settings > Data** to export it or back it up to git, and `cortx export` / `cortx import` to move it between machines.

### An agent session does not show in Agents

Check **Settings > Agents > Sources** (the Claude Code config directory, the Codex home), switch the list to **All**, and click the refresh button. A session you hid no longer appears in the list; `cortx agents list --all` still shows it.

### Switching to the GUI mode failed

CortX quits Claude Code in the terminal before resuming the session in the GUI. If it does not quit, type `/exit` in it and switch again. A brand-new session with nothing in it yet cannot be resumed, so a new one is started instead.

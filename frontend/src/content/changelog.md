# Changelog

## 1.0.47

### Changed

- **The wake word never erases your message any more.** Said alone while you dictate or CortX writes you down, it keeps everything and gives you 7 s to go on. To cancel, you have to say so: “wake word, annule”, or “annule” last, after a pause. The bubble reminds you.

### Fixed

- **The last word of an answer read aloud is no longer cut off** with the natural voices.

## 1.0.46 — 2027-01-02

### Added

- **Stop a reading, always**: a **Stop** button in the bubble, and **Stop reading** in CortX's title bar, whichever window reads.
- **Your wake word cuts a reading short** and listens to you. Say nothing and it goes on from where it was.
- **Start a message over**: while you dictate, say the wake word alone, between two silences. While it is tidied up, it catches the message before it goes, to add to it.
- **Talk with a key** (Settings › Orchestrator › Starting to talk): Right Ctrl on its own on Windows, or a combination. To hold, to press, or both.
- **Send only when you say so**: the message stays in the bubble until you agree.
- **The bubble shows for the whole reading**: always, only outside CortX, or never.

### Changed

- **The orchestrator's settings are sorted** in the order of a conversation: who you talk to, starting, the end of the message, the answers read aloud, the dictation, then the orchestrator. Rare settings are folded. Those of Agents › Voice are also split into parts.
- The answer of a session you talk to directly is no longer read by default. If you have already changed the orchestrator's settings, your choice is kept.
- There is no sending word by default any more: silence is enough. “annule” also works when it is written “annulez” or “annuler”.

### Fixed

- What you say straight to a session is tagged as dictated.
- The message before, as it goes, no longer takes the place of what you are saying in the bubble.
- The bubble no longer goes away during a reading when the mouse passes over it.

## 1.0.45 — 2027-01-02

### Added

- **Listen to an answer**: a button under each answer of an agent reads it aloud, and stops it. It stays in sight under the last one. It speaks almost at once: the sound is heard while it is made.
- **A voice for French, a voice for English** (Settings › Agents › Voice, and for the orchestrator): CortX finds the language of each answer. Each language has its voice, its tone and its pace.
- **Twenty-three new choices of dictation model** on your computer: Cohere Transcribe (three models), Whisper Large v3, Fluid Speech Pro, Confucius4-R2T2, Kroko, GigaAM, Parakeet Ultra, Qwen3-ASR, Granite… They are sorted into light, medium and heavy.
- **A “?” beside each model**, to dictate or to be read to: what it is good at, why it is recommended, its authors' figures and those of our tests, in French and in English.

### Changed

- **New natural voices**, the two best of a comparison of thirteen: **Libra**, the most natural, with 8 voices and 13 tones, and **Phonon**, light and quick, with 24 voices. They take the place of Supertonic and Pocket TTS, whose files are deleted once you download one. If you had chosen a voice, choose it again.
- The voices use your graphics card when you have one, and your processor otherwise.
- The recommended dictation models follow our tests: as you speak, Confucius4-R2T2, Fluid Speech Pro or Kroko; offline, compact Whisper Large v3, compact Whisper Turbo, Cohere Transcribe 2.0 or its Nano version, or Fluid Speech Pro.
- The orchestrator and the agents have exactly the same voice settings. **Your words** has a place of its own, even without the tidying up.
- With an **offline** model, the orchestrator shows your words in its bubble while you speak, through the **Web** recognition, as for the agents. It is only a preview: the text sent is the model's. On Windows that preview goes through Microsoft's online service; **Off** or **Realtime model** keep everything on your computer.

### Fixed

- **Your words** were only given to Claude: the models that take a list (Whisper, R2T2) now get them too, and spell your names better. Whisper also keeps its full stops.

## 1.0.44 — 2027-01-02

### Changed

- Aloud, CortX says only the visible text of the answer and adds nothing: no session name before it, no “Code block.” or “Table.”. The name is only said to announce the end of a session reached with a code word.
- Closed, the orchestrator takes no place in the list of sessions: a small icon in the Terminal's title bar opens it again.

### Fixed

- The bubble shows the answer without its formatting marks (`**`), and scrolls when it is long.
- The parts of an answer that are not shown (comments, tags, link definitions) are no longer read.
- The answer of a session you talk to is no longer read twice when **Read each answer as it ends** is on.

## 1.0.43 — 2027-01-01

### Added

- **The answer of a session you talk to is read whole**, instead of “… has finished”. It shows in the bubble while it is read, and the cross stops it. To choose in Settings › Orchestrator › Straight to a session: its answer, only “finished”, or nothing.
- The orchestrator's **Dictation and voice**: the **Web** and **Built-in** modes, as in Agents › Voice, and the web preview of the Local offline mode. If one of them gives nothing, your local model takes over.

### Fixed

- The orchestrator gets a session's whole answer, instead of its first 200 characters.
- Natural voices: numbers, versions and file names are read better (in French and English), and Pocket TTS no longer cuts the end of some sentences.

## 1.0.42 — 2027-01-01

### Added

- **Talk to a session without the orchestrator**: right-click a tab, **Talk to this session**. Say your wake word, then your message: it goes to that session while you do something else. The orchestrator can stay off; the microphone is open only while a session is chosen, and its tab shows a microphone to click to stop.
- **Natural voices** (Settings › Agents › Voice, and for the orchestrator): three free models to choose from, on your computer, with 28 voices. They replace the system's robotic voice for reading answers.
- **Live text**: with a live model, your words show in the bubble as you say them.
- The orchestrator's **Dictation and voice**: settings of its own if you want, separate from your terminals' (model, language, words to correct, tidying up with Claude, the voice that answers).

### Changed

- The orchestrator listens with CortX's dictation by default. Claude's **quick write** is still there, marked experimental: Claude Desktop ignores the simulated key on some computers. If you used it, choose it again.
- The orchestrator has its place at the top of the Terminal, above the projects, where it opens and closes. Its conversation goes on when you open it again.
- It no longer sees terminals without an agent.

### Fixed

- The bubble's cross closes it, and the bubble goes by itself four seconds after sending (on Windows, it stayed).
- A session's news no longer shows as a message of yours in the orchestrator's conversation.
- The last words of a dictation with a Nemotron model are no longer lost when it has fallen behind, in the composer too.
- You are told a session has finished even when it is your first message since CortX started.

## 1.0.41 — 2027-01-01

### Added

- **Orchestrator** (alpha, off by default; Settings › Orchestrator): one agent you talk to. It finds the right session from the names of your projects, hands your request to it, and tells you when it is done. Everything happens in the background, without bringing a window to the front.
  - **Wake word**: record your own, then say it followed by your request. It is recognised on your computer; nothing is written down before it. A global shortcut does the same.
  - **Dictation** with Claude Desktop's **quick write** (Windows), its key held for you while you speak, or with CortX's own local model. After a pause you can go on: what you add joins your request. A word said last sends at once, another cancels. If quick write gives nothing back, the local model takes over and the bubble says so; **Fall back to the local model** turns that off.
  - **Short answers**, read aloud, or those of a normal agent. The instructions can be changed, and each project can have its own guidance and its main session.
  - **Straight to a session**: say a code word first (“Penguin, add a jump”), or keep your voice on one session for a while, without the orchestrator. Also in a tab's menu: **Talk to this session**.
  - It is a Claude Code session like any other, in a tab of its own. It never answers a permission request for you.
- `cortx session` and `cortx orchestrator`: list, read, write to and open the sessions of the running app from a terminal or a script (with the orchestrator on).

### Fixed

- Agent view on Windows: a folder added with `/add-dir` whose path holds a space is passed on correctly.

## 1.0.40 — 2026-12-31

### Added

- **Write to a sub-agent**: a sub-agent's conversation, in the workspace, has a field of its own. It reads your message at its next step, and one that is over goes back to work. If your version of Claude Code refuses it, Claude can pass it on.
- **New agent** (the workspace's **+**, then `A`): start an agent of your own beside the conversation, from a blank page or a copy of the conversation, and go on with Claude meanwhile. Talk to it in its tab, then bring its answer to the conversation.

### Changed

- A sub-agent's conversation opens at its end and follows what comes, as the main one does.

### Fixed

- `Ctrl+Shift+K` opens the workspace's menu also when the workspace was hidden, and what you pick there gets the keyboard at once.

## 1.0.39 — 2026-12-27

### Fixed

- **Cursors, elastic**: the pointer itself now bends. It stretches in fast moves and springs back when it stops, instead of leaving a copy to follow it. Slow or still, it is the normal pointer.
- **Cursors, rabbit and effects**: a window that is only maximized, on a screen with no taskbar or one that hides, is no longer taken for full screen.

## 1.0.38 — 2026-12-27

### Added

- **Screen**, a new section in the sidebar: what works over the screen, whatever the app. The six screen tools moved there from Utilities, beside the new **Cursors**.
- **Cursors** (Windows): twelve sets of animated pointers — plain (Zinc, Ink, Glass, Holo), with effects (Neon, Ember, Origami, Pixel) and fun (Slime, Paw, Duck, Rabbit) — in color, light or dark.
  - Use a whole set, or choose **one by one**: the arrow of one, the "not allowed" of another, each at its own size.
  - **Import** pointers you downloaded (`.cur`, `.ani`), as files or a folder; nothing in the pack is run.
  - **My previous pointers** puts back the ones you had, at any time.
- **Rabbit and effects** (Windows): a 3D rabbit in six coats that follows your pointer, jumps when you click, lets itself be stroked and falls asleep; and a **ribbon**, **sparks**, **waves** at your clicks and an **elastic** pointer, as many as you like at once. A small separate program draws them: it starts with Windows, goes on with CortX closed, lets your clicks through and steps aside in full screen. Its icon near the clock pauses it.
- **Agent view, messages between sessions**: when another Claude Code session writes to this one, a small line above the answer shows who wrote and the start of the message; click it to read the whole message. What this session sends to another one shows the same way. Both are also in the exported conversation, and in sessions you open again.

## 1.0.37 — 2026-12-24

### Added

- **Screen tools, live or frozen**: each tool can now work over the live screen, where videos and apps go on, or on a frozen image of it. The pen, the picker and the ruler are live by default; the capture, the text extractor and the zoom freeze the screen. Change it on the tool's page, or press `F` while the tool is open to switch for this time.
- **Mouse mode for the ruler and the zoom** (`M`): your clicks go to the apps below while the kept measures, or the magnified screen, stay.

### Fixed

- **Screen Pen on Windows**: a video in Chrome, Edge or another app built on them should no longer stop while you draw over it. Those apps took the pen's window for one that hid them, and stopped painting.
- **Screen Pen arrows**: the line no longer sticks out of the arrow's point, and the head is cleaner and follows the length of short arrows.

## 1.0.36 — 2026-12-24

### Added

- **Screen tools** (Utilities › Screen), over any app and from a global shortcut you can change, even with CortX in the background:
  - **Screen Pen** (`Ctrl+Alt+Shift+D`): draw anywhere on the screen — pen, highlighter, laser that fades, line, arrow, rectangle, ellipse, text, 8 colors and 4 thicknesses, eraser, undo, whiteboard or blackboard. In mouse mode your clicks reach the apps while the drawing stays; the shortcut switches between the two. Copy or save the screen with the drawing.
  - **Color Picker** (`Ctrl+Alt+Shift+C`): a magnifier, then the color copied as HEX, RGB, HSL, HSV or OKLCH, with your recent colors kept. The Color Converter's pipette opens it.
  - **Screen Ruler** (`Ctrl+Alt+Shift+M`): the pixels between the edges around the pointer, or the size of a box.
  - **Region Capture** (`Ctrl+Alt+Shift+S`): select an area, adjust it, then copy it, save it as a PNG, or both.
  - **Text Extractor** (`Ctrl+Alt+Shift+T`): select an area and its text is read and copied — from an image, a video, a scanned PDF or an app that will not let you select. It uses the system's own text recognition (Windows OCR, Apple Vision; Tesseract on Linux), on your computer.
  - **Presentation Zoom** (`Ctrl+Alt+Shift+Z`): the screen magnified around the pointer, up to 12×, following it; a click holds it still to draw on it.
  - Or search them in the command palette, even opened from another app with `Ctrl+Shift+Space`: CortX steps aside and the tool opens over that app.
  - On macOS the tools also show over an app in full screen, and the app you were in gets the focus back when you close one.
- **New utilities**: **Hash & Checksum** (MD5, SHA, CRC32 of a text or files, checked against an expected value), **Encode / Decode** (Base64, URL, HTML entities, hex, Unicode escapes, and a JWT decoder), **JSON Formatter** (format, minify, sort keys, exact error position, tree view), **Timestamp Converter** (every common format, relative time, other time zones) and **Bulk Rename** (search and replace, case, numbering, a preview of every name, conflicts blocked, undo).
- **Video** is rebuilt: GIF, Trim, Audio, Compress and Convert, with a preview, progress and Stop. No need to install ffmpeg: CortX downloads its own copy in one click when you have none.
- **Archives** need nothing installed any more: ZIP, 7z and TAR (gz, xz, zst), with an AES-256 password for ZIP and 7z, a preview of an archive's content before extracting, progress and Cancel.
- **PDF Compression** needs nothing installed any more (no Ghostscript or qpdf): Lossless, Balanced or Strong, several PDFs at once, with the size saved per file. Text, forms and links are kept, and diagrams stay sharp.

### Changed

- **Utilities** are clearer: the home page groups them by category, and each file utility shows the files and its main button in the large right-hand area, the common options on the left, and the rare ones under **Advanced**.

### Fixed

- **Pasting into the agent view** goes into the composer, as typing already did: after a click in the conversation, `Ctrl+V` (`Cmd+V` on a Mac) pastes text or images at the composer's caret.

## 1.0.35 — 2026-12-21

### Added

- **Keep the computer awake while an agent works** (Settings > Agents > While an agent works, off by default): the computer does not go to sleep while Claude works — its turn, or sub-agents still running after it — as during a video. Choose the computer alone (the screen may turn off) or the screen too. It does not hold while Claude waits for you, nor for a command left running in the background.

## 1.0.34 — 2026-12-21

### Added

- **Reply to a passage of the conversation**: select words — in Claude's answer or in one of your own messages — and click **Reply** over them. The passage goes into the composer in full, as a quote (`> …`, tinted and marked) where your caret is, so you see exactly what you answer; quote several passages to answer each in turn. Your message then shows the quote set apart above your words. A table, a code block or inline code is quoted as Markdown, not as bare text: a row or a few cells come with the table's header row, a code block keeps its fences and language, and your message shows them as they were in the answer. Selecting still copies, as before.
- **Reply to an image**: an image of the conversation — one you sent, one Claude read or made — has a **Reply** button on its thumbnail and in the viewer. It is attached to your message and quoted where your caret is (`> [Image #N]`), so Claude sees which image you mean.
- **Project icons in the Terminal's sidebar**: a project's icon now heads its section of sessions (its dot when it has none), and the collapsed sidebar shows it above the project's sessions.

## 1.0.33 — 2026-12-20

### Fixed

- **↑ brings a prompt back with its images**: walking the prompts already sent with ↑ / ↓ (in the agent view's composer and the terminal's prompt bubble) now brings back their pasted images, in their place, and their attached files — not the text alone.

## 1.0.32 — 2026-12-20

### Fixed

- **Show in Files works while Claude is working**: the Files tab read the session folder only once a turn ended, so a folder shown from the conversation during a turn stayed on "Reading the folder…". It now reads it as soon as it opens, and the folder opens in the tree.
- **`cortx service start` runs the service in CortX**: with the app open (an agent starting a service, for one), the service now runs in CortX, in its terminal, as its **Start** button would — shown as running, with its logs, stopped from the app — instead of off in a window of its own. `cortx service stop` stops it through the app too.
- **Windows: no more console windows from the CLI**: a service or a script started in the background by the CLI (`cortx service start` with CortX closed, `cortx run -d`) no longer opens a PowerShell or console window for each program it starts.

## 1.0.31 — 2026-12-20

### Added

- **Icons for projects, scripts, tools and apps**: next to the name in each form, pick a picture (a file, or paste one with Ctrl+V, or drop it on the icon), an emoji, or a logo found in the project's folder. The icon shows on the cards, the lists, the details, the command palette, and the terminal's project pills and tab chips.

### Fixed

- **A background task's notice no longer lands in your queue**: when an agent or a command Claude started in the background ends, Claude Code's `<task-notification>` no longer shows as a message of yours waiting to be sent, nor in the conversation.
- **Windows: Open on a folder ending in `/` opened Documents**: a folder path clicked with a trailing slash, in a path holding a space, now opens that folder in the Explorer rather than the Documents folder.

## 1.0.30 — 2026-12-18

### Added

- **The agents' own logos**: Claude's mark (and Codex's for a Codex session) in place of the sparkle — in the session rail, the tabs, an agent pane's header, the composer's model chip and an empty conversation.
- **The workspace's Preview has a width and a zoom**: **Fit the pane**, **Desktop** (1280 px, scaled down to the pane), **Tablet** or **Phone**, and **−** / **+** to zoom the page in or out.
- **The Files tab reads code as an editor shows it**: line numbers, the language's colours (`.mjs`, `.cjs` and others included), **Wrap long lines**, the whole pane rather than a small block; Markdown **Rendered** or as **Source**; a bar to copy the contents or the path, show the file in its folder or open it in the editor.

### Fixed

- **A message sent through Remote Control (from the phone or claude.ai) did not show in the agent view**: only Claude's answer did. It now shows as your message, with its images (or the files it came with, by name), and waits in the queue like one of yours when it arrives while Claude is working.
- **`Ctrl` + arrow (`⌥` + arrow on a Mac) stopped at a pasted image** in the agent view's composer and the `Ctrl+G` prompt: the word jump that landed inside an image's marker was put back where it started. It now goes over the image, as a plain arrow does.
- **The hover on a path or a link lingered** after the pointer had left it, longer still while the pointer kept moving: the underline and the lit file chip now go as soon as the pointer leaves the link, and the link panel waits a moment only once — no longer for as long as the pointer moves.
- **Pasting several lines in the universal input editor kept only the first one** when **Hand unknown keys back to the shell** was off: the lines now go to the shell (through PSReadLine's own paste in PowerShell), as with the option on. A paste while the terminal grid still has the focus reaches the editor too.
- **The workspace's Preview spilled past the pane** when the agent view was zoomed: the page was laid out narrower than the pane at the view's zoom. It now shows at 100 % and fits the pane.
- **A web page clicked in the terminal or an agent view (`.html`, `.svg`) opened in the editor** when `.html` files are set to open there: it now always opens in the default web browser. **Code** in its link panel still opens its source.

## 1.0.29 — 2026-12-16

### Added

- **A file named alone in an answer is a link too** (`service.yaml`, `deploy/COMMANDS.md` from a sub-folder): it is looked up among the files the conversation read or wrote, then the project's files as git lists them — and only taken when exactly one file fits. Two files of that name, or one outside both, and it stays plain text rather than open the wrong one. Nothing searches the disk.
- **File chips light up** under the pointer when they are a link.

### Fixed

- **Select all in the universal input editor took the whole block, prompt included**: `Cmd+A` on a Mac, `Ctrl+A` on Windows now selects only the command you typed, and `Delete`, typing or a paste replaces it. On Linux `Ctrl+A` stays the start of the line, as in the shell.
- **Conversations Claude Code's own `/resume` lists were missing from the agent view's**, older ones mostly: a conversation an older Claude Code resumed was filed as a new one, starting with the copied history — CortX took it for the conversation it came from, and for that one's folder. A conversation is now the one its file names, in the folder it is filed under, as in Claude Code (every list of agents, not only `/resume`).
- **A short lag when going from one pane to another**, agent views most of all: the agent view, the window and the session rail now skip the work a focus change does not need (the theme editor, the palette and the tab menus no longer redraw while closed), and the pulsing dot of a working agent no longer repaints the window on every frame.
- **The link panel of a file chip started after its logo**: it now lines up with the chip.
- **File chips looked bigger than the code around them**: a chip is now no taller than plain inline code, and a link to a file is written at the code's size (in its font when it shows a name or a path).
- **The side panel material skipped Activity's card and the workspace over the conversation**: **Settings > Agents > Agent view surfaces > Side panels** (renamed from *Side panel*) now dresses Activity and the workspace wherever they are, floating ones through a strong blur so the text under them never reads through.

## 1.0.28 — 2026-12-16

### Added

- **File logos in the agent view**: a file an answer names or links to (`src/main.py`, `package.json`, `Cargo.toml`…) shows as a file chip: its small logo — Python, JSON, Rust, React, Go and some 150 others, as editors show them (from the Material Icon Theme) — centred before its name. Hovering and clicking it do what they did. The files of the workspace's **Files** tab get their logos too. On by default; **Settings > Agents > Agent view > File logos in answers** turns them off.
- **Web pages open as pages**: a path to an `.html`, `.htm` or `.svg` file (in the terminal or the agent view) opens in your browser instead of the editor, and its link panel has **Code** for its source. At a line (`index.html:12`) it still opens in the editor.
- **Activity and workspace: two panels beside the agent view's conversation**, as in the Claude desktop app. **Activity** keeps the session's facts — narrow, to glance at (a card over the view in a narrow pane or while the workspace is open). The **workspace**, wide, is where you work beside the conversation: its **+** (or `Ctrl+Shift+K`, then a letter) opens **Changes**, the new **Files** tab (the project's tree as git sees it, a filter, the file read beside it, **@** to mention a file in your message, **Show in Files** on any path of the conversation), **Side chat**, **Background tasks**, **Plan** and **Preview**, each a tab; a **sub-agent**'s conversation opens there as a tab of its own instead of a sheet, so several stay open. Resize it from its left edge, let it fill the view, hide it and keep its tabs.
- **Every Claude Code command in the agent view.** Driven by a program, Claude Code answers some of its commands with "isn't available in this environment" — `/login` among them. The view now does them itself: `/login`, `/logout` and `/status` open an **Account** panel (what Claude Code is signed in with; sign in — Claude account, Console or SSO — through Claude Code's own sign-in in the pane's terminal, the conversation opening again there; sign out; restart the agent), `/help` lists every command, `/rewind` goes back to before one of your messages, and `/export`, `/copy`, `/plan`, `/add-dir`, `/tasks`, `/exit`, `/release-notes` and `/feedback` are done by the view. The screens only Claude Code's terminal has (`/theme`, `/vim`, `/terminal-setup`, `/ide`, `/doctor`…) switch the pane to Claude Code's terminal on the same conversation and type the command there. Anything Claude Code still refuses gets a button under its answer that does the same. The `/` list marks each: panel, CortX or terminal.

### Fixed

- **A link to a file in Claude's answer showed `[blocked]`** (`[the README](README.md)`, `file://` links): the markdown renderer only lets through links it can place on a website. Links to files now show and open the file, as the link panel says.
- **Claude in Chrome's card named the site `newtab`**, Chrome's empty tab, or a page the browser had already left. It now shows only web pages, and the page the tab is really on after each action (a link clicked takes it elsewhere).

## 1.0.27 — 2026-12-13

### Fixed

- **Claude in Chrome in the agent view was never connected at start**: you had to `/chrome` › Reconnect each time. Driven by a program, Claude Code does not reach the extension by itself — only in its own terminal. The agent view now starts it with `CLAUDE_CODE_ENABLE_CFC=1` (what Claude Code asks for to connect at start-up) and reconnects the extension once the agent has started.
- **Dictating into a long message, the composer jumped back to its first lines and never came back to the caret**: the text you see is often drawn under the field (a dictated passage tagged, the dimmed preview, a passage being tidied), and that layer was only scrolled along when the field itself scrolled — drawn anew, it showed the first lines, and stayed there while the field, at its end, did not move. It now always shows the field's place. On macOS, the field itself also went back to the top each time it re-measured its height; it keeps its place. Scrolling up to read while dictating stops the field following your words, and scrolling back down to its end makes it follow them again.

## 1.0.26 — 2026-12-11

### Fixed

- **Claude in Chrome in the agent view**: it never loaded there, though it worked in the terminal — Claude Code turns it on by default (`/chrome` › Enabled by default) only in its terminal, not when CortX drives it. The agent view now starts it with that same choice, and **`/chrome`** is there too: on or off for this conversation (the agent restarts on the same conversation), whether the extension is connected, Reconnect.

## 1.0.25 — 2026-12-10

### Fixed

- **macOS: the agent view scrolled up by itself as you typed**, now and then, though read at its bottom: to fit its text, the composer is measured by collapsing it for an instant, which gave the conversation more room for that instant — and WebKit moved its scroll to fit, which stayed when the composer took its height back (with a composer of several lines). The conversation's place is now kept while the composer is measured.
- **macOS: the composer flashed between blurred and flat, and some code blocks kept no blur** (the long ones): WebKit loses a surface's blur when something inside it scrolls — the composer's text, a code block over 400 px, a card's questions, a wide table. On macOS (and Linux) the blur of these surfaces is now a layer of its own behind them, with nothing scrolling inside it. The forced layers of 1.0.23, which did not help, are gone.
- **macOS: a video wallpaper stopped for seconds or minutes**, then went on: the webview paused it now and then, or waited on a part of the file. A video that should play and does not is now played again, and one stuck on the same frame for 3 seconds asks for the file again from there.
- **Pasting several lines in a terminal**: at a PowerShell prompt on Windows, the first line ran at once (each line break of a paste is an Enter there). CortX now hands the paste to PSReadLine's own (Ctrl+V), which keeps every line in the prompt, to run together on Enter. With the input editor on (Settings › Terminal › Input & completion), a paste of several lines kept only its first line; it now goes to the shell as a terminal sends it (bracketed for bash, zsh and fish, so their prompt takes the lines in without running them).

## 1.0.24 — 2026-12-09

### Fixed

- **A video wallpaper showed through its own picture**: the picture (the thumbnail or the poster) stayed under the video, and at the wallpaper's opacity both showed at once. The picture now shows only until the video plays (or if it cannot), then the video alone is the wallpaper.
- **macOS: a blurred or frosted surface of the agent view lost its blur as the conversation scrolled** (a code block kept it only while scrolled inside): the surfaces that scroll with the conversation now take their backdrop again at each frame of a scroll, and no longer get a layer of their own; the title bar, the rail, the tabs and the composer keep theirs.
- **The Code material showed only on inline code**: the code of a block kept its own background, opaque in a Solid window and in the main window's dock, over the material. The code is see-through now when a Code material is set.
- **A setting's label was squeezed to a word a line** beside a wide control (Agent view look and its buttons, for one): the control now goes under the label when they do not fit side by side.
- **At the bottom of the agent view, the scroll went past the end and jumped back up**, and a scroll up from the bottom stuttered as it began: the ↓ button took room in the conversation (40 pixels gone as it hid at the bottom) and showing it drew the whole conversation again. It is out of the conversation's flow now, and draws only itself.

## 1.0.23 — 2026-12-09

### Fixed

- **macOS: blurred and frosted surfaces lost their blur now and then** while you scrolled or typed (the window's title bar and rail, the tabs, the agent view's cards, code, composer…): WebKit drops a surface's blur when it repaints it without a layer of its own. Each blurred surface now has one (macOS and Linux; Windows is not concerned).
- Tables in the agent view: the header row now touches the top of the table's frame (a small gap was left above it, and under the last row).
- **The agent view's scroll moved by itself as you typed**, at times, near the bottom: a pane shown again kept "the place you were reading" with no end, and a line taken by the composer pulled the view back to that old place. The place is now given back only while the pane settles, a moment after it shows.
- **The agent view pulled you back to the bottom while Claude was writing**, at times: a small scroll up (a trackpad, a gentle wheel) still counted as "at the bottom" for the first 80 pixels, so the next words brought the view back down, again and again. Now any scroll up of yours (wheel, trackpad, keys, the scrollbar, touch) lets go of the bottom at once, and the view follows the answer again only once you are back at the very bottom (or with the ↓ button).
- **A long card over the agent view's composer** (several questions from Claude, a long plan, a big command) ran off the view with no way to scroll it, its buttons out of reach. A card now takes at most about half the view: what it asks scrolls inside, its buttons stay in sight under it, and the conversation above stays readable. **Reduce**, in its corner, folds it to its title line to read what Claude wrote before answering; **Show** brings it back. The /skills, /plugins… panels are sized from the view too, not the window.
- **After an update on Windows, terminals opened in Windows PowerShell 5.1 instead of PowerShell 7** — another shell with another profile: no oh-my-posh prompt, none of your functions and aliases. Started by the updater, CortX could keep `system32` on its PATH but lose PowerShell 7's folder, and its repair only looked for `system32`. It now adds every folder of your PATH it lacks, and looks for PowerShell 7 where it installs (Program Files, the registry, the Microsoft Store) when the PATH does not have it.

## 1.0.22 — 2026-12-08

### New

- **Video wallpapers.** A theme can play a video over its picture: a file (MP4, WebM — kept relative to the themes or data folder when it is inside one), or a **YouTube link**, which CortX downloads with **yt-dlp** (fetched once; one video kept at a time, the next one replacing it; a badge shows the download), its thumbnail as the picture and preview. Set it in the theme studio under Wallpaper › Video, or in the theme file (`cortx.video`). Opacity, blur, fit, dimming and area apply as to a picture. Muted by default: **Video sound**, with a volume, in Settings › Terminal › Theme & window › Wallpaper. Paused while the window is hidden.
- **CortX in French.** Settings › General › **Language**: System (French when your system is, else English), English or Français. Every fixed text of the app follows at once, in every window — settings, the main window, the Terminal window, the agent view, the tools and utilities, notifications — and the Guide and the Changelog are in French too. What is dynamic (names, outputs, conversations), what is sent to Claude and what is written to files stay as they are; the CLI and the TUI stay in English. The settings search and the command palette find in both languages.
- **Plugins: a Marketplaces tab**, as in the terminal's /plugin: the marketplaces you install from, with their source; **add** one (a GitHub `owner/repo`, a URL or a folder), **update** one or all, **remove**. **Discover** draws the first 100 of the catalog's thousands of plugins; the search finds the others.
- **The side chat is now a tab of the side area**, beside the conversation, with the agent view's conversation and composer: no more sheet over the view (whose background let the conversation show through, its **New** button under the close cross). It keeps its tab once opened; `/btw <question>` opens it with the question.
- **Code blocks in the agent view wrap their long lines** instead of scrolling sideways, the rest of a line under its code (not under its number). Settings › Agents › Agent view › **Wrap long lines in code blocks**, on by default.
- **A theme can now carry every look setting of its page.** Besides the window, the tabs, the agent view and the wallpaper's opacity, blur and fit, it can suggest the **wallpaper's dimming, image size and area**, the **cursor** (shape, blink, in an unfocused pane), the **selection colour** and the **terminals' padding**. A new **Cursor and selection look** (Settings › Terminal › Theme & window) applies the theme's or yours, as the other looks do — a selection colour you had already chosen stays yours; the dimming, size and area now follow **Wallpaper look**. Each can be set in the theme studio, or from Settings with **Edit the suggestions** — whose confirmation lists only what will be written. The interface size stays yours alone.

### Fixed

- The Terminal window can be dragged by the empty part of its title bar on the right too (only the left part moved it), and by the space around the workspaces in the middle.
- **Dictation, sending before the text is final**: Send (the button as Enter) now always waits for Claude's tidy-up, even clicked the very moment the microphone stops; the status line offers **Send as is** to send it without waiting. At its full height, the composer follows the dictated words more surely (once more after the field has grown), unless you scroll it yourself.
- **After an update, the terminals found no command** until CortX was restarted by hand. Started again by its updater, CortX could lack variables a normal start has: on Windows the terminals' PATH, rebuilt from the registry, kept `%SystemRoot%\system32` and the like unexpanded. CortX now fills in what is missing at start, from the registry (Windows) or the user database (macOS, Linux), and notes what it had to fill in in `runtime/start-environment.txt` in its data folder.
- **Terminals restored at start could miss your profile** (zsh, bash, fish, nu): they all wrote the same start-up file at once, and a shell could read it while another had just emptied it. The file is now written whole or not at all, and only when it changed.
- **Slash commands and @ mentions in the agent view's composer sometimes picked another line than the first**: typed quickly, Enter took the line picked before; a list drawn under a resting pointer took the line under it. A new list now starts at its first line at once, and only a pointer that moves picks a line.
- The search field of the agent view's list panels now stays at the very top: the list no longer scrolls through a gap above it.
- **The agent view kept its bottom out of sight when the composer took a line**, at times; and a view just above the bottom was pulled down. Now a conversation exactly at its bottom stays there as the composer grows or shrinks, and one scrolled up even a little is left where it is.

## 1.0.21 — 2026-12-08

### Improved

- **Sub-agents in the agent view.** A sub-agent's conversation now shows the **messages the main agent sent it while it worked** (they were left out), and lays it out as a conversation: its **task** and the main agent's **messages** as cards, what it did, then its **report** as a card of its own. In the main conversation, a **message to a sub-agent** says to whom and shows what was said, and a **sub-agent's report** comes as a card ("Report from a sub-agent", folded when long, with a link to its conversation) — no longer like a message of yours. The sub-agent's sheet no longer blocks the conversation behind it: it scrolls, and a click there does not close the sheet.
- Messages you typed while the agent worked stay in the conversation when it is opened again.
- **The agent view's /skills, /plugins, /mcp and /agents panels, redone like the terminal's menus**: a search field first, filters by state and by scope (user, project, local, plugin, claude.ai, managed, built-in), one compact line per item with its switch, its details a click away. **Skills** come from Claude Code's own /skills menu: where each comes from, its cost in tokens, and its state — on, off, name only, only when you type it — changed as the terminal does. **Plugins** finally lists them (it said "No plugin loaded"): installed ones by scope, on or off, update, uninstall, and a **Discover** tab to install what your marketplaces offer, for you or the project. **Connectors** by scope, with what needs attention. /permissions and /hooks have a search too.
- **Claude in Chrome in the agent view**, as the Claude desktop app shows it: the browser's work of an answer gathered under one line — "Used Claude in Chrome · 23 actions · 2 min 42 s" — with a card under it: the site, "Chrome on your computer", the latest screenshot and the others beside it. Opened, every call is a row in words ("Opened mail.google.com", "Looked for “Create filter button”", the agent's own few words for a click), a batch as "Batch · 3 actions" with what it did, each row's screenshot at its end, and the words the agent wrote between them. While it works, the line says what it is doing.
- Terminals: scrolled up (Claude Code in its own interface, a long output), a **↓ arrow** at the bottom of the pane brings you back to the latest output, as in the agent view.
- A folded line of steps ("Read 3 files, ran 2 commands") shows the images its tools read as small thumbnails at its end, as the Claude desktop app does; a click opens them.

### Fixed

- Dictation: **Enter while the microphone listens** sent the text as it was — not tidied up by Claude, its dictated passages not marked, the microphone left on. Now the microphone stops and the prompt goes once the text is final (tidied when that is on, the passages dictated); the status line says so meanwhile.
- Dictation: at its full height, the composer did not follow the words being written; it scrolls with them now.

## 1.0.20 — 2026-12-06

### New

- **The TUI is new** (`cortx` in a terminal, CORT-61). Tabs for Scripts, Projects (with their services and scripts), Running (everything CortX runs now, whoever started it), Apps, Tools and Aliases; beside the list, the selected item's details and its **output** — read from its log, so a script started in the app shows its output there too, the current run or every run. The same keys on every tab (`Enter` its action, `r` run again or restart, `s` stop it — whoever started it —, `o` folder, `y` copy its command, `*` favorite, `/` filter as you type, `t` tag, `?` help), the mouse, and a quit that asks when something started there still runs. The **run form**: preset, each parameter by its type with its flag and description, extra arguments, and **where it runs** — the script's folder, here, or another —, what it will run live and what is missing; `Enter` on ▶ Run or `Ctrl+R`. Services start with a choice of mode and argument preset. No more crash on an accented letter, nor a terminal left broken after one.
- `cortx run`: `-P name=value` for a parameter, `--off`, `--last` (the last run, from the CLI, the TUI or the app), `--here` / `--in DIR`, `--dry-run`; the default preset applies; it runs in the script's own folder, its output on stdout and CortX's lines on stderr, what you type goes to the script, and **cortx exits with the script's exit code**.
- The app's **Run** dialog: where the script runs — its folder, the active terminal's, a project's, another —, what stops the run (a required parameter left empty, a bad number or choice, a missing folder), back to the defaults, a browse button for path parameters. A script's form gets **Runs in** and **Environment variables**.
- The CLI's commands answer to all their names: `create`/`add`, `delete`/`remove`/`rm`, `get`/`show`, `list`/`ls`.

### Changed

- A global script runs the same way from the app, the TUI, `cortx run` and the MCP server: the parameters' defaults, the default preset, the values given; in the script's own folder by default; and its last run is shared by all four. Started from the app, it gets your shell's environment (`PATH` from your `~/.zshrc` or `~/.bashrc`, the variables you export there) — a bot that ran from the terminal but not from the app now does.
- A service starts the same way from the app, the TUI, the CLI and the MCP server: the CLI and the MCP server added a mode's command after the base one (it replaces it, as in the app), and the MCP server and the old TUI ran it in the wrong folder.

- Agent view: a pasted image shows where you pasted it in your message — its marker stays in place as a pill (the picture on hover, the viewer on a click), and its thumbnail above carries its number. Claude always got it there; only the bubble did not show it.
- Agent view: Ctrl+C twice closes the GUI from anywhere in the view, not only from the composer (after a click in the conversation, say); with text selected, Ctrl+C copies.

### Fixed

- The command palette's **Run (defaults)** and a restarted script terminal ran the bare command, without the parameters' defaults nor the default preset.
- A script that could not start stayed "running"; a stopped one showed as failed.
- A project script's `{{SCRIPT_FILE}}` was left as is when run from the app.
- The CLI reported every storage error as `INTERNAL` (a missing tag, for one, is `NOT_FOUND`); `cortx voice models list` marks both models in use; no crash on a long accented alias command.
- Agent view: the GUI's conversations now show in Claude Code's own `/resume` in a terminal — after the first answer, while the GUI still has them open. CortX starts them the way the Agent SDK does, and `/resume` hides those; CortX only knew how to unhide an older kind, so none ever showed. An older one shows once you answer it again in the GUI.
- Terminal: a mouse selection in a running program (Claude Code, say) could not go past one screen — dragging up scrolled a little, then stopped short, and the text under it got mixed up. The block layout put the program's view back at the bottom as fast as the drag scrolled it, and the program kept redrawing the lines under the selection. While you select, the view now scrolls as far as you drag, and the program's output waits until you let go (30 seconds at most).
- Agent view, `/resume` showed no conversation of this folder (and said they were all elsewhere) when the GUI pane had opened before its shell said where it was: the pane kept no folder, and its agent started in CortX's own folder. The pane now takes its shell's folder (else your home folder), `/resume` lists the conversations of the folder the agent runs in, and its chip names that folder.

## 1.0.19 — 2026-12-06

### New

- Voice: **Tag dictated text** (Settings › Agents › Voice, on by default) — the passages you dictated go to the agent between `<dictated>` tags, so it can tell which words came from your voice and may be misheard. Nothing else is added to your messages: what the tags mean is in the guide. **Dictated text shows** sets how the conversation shows them — tinted (default), after a microphone, as plain text, or with the tags; the history and exports leave them out.
- Voice: **Versions of a dictation** can be turned off — no tint and no button on hover in the composer.

### Fixed

- Settings › Agents › Voice, **Runs on**: with two models in memory, their line squeezed the setting's name and hint into a narrow column, a word per line. The models now stack, one per line, beside the choice.

## 1.0.18 — 2026-12-05

### New

- Voice: the Local mode is now two — **Local realtime**, a realtime model whose text is the text, and **Local offline**, an offline model that writes out what you said when you stop (the whole of it at once when the model can take it; Parakeet in pieces cut at pauses), the best text. Meanwhile a **preview** shows what you say, dimmed at the caret, and the model's text takes its place: the web dictation (default), a realtime model of yours, or none. **Write phrases out at long pauses** (on by default): at each one-second pause the offline model writes out the phrase before it, so only the last is left when you stop.
- Voice: the **versions of a dictation** — hover text you dictated and a small button shows after it, with the live preview, what the model wrote and what Claude tidied up; one click puts that one in place (Ctrl+Z takes it back). Nothing shows otherwise, and the field stays yours to edit.
- Voice, **Tidy up with Claude** works with every mode but Built-in, and with Local offline it can be given the preview (**Give Claude the preview**, on by default): the words the preview heard differently go along, marked as a rougher recognizer's, for the names and terms the model misheard.

### Changed

- Voice: **Live text** is gone — Local realtime writes as you speak, Local offline shows a preview. Your local model moves to the mode of its kind.
- Voice, **Local** dictation: the recommended models are now two realtime ones — **Voxtral Mini 4B Realtime** (the most accurate, with a GPU) and **Nemotron Unified** (light, set to your language) — and two offline ones — **Voxtral Mini 3B** (the most accurate in French, with a GPU) and **Parakeet V3** (light, even on a CPU); Whisper Large v3 Turbo is not recommended any more.

### Fixed

- Voice: the caret no longer lags behind the text live dictation writes (it waited for the next render to move after a revised word).
- Voice, **Tidy up with Claude** on Windows: it failed with "Invalid setting source". Claude Code is now run directly (found on your PATH), not through `cmd`, which turned an empty argument into two quote marks; hooks off and tools denied go in a settings file of its own.

## 1.0.17 — 2026-12-05

### New

- Voice, **Local** dictation: **Voxtral Mini 3B** (Mistral, the most accurate in French here: Q8 5 GB, or compact Q4 3 GB), **Voxtral Mini 4B Realtime** (3.3 GB) and **Nemotron Unified** (NVIDIA, 740 MB, realtime, set to your dictation language — no drift into English), on the GPU through Vulkan on Windows and Metal on Apple Silicon. They run on transcribe.cpp, which now runs Whisper too (your downloaded Whisper models keep working).
- Voice: **Tidy up with Claude** (Settings › Agents › Voice, off by default) — when a dictation is over (Web or Local mode), Claude puts it right: punctuation, misheard words, hesitations (euh, hum), what you took back ("…non pardon…"), numbers and file names as written — without rewriting it; a second or two, the text dimmed meanwhile. Haiku by default (or Sonnet), through your Claude Code: no tools, not saved as a session. Its **Instructions** can be changed; **Context given** chooses what it is told to spell names right — the project's name, the git branch, file names, **Your words** (a list of your own, plus the corrected words of Words to correct). Only Claude gets that context, not the speech model.

### Fixed

- Agents: the conversations of GUI mode now show in Claude Code's own `/resume`, in the terminal. Claude Code leaves out the sessions it writes as started by its SDK, which is how the agent view runs it; once the agent view has closed them (the pane closed, CortX quit, or at the next start), CortX marks them as started from the terminal. The other way, the agent view's `/resume` already lists the terminal's conversations.
- Voice, **Local** dictation with an offline model (Parakeet, Whisper) and **Live text**: the text left when the microphone stops is now what live text wrote, word by word, with only the end written out by a last pass — not one pass over the whole dictation, which on a long one could drift into English and drop the end. With **Live text** off, a long dictation is written out in passes of 20 seconds at most, cut in its pauses.

## 1.0.16 — 2026-12-05

### New

- Voice, **Local** dictation: **realtime** models, built for streaming — they write out what you say as it comes, about half a second behind, instead of a recording once it is whole. **Nemotron 3.5 Streaming** (NVIDIA, 35 languages, set to your dictation language), compact (680 MB) or full (2.6 GB), on the GPU with DirectML on Windows. Each model now says whether it is **Realtime** or **Offline**; live text is always on with a realtime one.

### Changed

- Voice, **Local** dictation: the live text is now a preview, dimmed and dotted-underlined at the caret; when the microphone stops, all of it is written out again in one pass, in its place — a model hearing the whole of it writes it best. Clicking the microphone no longer takes the caret out of the field: the text goes where the caret was.

### Fixed

- Windows: a click on a CortX notification now brings CortX to the front, on the terminal or agent it is about; it did nothing before.
- Agent view: `/compact` (and `/clear`, `/init`) is always in the `/` list — it ran when typed but was not offered, when Claude Code left it out of one of its two lists.
- Voice, **Local** dictation with **Live text**: made-up syllables ("higg higgig…") no longer flash in or get written, words no longer go missing where a phrase was cut, and no "No." or "Yeah." appears out of silence. Live text now writes a word once the model has heard it twice the same way, cuts between words where it is quietest, and lets each pass hear the end of what is written already. With Parakeet, a pass that turned French into English is dropped.
- Voice: moving the caret yourself while dictating is told apart from the dictation's own writes more reliably: under load, the dictation could take its own writing for your move and go on at the wrong place.
- Release: the Windows build of 1.0.15 did not include the agents' background ring (the build stopped on the sidecars); the next version has it.

## 1.0.15 — 2026-12-04

### New

- Voice: a **Local** dictation mode — speech to text on this machine, free, offline, without a limit, written out as you speak (**Live text**, on by default: each phrase final at a pause). Settings › Agents › Voice lists the models (Parakeet V3, Whisper Large v3 Turbo and smaller Whispers) with their size on disk and in memory; download, choose, delete them there. They run on the graphics card when there is a way to it (DirectML or Vulkan on Windows, Core ML or Metal on macOS), else on the processor (**Runs on**: Automatic, GPU, CPU), leave memory after a while without dictation, and a list of **Words to correct** fixes what a model spells wrong. The catalog takes your own models too: a YAML file, or `cortx voice models add` — no update of CortX needed.
- CLI: `cortx voice models list / add / remove / path`.
- Agent view: **`/rc`** (`/remote-control`) works in GUI mode — Remote Control turns on and the panel shows the session's link and a QR code for the Claude app, with a **Remote** chip in the status bar while it is on.
- Agent view: **`/resume`**, as in Claude Code — the earlier conversations of this folder, searchable, to resume one in the pane; **All projects** lists the others, which open in a new tab in their folder.

### Changed

- macOS: CortX now needs macOS 10.15 (Catalina) or later — the local dictation's engine does.

- Agent mode: the grid shows only the agents (tabs where Claude Code or Codex runs, in the terminal or in GUI mode), no longer every shell of the scope; **Agents only** is gone from its filters. GUI tiles are shown at their own size instead of a scaled-down page, and tiles have no solid background any more: the wallpaper shows through, as in the usual view.
- Terminal: the scope menu (`…`) has a search field, and lists every active project under **Active** — not only the ones without a pill — then the others.
- Terminal: closing the last tab of a project's scope goes back to **Global** instead of opening a new shell in that project.
- Agents: a thin ring turns around an agent's dot while work it left runs in the background after its turn (a sub-agent, a background command) — on the tab, in the sessions list and on its agent-mode tile; the tooltip says how many tasks and which. The agent stays **your turn**: it waits for you all the same.
- Agent view: the image viewer closes on a click beside the image, no need to aim for the cross; a click near the left or right edge goes to the previous or next image when there is one, like the Claude app's viewer.

### Fixed

- Agent view: an image or GIF Claude writes over at the same path now shows its latest version (in new messages at once, in the ones above after the turn or when the window comes back to the front), instead of the version first read.
- Agent view: switching to another pane or tab and coming back no longer jumps to the bottom of a conversation you had scrolled up in: each pane keeps where you were reading (and one left at the bottom stays there, following new messages).
- Agent view: with a blurred or frosted **Code** material, a piece of inline code cut over two lines blurred the text of its whole paragraph. Inline code keeps the material's colour, without the blur.
- Agent view: a code block without a known language (an address, plain text) streamed in stayed at its first characters until the conversation was opened again; it now shows all of its text.

## 1.0.14 — 2026-12-03

### Changed

- Terminal: **Block layout** is now the default way to draw command blocks — each finished command a block of the page, continuous and full width, like Warp. **Overlay** is still in **Settings > Terminal > Blocks**. Settings saved before keep the mode they had.

### Fixed

- Agent view: a session opened again shows its model, effort and context in the status bar at once, before its agent starts (at your first message) — the last answer's model and tokens from its transcript, the effort and context window as CortX last saw them; hover says they are last known.
- Agent view: an answer shown in full keeps its **Collapse** at the bottom of the view while you read it (collapsing brings you back to its start), and a tool output opened with **Show all** has **Show less**.
- Info: the guide and the changelog scroll again, and read like documentation — the guide's contents on the left (with the parts of the section you are in), the text at a reading width; the changelog as a timeline, the installed version marked.
- macOS: the window buttons no longer sit on top of the CortX name and version in the main window's top bar.
- Agent view surfaces: with a material on **Code** other than Default, inline code no longer vanishes — it keeps its own shade (the theme's muted one, or the colour you chose) in that material, as the code blocks keep theirs. Transparent still leaves it without a background.
- Tab look: with a material on "Other tabs", hovering a split group in the rail no longer lights the whole group box — only the row under the pointer, as in CortX's own look.

## 1.0.13 — 2026-12-03

### New

- Agent view: **MCP Apps** — an MCP tool's own interface (SEP-1865) shows under its step, sandboxed; its tool calls and links are asked first, its messages go into the composer.
- CLI: **`cortx theme`** — `list`, `get`, `set` (`--mode dark|light|both`), `import` (a file or a folder) and `path`; in `cortx docs` too.
- Agent view: **export the conversation** as Markdown (view options › Copy as Markdown / Save as Markdown…): your prompts and the answers in full, each step in one line.
- Agent view: **find in the conversation** with `Ctrl+F` — every match highlighted, the count, `Enter` / `Shift+Enter`, `Esc`.
- Composer: what CortX writes itself (a suggestion taken, a recalled prompt, a command, a mention, an image pill erased, dictated words) is undone and redone with `Ctrl+Z` / `Ctrl+Y` like typing.
- Tab look: **Edit the suggestions**, as for the window and the agent view.
- **Tab look** (Settings › Tabs): what the current tab and the other tabs are made of, each a material with its colour, opacity and blur; a theme can suggest them (`cortx.tabs`, Theme Studio › Tabs), applied or not with **Tabs look**.
- Tab colours: a theme can set the palette a tab's menu offers (`cortx.tabs.palette`; else CortX's), and **+** in the menu picks any colour, kept among yours (listed in Tab look).
- Agent view: **copy on select**, as in the terminal — text selected in the conversation goes to the clipboard on release.

### Fixed

- Agent view: switching to the GUI mode (or back to a pane) lands at the very bottom of the conversation, and stays there as it keeps growing (history, highlighted code, images, the composer) until you scroll up; back in the terminal, it is at its bottom too.
- Copy on select no longer copies when you click to bring the window back: only a selection made by that gesture (a drag, a double or triple click) is copied — the one left from before the window lost the focus was copied again.
- Agent view: typing in a pane's conversation while its field has no focus writes into its composer; and coming back to a pane puts the caret where it was (or at the end), not before the text.
- Theme picker: no more lag while browsing. The window previews a theme once the pointer rests on its card (not for every card it crosses), going from card to card no longer repaints the saved theme in between, a preview leaves the system's window effect alone, its wallpaper shows at once as a small picture and sharpens when the full one is read, and fewer full wallpapers are kept in memory.

## 1.0.12 — 2026-12-02

### New

- Wallpaper: three more fits — **Stretch**, **Fit width**, **Fit height** (in the theme files too) — and an **Area**: the whole window (default) or the panes only, without the title bar and the rail.
- Wallpaper: **Image size** for Tile and Centre.
- Dictation: **Language**, Français (default) or English, in the settings.

### Fixed

- Wallpaper: Tile and Centre showed the picture at its raw pixel size (twice too large on a 2× screen); it is now its own size on the screen, scaled by **Image size**.
- Windows built-in dictation does something now: it opens Windows voice typing (Win+H), which types into the composer. Windows' speech API refused to run inside CortX (0x80131509).
- Dictation: what you erase or type while it listens stays as you left it — it goes on from your caret (moved or not) with only what you say next, instead of writing everything heard since the start again.

## 1.0.11 — 2026-12-02

### Fixed

- Dictation writes in the composer itself, at the caret where it started (after the text when the field had no caret, in place of a selection): the phrase being heard shows there and updates, each finished phrase stays.

## 1.0.10 — 2026-12-02

### New

- **Voice (experimental)**, Settings › Agents › Voice, off by default: dictate to an agent with a microphone in the composer — **Web** (the window's speech recognition) or **Built-in** (macOS dictation, Windows speech recognition) — and have answers read aloud with the system's voices (a Read button under each answer, or each answer as it ends; code and tables are not read).

### Fixed

- Agent view: URLs and file paths in the conversation show as links all the time (in the theme's link colour, as markdown links now are too), not only when hovered — paths once they are found on disk, as in the terminal.
- Settings › Terminal › Text: the Terminal window's zoom (Ctrl + / −) shows beside the font size — how far it is zoomed, the size on screen, and a reset.
- Agent view: a suggested prompt too long for the composer (a zoomed window, a narrow pane) no longer adds a horizontal scrollbar; it is cut with an ellipsis, in full on hover.

## 1.0.9 — 2026-12-02

### Fixed

- Theme suggestions no longer overwrite your settings: while **Window look**, **Wallpaper look** or **Agent view look** follows the theme, what the theme suggests is locked (choose **My settings** to change it; your own values are kept there), and what it does not suggest stays editable.
- Switching between **Theme's suggestions** and **My settings** asks first, listing each value that changes (from → to), instead of a comparison table always shown; **Use the theme's values** too, with an undo.
- The **Theme** material is now called **Default**: CortX's own look for the element, in the theme's colours (it never meant the theme's suggestions). **All to default** puts every agent view surface back to it, with an undo.
- Agent view: a table or code block set to a material keeps the header and inner background it has by default, so **Solid** and **Default** look the same.
- Agent view surfaces settings: the **from the theme** badge stays on one line, and the material choice is an even grid.
- Agent view: **Send now** on a queued message sends it (it ends the running turn and starts one for it) instead of making it vanish.

### New

- **Edit the suggestions** (Window, Wallpaper, Agent view, in Theme's suggestions): change what the theme suggests on a draft, then **Save to the theme** writes it into the theme's file after listing the changes. Never from My settings: the two stay apart.
- **Wallpaper look**: the wallpaper's theme values or yours, as for the window and the agent view.
- The **window** itself is set as a material: Tinted (desktop sharp behind), Blurred (the system's Acrylic, Mica or Vibrancy) or Solid.
- **Toasts** and the **agent prompt bubble** (Ctrl+G) take a material too (Tinted, Blurred by default, Frosted, Solid), with their own blur.
- Guide: the complete theme file format (every key, the `window` and `agentView` suggestions, where the themes folder is), next to *Materials*.
- `cortx docs` (the reference for AI agents) explains how to write a theme and every look setting; `cortx docs --guide` prints the app's full guide.

## 1.0.8 — 2026-12-02

### Fixed

- Buttons no longer stay lit (and a message's actions no longer stay shown) after the mouse has left: when the window loses the focus or the pointer leaves it, hover effects wait for the mouse to come back.

### New

- **Materials**: every see-through surface is made of a material, the same everywhere: **Theme**, **Transparent**, **Tinted** (sharp behind), **Blurred**, **Frosted** (stronger, brighter blur with a light edge) or **Solid**, and the settings show only the opacity and blur that material uses, with a preview.
- Agent view: **Settings → Agents → Agent view surfaces** (was *Agent view colours*) gives each surface its own card and material, with its own blur. The blur some surfaces always had (side panel, task list, task chips) can now be turned off (Tinted or Solid). Older colour, opacity and blur settings are read as Tinted or Blurred.
- Themes can suggest agent view materials, surface by surface (theme studio: **Agent view (suggested)**). **Agent view look** applies them or not, separately from the window look.
- Terminal window: the title bar and rail take a material (default Blurred, as before); themes can suggest one. **Window look** shows what the theme suggests, your settings and what applies side by side.
- Agent view: file paths, URLs and markdown links get the terminal's hover panel (**Open**, **Open folder**, **Copy**) and open with **Ctrl+click** (**Ctrl+Alt+click**: in their folder). A markdown link to a file opens it.
- Agent view: the model can be picked before the session has started (the models of the last session, else Claude Code's aliases); picking one starts it.
- Agent view: after a turn, Claude Code's guess at your next prompt shows greyed in the empty composer; **Tab** takes it into the field. On by default (Settings → Agents → Suggest the next prompt).

## 1.0.7 — 2026-12-02

### New

- Terminal themes can set more colours: the text under the cursor, the selected text, the selection when the pane is not focused, the scrollbar, panels and menus, the title bar and rail, borders, secondary text and the active tab (each worked out from the core colours when left empty). The theme studio has them under **More colours**.
- Themes can suggest window settings (opacity, backdrop effect, title bar and rail opacity and blur), never imposed: **Window look** (Settings → Terminal → Appearance) applies the theme's suggestions or your own settings; change one value yourself and it becomes yours, the theme's others kept; **Use the theme's values** copies them into your settings. The theme studio edits them under **Window (suggested)**.

## 1.0.6 — 2026-12-02

### Fixed

- The terminal theme picker no longer lags or freezes while scrolling: a theme's wallpaper was read in full (up to 24 MB) on the app's main thread for each card; it is now read in the background and shown as a small thumbnail.
- Agent view: an image Claude Code attaches itself (one you name with `@image.png`) shows again; only the text of its notes for the model stays hidden.

## 1.0.5 — 2026-12-02

### Fixed

- Agent view: a pasted image shows in the composer's text as a pill, as in the Ctrl+G prompt, instead of the bare `[Image #1]` text: hover it to see the picture, click it to open the viewer; it is erased whole with Backspace and stepped over by the arrows.
- Agent view: the numbers of a question's options (and of a workflow's phases) sit centred in their circles.

## 1.0.4 — 2026-12-02

### Fixed

- Agent view: what Claude Code writes in your place for the model — a skill's instructions, the note after an image is read, a compaction summary — no longer shows as a message of yours, live or in a resumed session.

## 1.0.3 — 2026-12-01

### Improved

- The Terminal windows have an interface size of their own (Settings → Terminal → Appearance), apart from the main window's (Settings → Appearance); each kind of window also remembers its own interface zoom.

## 1.0.2 — 2026-12-01

### New

- An interface size for all of CortX (Settings → Appearance, 80–150 %), with a zoom on top: `Ctrl+=` / `Ctrl+-` / `Ctrl+0` in the main window, the command palette in a Terminal window. The terminals and the agent view keep their own sizes.
- Agent view: a **Size** for the whole view (messages, composer, bars, panels — not only the text), whatever the interface's size; each pane's zoom still comes on top. It replaces the former text size setting.

## 1.0.1 — 2026-12-01

### New

- Agent view: Ctrl+C twice returns to the terminal, as in Claude Code's: the first one stops the turn (or clears the composer), the second, within a second, stops the GUI agent and shows the pane's shell again. With text selected, Ctrl+C still copies.
- Agent view: a pasted image goes into the text as `[Image #1]` where the cursor is, as in Claude Code's terminal, and is sent at that place in the message (deleting the marker drops the image). Its chip shows the picture larger on hover and opens it in the viewer on a click.
- Agent view: an answer whose table or code block scrolls in its box gets a **Show in full** button, which shows them whole (and **Collapse** to go back).

### Fixed

- Agent view: the model shows by its name ("Opus 5.5") instead of "Default (recommended)", in the status bar, the model menu, `/model` and the header; choosing a model by name no longer shows it as the default one.
- A table or a diagram shown full screen, and the confirmation before opening a link, now have an opaque background above everything, instead of letting the conversation show through and spreading over the sidebar.

## 1.0.0 — 2026-12-01

### New

- Agent view: a side area beside the conversation, with four tabs as in the Claude desktop app. Changes shows what the folder changed since the last commit, file by file; you can comment on any line and send the comments to Claude as one review, then commit (or let Claude write the message), push, or have Claude open the pull request. Plan shows the plan Claude proposed last, File reads a document in place (Markdown, code, images), and Preview shows a web page, with the local addresses mentioned in the conversation (such as the dev server Claude started). The session details move to a Session tab.
- Agent view: a Documents list in the side panel shows the documents Claude created or edited (Markdown, text, PDF, Office files, CSV, HTML, images, notebooks), newest first; a click opens one in the side area's File tab (PDF and Office files in their own app), another button shows it in its folder.
- Agent view: side chats. Ask a question about the work from the header button, `/btw` or `/btw <question>`; it is answered from a copy of the conversation so far and stays out of the main one.
- Agent view: open a sub-agent's own conversation from its step, its background task chip or the side panel; it updates while the sub-agent works, including in resumed sessions.
- Agent view: background tasks (sub-agents, background commands, workflows) show as chips over the composer with their running time and a Stop button; a click shows a task's prompt and progress, or a command's latest output. The side panel lists them in a Background tasks tree, and Esc no longer stops background agents.
- Agent view: a task the turn is waiting on can be moved to the background.
- Agent view: Claude's task list is pinned over the composer while Claude works through it, and shown in the side panel. A new setting (on by default) gives Claude its task-list tools in GUI mode.
- Agent view: queued messages, as in Claude Code. A prompt sent while Claude works waits in a queue shown under the conversation until Claude reads it; each one can be sent now (Ctrl/Cmd+Enter) or taken back to the composer (✕, or Up on an empty field).
- Agent view: copy, edit and rewind your prompts. Rewinding goes back to before a prompt in the conversation, in the code, or both.
- Agent view: a line starting with `!` runs as a shell command in the session's folder and its output goes into the conversation for Claude to read with your next prompt, like Claude Code's bash mode.
- Agent view: `@` mentions for files, folders and agents in the composer.
- Agent view: the `/` list shows every command Claude Code offers, with what it does. `/mcp`, `/model`, `/effort`, `/context`, `/skills`, `/plugins`, `/agents`, `/usage`, `/memory`, `/permissions`, `/hooks`, `/config` and `/fast` open panels of their own in the view.
- Agent view: a status bar under the composer with the context used, model, effort, permission mode, cost and git branch, each one clickable. Choose its items in Settings or from its gear, and show or hide it from the header.
- Agent view: an approval card for workflows, with the workflow's name, description and phases, a word on the usage it may take, and Once / Always / Deny.
- Agent view colours (Settings → Agents): a colour, an opacity and a background blur for your message bubbles, code, tables, cards, the composer and the side panel.
- Any terminal pane can start Claude in GUI mode from its floating actions or from the command palette.
- Toasts have an opacity setting (Settings → Notifications).
- Agent view: your plan's usage — this week and the last 5 hours, with when each resets — in the side panel's Session tab and in `/usage`, and as two optional items of the status bar.

### Improved

- The dock and the Terminal app are now separate, each with its own terminals; a terminal can no longer be sent from one to the other.
- The Terminal app opens from the main window's sidebar (under Workspace) instead of a small button in the dock, and is no longer marked as beta.
- GUI agents start with your own shell environment: on macOS and Linux the one your interactive shell profile sets up (with its PATH order), on Windows the current user and machine environment, including PATH changes made by installers since you logged in.
- In GUI mode, the pane's actions join the view's header in a single bar, and the Panel and Terminal switches are labelled.
- The composer and the Ctrl+G prompt bubble grow up to twelve lines or 40% of the pane, then scroll; the bubble now shows a scrollbar.
- Stopping a turn shows "Interrupted" instead of an error, and a prompt stopped before Claude answered goes back to the composer.
- Bypass permissions can now be chosen from the permission menu; the menu shows the mode the agent actually runs in, a refusal shows as an error, and the starting mode is shown before the first prompt.
- Toasts are opaque by default, so text behind them no longer shows through.
- The system's autocorrect is off by default in the agent composer and prompt (it can be turned back on in Settings → Agents); typing suggestions stay, accepted with Tab.
- Code shown as text across the app (code blocks, inline code) is displayed as typed, without ligatures.

### Fixed

- An agent whose turn has ended now shows as waiting for you, with its "done" notification, even while a background sub-agent, workflow or shell keeps running.
- Permission prompts and questions are detected right away from Claude Code's own status, including a question asked together with a sub-agent call and a request made by a background sub-agent; answering one of two parallel requests no longer hides the other.
- A CortX alias such as `cc` now works as the GUI agent command (on macOS it used to start the system's C compiler), and a command that does not start Claude Code says so.
- The composer's Stop button no longer disappears over a wallpaper or a see-through window.

## 0.17.1 — 2026-11-29

### Improved

- The Terminal window follows the new design: title bar, find bar, menus, banners, rail, tab strip, scope switcher, pane actions, grid tiles, the agent bar and the agent view take the new shapes and sizes, while keeping the terminal theme's colours.
- Accent-coloured checks, links and focus rings stay readable on terminal themes with a very dark accent.
- Text in the terminal settings, theme studio, history and launch dialogs is never smaller than 12 px.

### Fixed

- The title bar and rail blur setting works again in a themed Terminal window.

## 0.17.0 — 2026-11-27

### New

- CortX is redesigned: a top bar with a Ctrl+K search pill and the window controls, a new sidebar with a "Running" section, and the screen and terminal dock in one panel. The look is flatter (no glass, blur or card shadows) with larger minimum text. The accent colour (teal by default, or any colour) and the neutral tone are set per machine; the Halcyon and Classic skins are retired.
- Settings are rebuilt as list and detail pages with word search, shared by the main Settings screen and the Terminal window's panel: General, Appearance, Library, Shell & aliases, Agents, Notifications, Terminal (Shell & sessions, Text, Theme & window, Blocks, Input & completion, Keyboard & mouse, Tabs, History, Shortcuts, External terminal, Launch configurations) and Data.

### Improved

- Related settings are merged: block mode is one choice, the two "only when out of sight" switches are one, agent notifications live under Notifications, keyboard settings sit on one page and history settings on their own.
- Settings that no longer did anything are removed (default launch method, scan scripts on startup); older notification and dock theme settings are carried over automatically.

## 0.16.4 — 2026-11-26

### Improved

- GUI agents: closing a pane, tab or window whose GUI agent is running asks first, and so does quitting CortX, as for Claude Code running in a terminal.
- A GUI agent is named after its session (`/rename` or the automatic title) and shows its git branch in tabs, the grid and notifications.

## 0.16.3 — 2026-11-26

### Improved

- A pane in GUI mode counts as an agent everywhere: tab icon, status colours, grid, inbox and notifications.
- The agent view shows Markdown as the Claude desktop app does: italics, syntax-highlighted code, conversation-sized headings and lists, and links that open in your browser.
- Image paths named in a message show as thumbnails under it.
- Each GUI pane has its own zoom (Ctrl+= / Ctrl+- / Ctrl+0, or Ctrl+wheel).
- A view options button in the pane header holds zoom, width, line spacing and the session's permission mode (moved out of the composer). New settings for line spacing and the permission mode GUI agents start in; the conversation column is wider by default.

### Fixed

- Switching between terminal and GUI mode on a session with no message yet no longer fails with "No conversation found".
- Block layout: coming back to a pane no longer scrolls a long conversation to its very top.

## 0.16.2 — 2026-11-26

*Includes 0.16.0 and 0.16.1, which were not published complete.*

### New

- Agent panes can now run Claude Code in two modes: in the terminal as before, or in a new GUI mode where CortX drives Claude Code directly and shows the conversation. Answers stream in, tool calls fold into steps with diffs, to-dos and plans, and permissions, questions and plans are answered from cards. Switch a pane with its button or Ctrl+Shift+M; the session closes in one mode and resumes in the other.
- GUI mode composer: send prompts with images, interrupt Claude, choose the permission mode.
- GUI mode side panel, as in the Claude desktop app: model, mode, folder, git branch, version and session; a context meter; cost and turns; to-dos; sub-agents and what they are doing; background commands; changed files with their +/− counts (open in the editor); images; web sources; MCP connectors. It sits beside the conversation, or over it in a narrow pane.
- Images in prompts and tool results are shown as thumbnails, as are local images in Claude's Markdown; a click opens a viewer with zoom, drag and arrows between images.
- New settings: the GUI mode command, the mode new agents open in, and the view's background, font, text size and width.

### Improved

- The Agents section of the main window is now a simple history by project, one line per session.

### Fixed

- Build fixes for the command-line tool, macOS and Windows.

## 0.15.21 — 2026-11-26

### New

- Agent prompt: a thin status bar under a terminal running an agent shows its state, what it is doing and any draft waiting to be sent; a click opens the prompt bubble (like Ctrl+G) and the paperclip attaches files. It can be turned off in Settings → Agents.

### Improved

- Agent prompt: right after sending a prompt, Esc in the bubble goes to Claude Code; if Claude Code hands the queued prompt back, it returns to the bubble with its attachments instead of Claude Code's own input.

### Fixed

- Stray `^[[I` / `^[[O` characters no longer appear in the shell when focus moves.
- Block layout: finished blocks can be selected again, and a selection dragged into the running block copies up to where the pointer is.

## 0.15.20 — 2026-11-25

*Includes 0.15.19, which was not published.*

### Improved

- Agent prompt: a pasted or dropped image goes into the text at the caret as an `[Image #N]` bubble and is sent in place, as in Claude Code; the bubble is edited as a single character.
- Agent prompt: no more bar under a terminal running an agent (the terminal is no longer resized when an agent starts); Ctrl+G opens the prompt bubble over the terminal's last rows. The bubble's colour and opacity are settings.
- Block layout: box-drawing and Powerline characters in finished blocks are drawn to the cell, so two-line prompts and separators join up.
- Block layout: selections reach the pointer's column and cover whole rows, as in a terminal.

### Fixed

- The first Ctrl+G now puts the caret in the prompt bubble.
- Block layout: clicking in an agent's conversation no longer throws the list back to the bottom.

## 0.15.18 — 2026-11-25

### Improved

- Agent prompt: the editor grows out of its bar instead of opening a second field, and opening it never resizes the terminal.

### Fixed

- Block layout: typing works again when the prompt comes back after a command.
- Block layout: an agent that redraws its screen (Claude Code on a resize) is no longer cut in two blocks.

## 0.15.17 — 2026-11-25

### New

- Agent prompt: a Warp-style editor for a terminal running Claude Code or Codex (Ctrl+G or a click). Write multi-line prompts (Enter sends, Shift+Enter adds a line), walk your earlier prompts with Up/Down, keep a draft per terminal, and attach images (paste) and files (drop or pick). It steps aside on a permission prompt; a setting turns it off.

### Improved

- Block layout: smooth scrolling with no snap-back at the bottom, an overlay scrollbar so blocks reach the pane's right edge, hover and selection over the whole block, and no line under a pinned command.

### Fixed

- Block layout: a program switching to full screen no longer gets resized, and a running agent no longer makes the list jump.

## 0.15.16 — 2026-11-24

### Improved

- Block layout: the block list runs edge to edge of the pane.

## 0.15.15 — 2026-11-24

### New

- Terminal: a new block layout (Settings → Terminal → Command blocks → Block layout: Classic or Blocks, switchable live). Each command and its output becomes a native, scrollable block as in Warp, while full-screen programs such as vim or htop get the whole pane. Blocks can be folded and filtered, keep their command pinned while you scroll, have a hover toolbar and menu, and support Ctrl+Up/Down selection, native copy, links, find highlights and inline images, even with very long output.

### Improved

- The Terminal window's scope switcher shows at most four project pills (the current one always included); the others are in the "…" menu, which shows how many are hidden and lists the most active first.
- Block toolbars take the square shape of the pane's actions.

## 0.15.14 — 2026-11-16

### New

- macOS: programs run in the terminal can use the microphone, so Claude Code's voice mode works.
- Grid tiles show their session at a readable text size, cropped around the cursor (Settings → Agents → Tile text size; "Whole page" keeps the old shrink).
- Agent toasts can appear in any corner or edge of the window (top right by default).
- Settings → General → Updates: the current version, a check on demand, and the install with its progress.

### Improved

- The scope switcher no longer covers the title bar's buttons in a narrow window; project pills that do not fit go to the "…" menu.
- A failed update download now says why.
- Release downloads are provided for Windows and macOS; Linux remains supported when built from source.

### Fixed

- An agent's "done" notification shows its last reply, not the one before.
- The in-app update downloads again.

## 0.15.13 — 2026-11-11

### New

- A setting to hide the rail entirely in agent mode (off by default).

### Improved

- Grid tiles keep each session at its full size and show it scaled down, so entering the grid no longer squeezes Claude Code's output into a narrow column (setting: Tiles keep the session's size).
- Terminals are resized once the window stops moving, not at every width on the way.
- The session list beside an opened tile is gone: the rail shows what each agent is doing instead (Settings → What a tab shows → Agent activity).
- The grid's View menu moved to the title bar.
- The idle agent dot is easier to see.

### Fixed

- No more burst of agent notifications when CortX starts, no repeats for an agent flickering between two states, and an interrupted turn is no longer reported as needing you.
- Each version now has a single release with all its downloads.

## 0.15.12 — 2026-11-11

### New

- Agent mode, per Terminal window (the robot button or Ctrl+Shift+G): a grid of every terminal as live tiles, a title-bar counter and inbox of the agents that need you, a View menu to sort, filter, group by project and choose what a tile shows. Off, the Terminal stays the plain one.
- Agent states: working, needs you (a question, a plan or a permission prompt), done but not seen yet, and idle, each with its own colour (customisable in Settings → Agents). They are read from the agents' own files and output only.
- Notifications when an agent needs you or is done, each with its own switch.
- New agent (Ctrl+Shift+A): a terminal that starts `claude`, or a command of your choice such as an alias.
- Jump to the next agent that needs you with Ctrl+Shift+J.
- Ctrl+V with an image pastes it into Claude Code, and a file dropped on an agent goes into its prompt.
- Grid tiles take the keyboard and the mouse (a setting, on by default).
- The CLI can now set everything the app and the MCP server can: tool links, notes and replacements, app details, project scripts (`cortx project script`), service arguments, script parameters and presets (`cortx script detect-params`), alias options, and any setting (`cortx settings set`). An empty value clears a field.

### Fixed

- A click that brings the focus back to a terminal no longer copies the old selection again.
- Closing a detached Terminal window now closes it and its tabs (asking first if something is running).
- A `cd` into another project moves the tab, and the window's scope, with it, including Git Bash, Cygwin and WSL style paths.

## 0.15.11 — 2026-10-26

### Improved

- Windows: an alias shim is now a small `.exe` launcher instead of a `.cmd` script, so arguments reach the tool exactly as typed (multi-line text, `%`, `&`, `^` and `!` included). Existing shims are converted the first time the app starts.

## 0.15.10 — 2026-10-02

### New

- The project sections of the Terminal rail can be reordered by dragging their header; the order is kept, shared by every Terminal window, and followed by Ctrl+1…9 and Ctrl+Tab.

### Fixed

- File paths containing a space, and paths a program wrapped over two rows, are underlined and open as one link.

## 0.15.9 — 2026-09-24

### Improved

- An agent at work shows a pulsing violet dot and an idle shell a still grey one, instead of the same green; the state reads "Working", every dot has a tooltip, and the dock no longer shows an endless spinner for an agent.

### Fixed

- The Terminal window no longer opens blank when a zoom level saved by an older version is still stored.
- macOS: ⌥ types its character in the universal prompt (for example `\` on French layouts) and dead keys work there; ⌥←/⌥→ move by word in the plain terminal instead of printing `;3D` / `;3C`.

## 0.15.8 — 2026-09-15

### Fixed

- A Terminal window opened with `cortx terminal` restores its saved sessions instead of showing "Terminal not found" in every tab, and two windows restoring at once no longer give a tab two shells.

## 0.15.7 — 2026-09-14

### Improved

- Opening the Terminal brings up every Terminal window that holds a tab; the first window's title bar shows how many others hold sessions, with a menu to bring one forward.

### Fixed

- The dock's counters only count the dock's own sessions.

## 0.15.6 — 2026-09-14

### New

- The size, position and maximized state of the main window and every Terminal window are remembered between launches.

### Improved

- The terminal zoom is kept in the settings ("Window zoom" in Settings → Text), so it is the same in every build.
- A path clicked in the terminal is shown with consistent separators, "Open" uses the default program for anything that is not text, and an executable is shown in its folder rather than run.

### Fixed

- "Open folder" on a clicked path works again and selects the file.

## 0.15.5 — 2026-09-12

### Fixed

- A tab's context menu no longer stretches to fit a long folder path.

## 0.15.4 — 2026-09-12

### New

- Theme studio: create and edit terminal themes in the app, without touching the YAML. Start from an image (five themes are proposed from it) or from a colour, see a live preview, and get a warning for every colour that is hard to read. Open it from the theme picker (New theme, or the pencil on a theme; bundled themes can be duplicated).
- A full colour picker (saturation square, hue and alpha sliders, eyedropper), also used for the app accent and the terminal selection colour.

### Improved

- The universal prompt wraps a long command onto the next rows instead of scrolling sideways, and a click anywhere in it places the caret there.
- Themes generated from an image always have readable text and accent colours.

## 0.15.3 — 2026-09-12

### New

- A terminal tab follows the project you `cd` into (on by default), and moves to "No project" outside every project. The tab menu has a Project submenu to pin a tab to a project or give it back to automatic.

### Fixed

- The Terminal window's shortcuts (such as Ctrl+Shift+T and Ctrl+Shift+D) work again while typing at the prompt.
- A block's card no longer stops one row short of the block.

## 0.15.2 — 2026-09-11

### New

- Secrets are masked before commands are saved to the history (tokens, passwords, API keys, authorization headers, credentials in URLs, private keys), and a button cleans the history already saved, after a clear warning that it cannot be undone.
- Terminal settings show which values you changed (a dot per setting, a count per group and section), and each setting, group or section can be reset to its defaults, with a confirmation and an undo.
- Command blocks: a card behind each block in the Terminal window, a sticky header showing the command of a long output, a jump-to-bottom button, and selection of several blocks with Shift.
- Terminal completions know your CortX aliases: they are offered with their expansion, and the flags of the aliased program are completed.
- Shell integration for Nushell.
- A banner explains when a shell is not supported by the shell integration and what that terminal lacks.
- New settings: history size limit, minimum contrast ratio, screen reader mode and inactive cursor style.
- An overview ruler next to the scrollbar marks failed blocks and search results.

### Improved

- New defaults: the input line is pinned to the bottom, the font size is 13 and the scrollback keeps 25,000 lines.
- Links now open with Ctrl+click (Cmd+click on macOS), so a plain click selects text as in any terminal; Ctrl+Alt+click shows the file in its folder.
- Font suggestions only list fonts that can work on your system, missing fonts are detected more reliably, and the warning explains how to fix it.
- The terminal follows the system's reduced-motion preference (smooth scrolling, bell, toolbar animation).
- Glyphs wider than their cell, common in Nerd Fonts, are scaled to fit.
- The command history is no longer emptied when it reaches its size limit: the oldest half is trimmed instead, and older archives are read again. Suggestions stay fast on a large history.
- The scrollback restored when a window reopens now matches the scrollback setting.
- The sidebar's bulk close buttons only close terminals of this window's dock and say what they leave elsewhere.

### Fixed

- Hyperlinks declared by programs (OSC 8) open in the system browser instead of showing a warning dialog.
- The completion menu had no background.
- A launch configuration written on Windows keeps its shell integration when opened on macOS or Linux.

## 0.15.1 — 2026-09-11

### New

- Command history view (Ctrl+Shift+H or the palette): search your past commands and filter by project, folder, failures or duration; rerun, put back at the prompt or copy. The git branch is now recorded with each command.
- With the input editor on, Ctrl+R opens the history view and ghost suggestions and the completion menu keep working.
- Terminal bell: visual (default), audible or off.
- Font ligatures setting (off by default).
- Scrollback size setting.
- Find bar: regular expression and whole word options.
- Clipboard access by programs (OSC 52) is now a setting, denied by default, with a notice when a program is refused.
- Ctrl+Tab can follow the order of recently used tabs.
- Rail project sections fold with a click on their header, remembered per window.
- A tab's colour now tints the whole tab (the side bar is an option).
- A hover panel on links shows the target with Open and Open folder buttons.
- macOS: a setting for the Option key (by default it types your layout's characters, such as `[ ] { } | @ # \ ~`, while Option+B/D/F/V/Backspace keep moving by word).
- Failed blocks are tinted red (a setting), and the selected block is clearly framed.
- The dock can follow the terminal theme fully (three dock theme modes).

### Improved

- Terminal settings open over the whole Terminal window, and Ctrl+, toggles them.
- The panes of a split show as rows inside their tab, each with its own close button and menu.
- New tabs open next to the current one, and closing a tab returns to the tab you used before.
- Block spacing defaults to Comfortable, and changing it applies to terminals already open.
- Terminal settings are reorganised, and the default external terminal is CortX's own Terminal window on every platform.
- The font field warns when the font is not installed and suggests fonts for your platform.
- Find no longer freezes the window on a large output.
- Services and scripts find the project's own tools (such as `vite` or `nodemon` in `node_modules`), and on macOS and Linux the tools on your login shell's PATH.
- Bulk closes in the Terminal windows ("Close others", "Close all in project") cover every Terminal window and say so before closing.
- Zooming with a trackpad is smooth instead of jumping.

### Fixed

- macOS: Ctrl+V reaches the terminal, so pasting images into Claude Code works; AltGr+V works on Windows and Linux.
- The block toolbar is no longer hidden by right-hand prompts or by the pane's buttons, and block dividers are placed correctly after commands ending with blank lines.
- Clicking a link now always works, and a missing editor is reported instead of failing silently.
- The link panel no longer disappears when the pointer moves onto it.
- A new tab no longer inherits the agent status of a terminal that was closed.
- Tab number badges no longer stay visible after Ctrl is released, and the 9 badge is on the last tab.
- The "Shell integration here" submenu opens again.
- The dock's "Close all terminals" no longer closes terminals in other windows, "Move to window" no longer lists empty windows, and empty windows no longer reopen at startup.
- Dragging a tab no longer stretches it.
- Ctrl+R works in the dock.
- A tab closed from another window no longer leaves a dead pane behind.
- The shell integration installed by an older CortX no longer overrides the current one.

## 0.15.0 — 2026-09-05

### New

- Command blocks: each command and its output form a block with a divider, a status bar showing the exit code, and a hover toolbar and menu to copy the command or output, run it again, fold it or scroll to its ends. Ctrl+Up/Down jumps from block to block.
- Smarter completions: suggestions ranked by frequency, folder, project and success; completion of flags and subcommands learned from `--help`, git branches, `package.json` scripts and file paths; a completion menu on Ctrl+Space; and suggestions taken from what the last command printed (such as git's set-upstream hint or a session resume id). Risky commands are never suggested.
- Universal input editor (beta, off by default): type your command in an editor over the prompt, and optionally pin the input line to the bottom of the pane.
- Detach a tab into its own Terminal window, from its menu or by dragging it out of the window.
- Agent-aware tabs: a tab running Claude Code is named after its session, shows its icon and whether it is working or waiting for you; an Agents filter in the scope switcher shows only those tabs.
- Choose what a tab shows (folder, running command, status, agent); tab numbers appear while Ctrl is held.
- Shell integration inside sub-shells (ssh, Docker, WSL…): a banner offers to set it up when one starts.
- Inline images: iTerm2 images now display, and Kitty graphics are supported.
- File paths in the output are clickable and open in your editor at the right line.
- Closing a tab, a pane or CortX while a command is running asks first and names the commands; busy terminals are interrupted and given time to stop cleanly.
- "Close all", "Close others" and "Close all in project" in the rail and the tab menu.
- Copy on select, Shift+Enter (and Ctrl+Enter) for a new line in Claude Code, and smooth scrolling.
- Terminal themes can use gradient backgrounds, themes dropped in the themes folder appear without a restart, and the theme picker is a visual gallery with Dark and Light tabs.
- Terminal settings open inside the Terminal window (Ctrl+, , title-bar button or palette).

### Improved

- Notifications: by default only failed commands in a terminal you cannot see are notified, editors, agents and other long-running programs are muted (editable list), and each command is notified once.
- Command blocks get more space between them (Comfortable spacing) and clearer dividers.
- A tab holding a split shows its panes as a group in the rail and the tab strip.
- A dragged tab stays visible over other Terminal windows, and split dividers are thinner.
- The theme picker has a "Themes folder" button instead of delete.
- Starting CortX no longer opens the Terminal or starts its shells; sessions come back when you open the Terminal.
- Alt+←/→ move by word inside a split instead of switching panes.
- The tab group without a project is named "No project".

### Fixed

- Windows installer: installing or uninstalling CortX no longer wipes a long user PATH.
- Ctrl+V no longer pastes twice.
- Output of programs like fastfetch no longer drifts upwards.
- The input caret is visible, and can be placed by clicking on the prompt.
- Inline suggestions use the terminal's font and line up with the text.
- A theme file copied into the themes folder by hand now loads.
- Saving Settings no longer drops terminal settings the form does not show.

## 0.14.3 — 2026-09-03

### Fixed

- What you type now appears on the prompt line, not a few lines above it, when your shell profile prints a lot at startup or a session is restored.

## 0.14.2 — 2026-09-03

### Fixed

- Windows PowerShell 5.1 no longer shows an error at every prompt with the shell integration.

## 0.14.1 — 2026-09-03

### Fixed

- A setting value written by a newer CortX no longer prevents the app or the `cortx` command from starting.

## 0.14.0 — 2026-09-03

### New

- Agents (beta): a new section that finds your Claude Code and Codex sessions, attaches each one to its CortX project, and shows its state, title, branch, last exchange and age. Open a session to read its transcript, resume or fork it in your terminal, annotate it (name, tags, status, pin, hide, notes), or create a project from its folder. Sessions are grouped globally or by project, with Active, Recent and All views, and an Agents tab appears in each project. The CLI gains `cortx agents list` and `cortx agents show`.
- A real terminal behind every tab: colours, progress bars, prompts, full-screen programs and keyboard input work as in a standalone terminal, with inline images. A "New terminal" tab opens an interactive shell in the project folder, and the shell is configurable.
- New look: a redesigned interface with a new title bar, a sidebar grouped into Workspace and Library with a live Activity tree (collapsible with Ctrl+B and resizable), and the terminal dock inside the main column. A Classic skin keeps the previous look, and Settings → Appearance sets the style, accent colour, corner radius and font.
- Terminal window (beta): a dedicated window for terminals with a sessions rail grouped by project (or a tab strip), a global or per-project scope, tabs with splits, its own command palette (Ctrl+K) and Warp-like rebindable shortcuts (Settings → Shortcuts). Open it from the app or with `cortx terminal [--project]`.
- Shell integration: tabs follow the current folder, show when a command runs and how it ended, and a long command finishing out of sight sends a notification. Commands are recorded in a history that feeds inline suggestions (→ to accept).
- Session restore: terminal tabs come back in their last folder with their scrollback.
- Launch configurations: save a set of tabs and commands and run it from the project page ("Open a dev session"), the Terminal window, the palette or `cortx terminal --layout <name>`; edit them in Settings as a form or YAML.
- Terminal themes (Warp format): 8 bundled, import a file or a whole folder, live preview, separate light and dark themes, wallpapers with opacity, blur, fit and dimming, window transparency with acrylic, mica or vibrancy effects, and cursor and padding settings.
- Terminal: find bar, maximize pane, reopen closed tab, duplicate tab, rename, pin and colour tabs, reorder tabs by dragging, copy path and open in Explorer, paste a file's path by dropping it, Ctrl+wheel and Ctrl+=/−/0 zoom (remembered), and a thin scrollbar.
- "CortX Terminal" is available as the external terminal.
- New terminal text settings: renderer, font, size, weight, letter spacing, line height and selection colour.

### Improved

- Settings are organised in tabs with a search box, and every change is saved automatically.
- The "stopping services" dialog only shows when processes are actually being stopped.
- The sidebar no longer repeats the logo and name already in the title bar.

### Fixed

- The last line of a terminal pane is no longer cut off.
- Terminal wallpapers no longer disappear, and inline suggestions appear at the cursor.
- Terminals started from CortX no longer show a nested-session warning in Claude Code.

## 0.13.0 — 2026-08-10

### New

- Favorites: star any project, script, tool, app or alias. Favorites come first in every list and in the command palette, and each view has a Favorites filter.
- Utilities: a new section of everyday tools, also reachable from the command palette:
  - ID & secret generator (UUID, ULID, nano IDs, passwords, custom formats);
  - case converter and slugify, regex tester, text diff, colour converter and palette generator;
  - image resize and convert, compression, icon set, metadata removal, crop, and a QR code generator;
  - ZIP archives (built in) and 7z, tar and gzip archives with passwords through 7-Zip;
  - PDF compression (qpdf and Ghostscript) and video tools (ffmpeg).
- Files can be dragged and dropped onto each utility.

### Improved

- A script's working folder is now optional when running it, with a button to use the script's own folder.

### Fixed

- Clearing a status field now actually removes the status.

## 0.12.1 — 2026-08-09

### Fixed

- PowerShell: an alias whose command starts with a quoted path no longer breaks every alias.

## 0.12.0 — 2026-08-08

### Fixed

- Scripts whose path contains spaces now run correctly, including for parameter detection and extra arguments.

## 0.11.4 — 2026-06-13

### Fixed

- Windows: opening Settings no longer flashes a console window or freezes the app.

## 0.11.3 — 2026-06-13

### Improved

- `cortx alias get` and `cortx alias list` show whether an alias has a shim, and `cortx docs` explains when to enable one.

## 0.11.2 — 2026-06-13

### New

- Alias shims: an alias can be turned into a real launcher file so it can be called from any program (AI agents, scheduled tasks, non-interactive shells), not only from your shell. Enable it per alias in the app, the CLI (`--shim`, `cortx shim`) or the MCP server; Settings → Alias Shims adds the shim folder to your PATH in one click.

## 0.11.1 — 2026-05-28

### Improved

- CLI: `cortx script create/update` can set a script's file path and colour, and `cortx service update` can change modes, argument presets, port, colour and environment variables.

## 0.11.0 — 2026-05-23

### New

- CLI: start, stop and follow processes: `cortx service start/stop/status/logs`, `cortx project run/stop/status/logs`, `cortx run --detach`, `cortx stop`, `cortx logs` and `cortx ps`.
- The app, the CLI, the TUI and the MCP server now see the same running processes: a service started in one can be listed, followed and stopped from another, and starting it twice is refused.
- `cortx mcp serve` starts the MCP server.
- CLI: `--name` and `--path` filters on list commands.
- CLI: errors include "Did you mean…?" suggestions, and are structured JSON with stable codes when `--json` is used.

### Improved

- `cortx project list --json` returns a compact list by default; add `--include` to get services, scripts and env files.
- `cortx --help` points AI agents to `cortx docs`, and `cortx` without a terminal prints that hint instead of hanging.
- Environment variable values from `.env` files are hidden in CLI output, MCP results and exports.

### Fixed

- CLI output no longer contains colour codes when piped or captured (`NO_COLOR` and `--no-color` are respected).

## 0.10.0 — 2026-05-17

### New

- Command palette (Ctrl+K / Cmd+K): find and act on apps, tools, projects, services, scripts and shell config. Each entry has a main action and secondary shortcuts (open in CortX, open folder, open in VS Code, open config, open homepage) listed in an actions panel, and `@tools`, `@apps`… restrict the search to one category.
- A global shortcut (Ctrl+Shift+Space by default, changeable in Settings) opens CortX and its palette from anywhere.
- Tray icon: closing the window hides CortX to the tray so services keep running; the tray and the title bar menu offer "Quit CortX".
- TUI: open a tool's install location, homepage or config, launch apps, and open a project to start and stop its services and follow their output.
- Services show every port they listen on, detected from the system instead of guessed from their logs.

### Improved

- Long names, paths and descriptions no longer push buttons off screen; they are shortened with a tooltip.
- The TUI is readable on light terminal themes.
- The "Recent Projects" sidebar section and the unused script groups are removed.

### Fixed

- A service's port can be cleared.
- Duplicate buttons in terminal panes are removed.
- Linux build fix.

## 0.9.0 — 2026-05-04

### New

- CortX is available on macOS (Apple Silicon and Intel) and Linux, in addition to Windows.
- On macOS, the tool scan also finds Homebrew formulae and casks.

## 0.8.5 — 2026-04-18

### New

- `cortx docs` prints the complete CLI documentation, written for AI agents.

## 0.8.4 — 2026-03-22

### New

- A complete CLI: create, read, update and delete everything (scripts, projects, services, tools, aliases, apps, tags, statuses, settings), plus export, import and backup, with a global `--json` flag, lookup by name or id, and delete confirmation (`--yes` to skip).

## 0.8.3 — 2026-03-20

### New

- Shell config entries have an execution order, to control where they appear in `cortx init` (for example so a prompt hook is not overwritten).

## 0.8.2 — 2026-03-16

### New

- Full export and import of projects, scripts, tools, apps, shell config, tags, statuses and settings, with a preview to choose what to import.
- Git backup: set a repository in Settings and back up and push all your data in one click.

### Improved

- Settings has a sticky save bar.

## 0.8.1 — 2026-03-15

### Improved

- "Aliases" is renamed "Shell Config", with an icon per type.
- Scripts, Tools, Apps and Shell Config can be sorted by name or creation date, and Projects filtered by status.
- Long commands are shortened in alias cards.
- The MCP server can set the config paths of tools and apps.

### Fixed

- The MCP server uses correctly capitalised status names.

## 0.8.0 — 2026-03-14

### New

- Three alias types (function, script and init), setup and script code per shell, and aliases linked to a tool, shown on the tool's page.

### Fixed

- Long alias commands no longer overflow.

## 0.7.0 — 2026-03-12

### New

- Apps: register desktop applications with their executable, launch arguments and config paths, and launch them from CortX.
- Custom statuses with colours for projects, scripts, aliases and tools, with sorting of projects by status.
- Projects can have a documentation link.
- TUI: Projects and Apps tabs.
- The MCP server and export/import cover apps and statuses.

### Fixed

- Choosing a category or status in a form no longer closes the dialog.

## 0.6.0 — 2026-03-11

### New

- Shell aliases: define aliases once and use them in every shell, from the app, the CLI (`cortx alias`, `cortx init`), the TUI and the MCP server, with setup instructions in Settings.

## 0.5.2 — 2026-03-11

### New

- The app, the TUI and the MCP server stay in sync: a change made in one appears in the others right away.
- The MCP server is installed with the app.

## 0.5.1 — 2026-03-10

### New

- An MCP server gives AI assistants access to all of CortX: scripts, projects, services, tools, tags, processes, discovery and settings.
- Tags with names, colours and order replace folders and categories, for projects as well as scripts and tools; manage them in Settings.
- Scan installed tools from Scoop and Chocolatey and choose which to import.
- CLI: `cortx scripts`, `cortx tools` and `cortx tools --scan`; the TUI has Scripts and Tools tabs, coloured tags and a tag filter.

### Improved

- "Dashboard" is renamed "Projects".

## 0.5.0 — 2026-02-27

### New

- Tools: keep track of your CLI tools, configs and environment components, with config paths (open in VS Code or the file explorer), install location, homepage and documentation link.
- Card, list and compact views for projects, scripts and tools, remembered between sessions.

## 0.4.4 — 2026-02-15

### Fixed

- TUI: Space and Enter toggle parameters correctly in the run form.

## 0.4.3 — 2026-02-15

### New

- Script parameters can take several values, detected from the script's help.

### Fixed

- Parameter values with special characters (JSON, spaces) are passed to scripts exactly as typed, in the app, the TUI and the CLI.
- Default parameter values are read correctly from a script's help.

## 0.4.2 — 2026-02-15

### Fixed

- Detecting a script's parameters from its `--help` is instant instead of taking several seconds.

## 0.4.1 — 2026-02-15

### New

- The command used to run each script type can be set per file extension in Settings (for example `uv run` for `.py`).

### Fixed

- Scripts with inline dependency metadata get their real description.

## 0.4.0 — 2026-02-14

### New

- Global scripts: register scripts with parameters (detected from their help), presets and an execution history, organised in collapsible, coloured folders.
- A terminal app (TUI) and a `cortx` command-line tool, installed with the app and added to your PATH.

### Fixed

- Build fixes for the Windows installers.

## 0.3.0 — 2025-12-17

### New

- Split the terminal panel into several panes.
- Services can have several modes and argument presets.
- The sidebar can be resized.

### Fixed

- The terminal no longer breaks on very long output or errors.

## 0.2.0 — 2025-12-16

### New

- Project scripts: add scripts to a project and run them in the terminal panel.
- Environment files: find a project's `.env` files, view their variables and compare them.

### Fixed

- Closing the app after stopping services works reliably.

## 0.1.0 — 2025-12-15

### New

- First release of CortX: group your services into projects and start them one by one or all at once.
- An integrated terminal panel with a tab per service, clickable links, auto-scroll and port detection.
- Service controls in the sidebar with status indicators.
- Open a project in VS Code or the file explorer, and copy a service's command.
- Automatic updates.

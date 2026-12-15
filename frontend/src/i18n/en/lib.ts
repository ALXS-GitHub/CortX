/** Texts shown from outside components: lib, stores, hooks (toasts, notifications). */

/** What a copy put on (or failed to put on) the clipboard, for its toast. */
export interface CopyTarget {
  what: 'command' | 'output' | 'selection' | 'block';
  /** Blocks only: how many (1 when omitted). */
  count?: number;
  /** Blocks only: copied as Markdown. */
  markdown?: boolean;
}

/** `command`, `block`, `3 blocks as Markdown`. */
function copyNoun(target: CopyTarget): string {
  if (target.what !== 'block') return target.what;
  const count = target.count ?? 1;
  const noun = count <= 1 ? 'block' : `${count} blocks`;
  return target.markdown ? `${noun} as Markdown` : noun;
}

export const lib = {
  /** Command blocks of the terminal: statuses, actions, toolbar, toasts. */
  /** The tab colours' names. */
  tabColors: {
    teal: 'Teal',
    emerald: 'Emerald',
    sky: 'Sky',
    blue: 'Blue',
    indigo: 'Indigo',
    violet: 'Violet',
    pink: 'Pink',
    coral: 'Coral',
    amber: 'Amber',
    slate: 'Slate',
  },
  blocks: {
    status: {
      prompt: 'Prompt',
      running: 'Running',
      finished: 'Finished',
      succeeded: 'Succeeded',
      failed: (code: number) => `Failed · exit ${code}`,
    },
    /** The exit code in a block's header. */
    exit: (code: number) => `exit ${code}`,
    foldLabel: (count: number) => (count === 1 ? '1 line hidden' : `${count} lines hidden`),
    actions: {
      copyCommand: 'Copy command',
      copyOutput: 'Copy output',
      copyBlock: 'Copy command and output',
      copyMarkdown: 'Copy as Markdown',
      rerun: 'Run again',
      reinput: 'Put back at the prompt',
      fold: 'Fold output',
      unfold: 'Unfold output',
      selectText: 'Select block',
      scrollTop: 'Scroll to top of block',
      scrollBottom: 'Scroll to bottom of block',
      filter: 'Filter output',
      stopFiltering: 'Stop filtering',
      more: 'More',
      moreActions: 'More actions',
    },
    hints: {
      busy: 'busy',
      inputEditor: 'input editor',
    },
    filterPlaceholder: 'Filter output…',
    filterCount: (shown: number, total: number) => `${shown} of ${total}`,
    clickToUnfold: 'Click to unfold',
    foldStrip: (hidden: string) => `${hidden} — click to unfold`,
    backToTop: (status: string) => `${status} · back to the top of this block`,
    goToEnd: 'Go to the end of this block',
    copy: {
      nothing: (target: CopyTarget) => `Nothing to copy (${copyNoun(target)} is empty)`,
      copied: (target: CopyTarget) => `Copied the ${copyNoun(target)}`,
      failed: (target: CopyTarget) => `Could not copy the ${copyNoun(target)}`,
    },
    rerunFailed: 'Could not run the command again',
    reinputFailed: 'Could not put the command back at the prompt',
  },
  /** Keyboard shortcuts of the Terminal window (labels in Settings → Shortcuts). */
  keybindings: {
    categories: {
      Tabs: 'Tabs',
      Panes: 'Panes',
      Terminal: 'Terminal',
      Window: 'Window',
    },
    actions: {
      'tab.new': 'New terminal',
      'tab.newAgent': 'New agent',
      'tab.close': 'Close pane (last pane closes the tab)',
      'tab.next': 'Next tab',
      'tab.prev': 'Previous tab',
      'tab.goto1': 'Go to tab 1',
      'tab.goto2': 'Go to tab 2',
      'tab.goto3': 'Go to tab 3',
      'tab.goto4': 'Go to tab 4',
      'tab.goto5': 'Go to tab 5',
      'tab.goto6': 'Go to tab 6',
      'tab.goto7': 'Go to tab 7',
      'tab.goto8': 'Go to tab 8',
      'tab.goto9': 'Go to last tab',
      'tab.rename': 'Rename tab',
      'tab.duplicate': 'Duplicate tab',
      'tab.reopen': 'Reopen closed tab',
      'pane.splitRight': 'Split right',
      'pane.splitDown': 'Split down',
      'pane.focusLeft': 'Focus pane left',
      'pane.focusRight': 'Focus pane right',
      'pane.focusUp': 'Focus pane above',
      'pane.focusDown': 'Focus pane below',
      'pane.resizeLeft': 'Resize pane left',
      'pane.resizeRight': 'Resize pane right',
      'pane.resizeUp': 'Resize pane up',
      'pane.resizeDown': 'Resize pane down',
      'pane.maximize': 'Maximize / restore pane',
      'block.previous': 'Previous block',
      'block.next': 'Next block',
      'agent.prompt': 'Agent prompt (write to the running agent)',
      'agent.view': 'Agent view (Claude in GUI mode in this pane — a new session if none runs — / back to the terminal)',
      'agent.workspace': 'Agent view workspace: its + menu (Changes, Files, Side chat, Background tasks…)',
      'terminal.find': 'Find in terminal',
      'terminal.clear': 'Clear terminal',
      'terminal.zoomIn': 'Zoom in',
      'terminal.zoomOut': 'Zoom out',
      'terminal.zoomReset': 'Reset zoom',
      'terminal.copyCwd': 'Copy working directory',
      'terminal.openCwd': 'Open working directory in Explorer',
      'window.palette': 'Command palette',
      'window.history': 'Command history',
      'window.rail': 'Toggle the sessions rail',
      'window.grid': 'Agent mode (grid of every terminal)',
      'agents.next': 'Next agent that needs you',
      'window.scopeGlobal': 'Scope: global',
    },
  },
  /** What a bulk close reaches, in its confirmation (closeReach.ts). */
  closeReach: {
    inWindow: (count: number, name: string) => `${count} in ${name}`,
    and: ' and ',
    inOtherWindows: (total: number, windows: number) => `${total} in ${windows} other Terminal windows`,
    question: (subject: string, reach: string | null) => (reach ? `${subject}, including ${reach}?` : `${subject}?`),
  },
  /** The materials a see-through surface can be made of. */
  materials: {
    theme: { label: 'Default', hint: "CortX's own look for it, in the theme's colours — nothing of yours set." },
    clear: { label: 'Transparent', hint: 'No background: what is behind shows as it is.' },
    tint: { label: 'Tinted', hint: 'The colour at an opacity; what is behind stays sharp.' },
    blur: { label: 'Blurred', hint: 'The colour at an opacity; what is behind is blurred.' },
    frosted: { label: 'Frosted', hint: 'A milky blur: what is behind blurred and brightened, a light edge on top.' },
    solid: { label: 'Solid', hint: 'The colour, opaque: nothing shows through.' },
  },
  /** Themes generated from an image, and the legibility audit of a theme. */
  themeGen: {
    variants: {
      dark: { label: 'Dark', hint: "The image's own shadows as the canvas" },
      light: { label: 'Light', hint: 'Its lightest tone as the canvas' },
      vivid: { label: 'Vivid', hint: 'Dark, with the boldest colour as accent' },
      muted: { label: 'Muted', hint: 'Dark, with a quieter accent' },
      contrast: { label: 'High contrast', hint: 'Pushed apart for legibility' },
    },
    notAColour: 'Not a colour.',
    lowContrast: (ratio: string, what: string, floor: number) => `${ratio}:1 against the background; ${what} needs ${floor}:1.`,
    what: {
      bodyText: 'body text',
      accent: 'the accent (CortX paints it as text too)',
      dimTone: 'a dim tone, which still has to be visible,',
      terminalColour: 'a terminal colour',
    },
    wrongDetails: (dark: boolean, details: string) =>
      `The background is ${dark ? 'dark' : 'light'} but the theme says "${details}". Surfaces will be lifted the wrong way.`,
  },
  /** Dictation and reading aloud. */
  voice: {
    errors: {
      notAllowed: 'The microphone or speech recognition was refused (system settings).',
      serviceNotAllowed: 'Speech recognition is not allowed here.',
      network: 'The speech service could not be reached (on Windows the web mode often fails: try Built-in).',
      audioCapture: 'No microphone found.',
      languageNotSupported: 'This language is not supported by the web dictation.',
      failed: (code: string) => `Dictation failed (${code}).`,
      noWebRecognition: 'This window has no web speech recognition (Linux, or an older system).',
      noNative: 'No built-in dictation on this system: try the web mode.',
      off: 'Dictation is off (Settings > Agents > Voice).',
    },
    /** What is said in place of what is not read aloud. */
    spoken: {
      codeBlock: 'Code block.',
      table: 'Table.',
    },
  },
  /** Links and paths in the terminal and in pages. */
  links: {
    open: 'Open',
    copy: 'Copy',
    openFolder: 'Open folder',
    code: 'Code',
    copyPath: 'Copy path',
    openPathFailed: 'Could not open that path',
    openLinkFailed: 'Could not open that link',
    clickHint: (mac: boolean): string => (mac ? '⌘ click' : 'Ctrl click'),
    clickHintTitle: (mac: boolean): string =>
      mac
        ? '⌘-click the link to open it — a plain click selects text'
        : 'Ctrl-click the link to open it — a plain click selects text',
  },
  /** The terminal's input editor and its completions. */
  input: {
    ariaLabel: 'Terminal input',
    firstLineKept: 'Only the first line was kept',
    firstLinePasted: 'Only the first line was pasted',
    multiLineLater: 'Multi-line input arrives with U2; nothing is ever run by accident.',
    completion: {
      fromOutput: 'from the output above',
      programSuggested: 'what the program suggested',
      sessionAbove: 'session printed above',
      shellFunction: 'shell function',
    },
  },
  /** A program asked for the clipboard through OSC 52. */
  clipboard: {
    blocked: 'Clipboard access blocked',
    description: (command: string | null, read: boolean) =>
      `${command ? `"${command}"` : 'A program'} tried to ${read ? 'read the clipboard' : 'change the clipboard'} through an OSC 52 escape sequence. ` +
      'Terminal settings → Integrated terminal → Clipboard access from programs (OSC 52). ' +
      'Write only is the level for tmux and neovim.',
  },
  /** Relative times ("2 min ago"). */
  time: {
    justNow: 'just now',
    minutesAgo: (n: number) => `${n} min ago`,
    hoursAgo: (n: number) => `${n} h ago`,
    daysAgo: (n: number) => `${n} d ago`,
  },
  /** Terminal themes (the theme store's toasts). */
  themes: {
    loadFailed: 'Could not load the terminal themes',
    saveFailed: 'Could not save the theme',
    deleteFailed: 'Could not delete the theme',
    imported: (name: string) => `Imported "${name}"`,
    importedCount: (n: number) => `Imported ${n} theme${n > 1 ? 's' : ''}`,
    importFailed: 'Import failed',
    skipped: (n: number) => `${n} file(s) skipped (not themes)`,
    noWarpTheme: 'No Warp theme found in that folder',
  },
  /** The in-app update. */
  update: {
    checkFailed: (reason: string) => `Could not check for updates: ${reason}`,
    installFailed: (reason: string) => `The update failed: ${reason}`,
  },
  /** Agent and command notifications (toasts and the OS's). */
  notifications: {
    asksYou: 'Asks you something',
    needsPermission: (tool: string | null) => `Needs your permission${tool ? ` · ${tool}` : ''}`,
    agentDone: 'Done',
    open: 'Open',
    command: 'Command',
    commandFinished: (command: string, failed: boolean, exitCode: string, duration: string) =>
      `${command} ${failed ? `failed (exit ${exitCode})` : 'finished'} in ${duration}`,
  },
  /** The dock's list of terminals. */
  items: {
    unknownScript: 'Unknown Script',
  },
};

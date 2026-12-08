/** The settings: the main window's Settings and the Terminal window's settings panel. */

/** `1 line` / `12 lines`, read as a sentence. */
const lines = (n: number) => `${n.toLocaleString('en-US')} line${n === 1 ? '' : 's'}`;

export const settings = {
  // -------------------------------------------------------------------------
  // The main window's Settings screen (views/Settings.tsx)
  // -------------------------------------------------------------------------
  screen: {
    title: 'Settings',
    loading: 'Loading settings…',
    saving: 'Saving…',
    saved: 'Saved',
    instant: 'Changes apply instantly',
    guide: 'Guide & changelog',
    browse: 'Browse',
    hotkeySavedNotRegistered: (err: string) => `Hotkey saved but registration failed: ${err}`,
    saveFailed: (err: string) => `Failed to save settings: ${err}`,
  },

  /** The pages of the main window's Settings, and their search words. */
  pages: {
    general: {
      title: 'General',
      description: 'The command palette hotkey, updates and the toolbox documentation.',
      language: { title: 'Language', keywords: 'language langue english français french anglais' },
      hotkey: { title: 'Command palette', keywords: 'global hotkey shortcut palette' },
      updates: { title: 'Updates' },
      toolbox: { title: 'Toolbox documentation', keywords: 'toolbox documentation docs base url link' },
    },
    appearance: {
      title: 'Appearance',
      description: 'The colours of CortX, built from a mode, an accent and a neutral.',
      colours: {
        title: 'Colours',
        keywords: 'theme mode light dark system accent colour color neutral grey interface size zoom scale bigger smaller text',
      },
    },
    library: {
      title: 'Library',
      description: 'Tags and statuses shared by projects, scripts and tools, and how imported scripts run.',
      tags: { title: 'Tags', keywords: 'tags labels colours manage' },
      statuses: { title: 'Statuses', keywords: 'statuses status manage projects tools' },
      templates: { title: 'Script command templates', keywords: 'script command templates extension interpreter run' },
    },
    shell: {
      title: 'Shell & aliases',
      description: 'Load your CortX aliases in a shell, or make them callable from anywhere.',
      shellInit: { title: 'Shell profile', keywords: 'shell aliases init profile cortx init powershell bash zsh fish' },
      shims: { title: 'Alias shims', keywords: 'shims path launcher callable anywhere agents' },
    },
    agents: {
      title: 'Agents',
      description: 'Where CortX reads Claude Code and Codex sessions from, and how agents show in the terminal.',
      sources: {
        title: 'Sources',
        keywords: 'claude code codex sessions directory config home recent days running threshold',
      },
    },
    data: {
      title: 'Data',
      description: 'Export, import or back up your whole CortX configuration.',
      exportImport: { title: 'Export and import', keywords: 'export import json file' },
      backup: { title: 'Git backup', keywords: 'backup git repository commit' },
    },
  },

  /** The app's language (General page, and the Terminal window's panel). */
  language: {
    title: 'Language',
    label: 'Interface language',
    hint: 'The language of the app. The command line (CLI) and the TUI stay in English.',
    system: 'System',
    systemTitle: (name: string) => `Follows the system: ${name} now`,
  },

  general: {
    hotkey: {
      label: 'Global hotkey',
      hintBefore: 'Opens the palette from anywhere. Inside the app, ',
      hintAfter: ' always works. Backspace while recording disables it; on macOS the system may ask for Accessibility access.',
    },
    toolbox: {
      label: 'Base URL',
      hint: "A tool's toolbox URL starting with “/” is resolved against it. Full URLs (https://…) are used as they are.",
    },
  },

  library: {
    templates: {
      descriptionBefore: 'The command used when a script is imported, by file extension. ',
      descriptionAfter: ' stands for the script path.',
      resetDefaults: 'Reset defaults',
      placeholder: (ext: string) => `Command for .${ext} files`,
      remove: (ext: string) => `Remove the .${ext} template`,
      newExtension: 'New extension',
      extPlaceholder: 'ext',
      addExtension: 'Add extension',
    },
    tags: {
      description: 'Shared by scripts, tools and projects, each with its colour and place in the order.',
      manage: 'Manage tags',
      empty: 'No tags defined yet.',
    },
    statuses: {
      description: 'Shared by tools, scripts, projects, apps and aliases, each with its colour and place in the order.',
      manage: 'Manage statuses',
      empty: 'No statuses defined yet.',
    },
  },

  shell: {
    shims: {
      description:
        'A shim is a real launcher file, so an alias works from any process (agents, scheduled tasks, non-interactive shells), not only from shells that load cortx init. Turn it on per alias with “Callable from anywhere”.',
      dirLabel: 'Shim directory',
      dirHint: 'Empty = the platform default. Shims are re-synced when it changes.',
      dirPlaceholder: 'Default: %LOCALAPPDATA%\\CortX\\bin',
      dirPicker: 'Select the shim directory',
      onPath: 'On your PATH',
      onPathHint: (n: number) => `${n} shimmed alias${n === 1 ? '' : 'es'}. Turning a shim on or off is instant.`,
      offPathHint: 'Needed once. After adding it, restart your terminals and agents; turning a shim on or off is then instant.',
      adding: 'Adding…',
      addToPath: 'Add to PATH',
      added: 'Shim folder added to PATH. Restart your terminals and agents once to pick it up.',
      alreadyPresent: 'The shim folder is already on your PATH.',
      addLine: 'Add this line to your shell profile:',
      addFailed: (err: string) => `Failed to add to PATH: ${err}`,
    },
    init: {
      description: (n: number) =>
        `One line in your shell profile loads every CortX alias (${n} alias${n === 1 ? '' : 'es'} today).`,
      shell: 'Shell',
      addTo: (file: string) => `Add to ${file}`,
      copyLine: 'Copy the line',
      copied: 'Copied to clipboard',
      copyFailed: 'Failed to copy',
      generated: 'Generated script',
      generatedHint: 'What that line runs, for the shell above.',
      generating: 'Generating…',
      hide: 'Hide',
      show: 'Show',
      previewFailed: 'Failed to generate preview',
    },
  },

  agents: {
    sourcesDescription: 'Where CortX reads Claude Code and Codex sessions from. Nothing is written to these folders.',
    claudeHint: 'Transcripts and live sessions from its config directory.',
    configDir: 'Config directory',
    claudeDirPlaceholder: '~/.claude (default)',
    claudeDirPicker: 'Select the Claude Code config directory (~/.claude)',
    codexHint: 'Threads from the Codex home (state database and rollouts).',
    codexHome: 'Codex home',
    codexHomePlaceholder: '~/.codex (default)',
    codexHomePicker: 'Select the Codex home directory (~/.codex)',
    threshold: 'Running threshold',
    thresholdHint: 'Codex has no live registry: a thread updated within this window shows as running.',
    minutes: 'min',
    recent: 'Finished sessions shown',
    recentHint: 'From the last days. Running and waiting sessions are always listed; “Show all” in the Agents filters overrides it.',
    days: 'days',
  },

  data: {
    exportLabel: 'Export',
    exportHint: 'Projects, scripts, tools, apps, shell config, tags, statuses and settings, in one JSON file.',
    exportButton: 'Export',
    exported: 'Configuration exported',
    exportFailed: (err: string) => `Failed to export: ${err}`,
    importLabel: 'Import',
    importHint: 'Pick what to bring in from an export file. Items that already exist are kept.',
    importButton: 'Import…',
    importPicker: 'Import a CortX configuration',
    readFailed: (err: string) => `Failed to read import file: ${err}`,
    importFailed: (err: string) => `Failed to import: ${err}`,
    repository: 'Repository',
    repositoryHint: 'An existing git repository with a remote configured.',
    repositoryPlaceholder: 'Path to a local git repository',
    repositoryPicker: 'Select the backup git repository',
    backupLabel: 'Back up now',
    backupHint: 'Copies your CortX data files into the repository and commits them.',
    backingUp: 'Backing up…',
    backupFailed: (err: string) => `Backup failed: ${err}`,
    /** The import dialog. */
    dialog: {
      title: 'Import CortX config',
      meta: (version: string, date: string) => `Version ${version} · Exported ${date}`,
      projects: 'Projects',
      scripts: 'Scripts',
      tools: 'Tools',
      apps: 'Apps',
      shellConfig: 'Shell config',
      tagsAndStatuses: 'Tags & statuses',
      statusesExtra: (n: number) => `${n} statuses`,
      settings: 'Settings',
      replacesCurrent: 'replaces current',
      importing: 'Importing…',
      import: 'Import',
    },
    /** The toast after an import. */
    imported: {
      projects: (n: number) => `${n} projects`,
      scripts: (n: number) => `${n} scripts`,
      tools: (n: number) => `${n} tools`,
      apps: (n: number) => `${n} apps`,
      shellConfig: (n: number) => `${n} shell config`,
      tags: (n: number) => `${n} tags`,
      statuses: (n: number) => `${n} statuses`,
      settings: 'settings',
      done: (parts: string) => `Imported: ${parts}`,
      nothing: 'Nothing new to import (all items already exist)',
    },
  },

  appearance: {
    light: 'Light',
    dark: 'Dark',
    system: 'System',
    reset: 'Reset',
    mode: 'Mode',
    modeHint: '“System” follows the OS.',
    interfaceSize: 'Interface size',
    interfaceSizeHint:
      "The main window: menus, lists, settings, the dock's bars. The Terminal windows have their own (Settings > Terminal > Appearance); the terminals' text keeps its size. Ctrl+= / Ctrl+− / Ctrl+0 zoom on top of it.",
    accent: 'Accent',
    accentHint: 'The colour of the main actions and of what is active. Any colour works.',
    customAccent: 'Custom accent colour',
    customColour: 'Custom colour',
    neutral: 'Neutral',
    neutralHint: 'The temperature of the greys: backgrounds, borders and text.',
    accents: {
      jaune: 'Yellow',
      teal: 'Teal',
      bleu: 'Blue',
      violet: 'Violet',
      vert: 'Green',
      rose: 'Pink',
      graphite: 'Graphite',
    } as Record<string, string>,
    neutrals: {
      pur: 'Pure',
      ardoise: 'Slate',
      chaud: 'Warm',
      teinte: 'Tinted',
    } as Record<string, string>,
  },

  // -------------------------------------------------------------------------
  // Shared settings components (components/settings/)
  // -------------------------------------------------------------------------
  layout: {
    searchPlaceholder: 'Search settings…',
    searchLabel: 'Search settings',
    pagesLabel: 'Settings pages',
    noMatch: (query: string) => `No setting matches “${query}”.`,
    open: (title: string) => `Open ${title}`,
  },

  updates: {
    keywords: 'updates update version new release download install upgrade check',
    title: 'Updates',
    installing: 'Installing — CortX restarts on its own…',
    downloading: 'Downloading the update…',
    checkedAt: (time: string) => `Checked at ${time}.`,
    checksAtStartup: 'CortX checks for a new version at startup.',
    upToDate: 'Up to date',
    available: (version: string) => `v${version} available`,
    checking: 'Checking…',
    check: 'Check for updates',
    install: (version: string) => `Install v${version}`,
    installHint: 'Downloads the update, then CortX restarts on its own.',
    installingShort: 'Installing…',
    downloadAndInstall: 'Download and install',
  },

  hotkeyInput: {
    capturing: 'Press a key combo… (Esc to cancel, Backspace to clear)',
    disabled: 'Disabled. Click to set a shortcut',
    resetToDefault: 'Reset to default',
    clearTitle: 'Clear (disables the hotkey)',
    clearLabel: 'Clear the hotkey',
  },

  material: {
    material: (label: string) => `${label} material`,
    colour: 'Colour',
    colourLabel: (label: string) => `${label} colour`,
    itsOwn: 'Its own',
    opacity: 'Opacity',
    blur: 'Blur',
  },

  statuses: {
    title: 'Manage statuses',
    description: 'Create and edit status definitions. Statuses can be applied to tools, scripts, projects, apps, and aliases.',
    emptyTitle: 'No statuses yet',
    emptyDescription: 'Create a status to track the lifecycle of your items.',
    displayOrder: 'Display order',
    edit: (name: string) => `Edit ${name}`,
    delete: (name: string) => `Delete ${name}`,
    newStatus: 'New status',
    deleted: (name: string) => `Status "${name}" deleted`,
    deleteFailed: 'Failed to delete status',
    deleteTitle: 'Delete status',
    deleteDescription: (name: string) =>
      `Are you sure you want to delete the status "${name}"? This will remove the definition but won't clear it from existing items.`,
    nameRequired: 'Status name is required',
    orderNumber: 'Order must be a number',
    updated: 'Status updated',
    created: 'Status created',
    editTitle: 'Edit status',
    editDescription: 'Update the status definition.',
    newDescription: 'Create a status to track item lifecycle.',
    name: 'Name *',
    namePlaceholder: 'e.g., Active, WIP, Deprecated',
    color: 'Color',
    preview: 'Preview',
    order: 'Order',
    orderPlaceholder: 'Auto (last)',
    orderHint: 'Lower numbers appear first.',
    saving: 'Saving...',
  },

  // -------------------------------------------------------------------------
  // The terminal settings (components/terminal/settings/)
  // -------------------------------------------------------------------------
  terminal: {
    lines,
  },
};

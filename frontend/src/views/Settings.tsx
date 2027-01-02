/**
 * The Settings screen (ticket #64): a list of pages on the left, the selected
 * page on the right (`SettingsLayout`), and a search across every page.
 *
 * Two kinds of settings live here:
 *
 * - **App settings** (General, Appearance, Library, Shell & aliases, the
 *   agent sources, Data) are held in local state below and written 400 ms
 *   after the last edit, with no Save button.
 * - **Terminal settings** (Terminal's pages, Notifications, the rest of
 *   Agents) are owned by the cards in `components/terminal/settings/`, which
 *   write `settings.terminal` themselves — the same cards run in the Terminal
 *   window's own panel. This screen hands the terminal block back untouched.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import {
  Bell,
  Bot,
  AudioLines,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  FolderOpen,
  Globe,
  Library,
  Loader2,
  MonitorCog,
  Moon,
  Palette,
  Plus,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sun,
  Terminal,
  Trash2,
  Upload,
  Info,
} from 'lucide-react';
import { toast } from 'sonner';
import { useAppStore } from '@/stores/appStore';
import { INTERFACE_SIZES } from '@/lib/interfaceScale';
import { Screen } from '@/components/layout/Screen';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Chip } from '@/components/ui/Chip';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Checkbox } from '@/components/ui/checkbox';
import { Segmented } from '@/components/ui/Segmented';
import { ColorField } from '@/components/ui/ColorField';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { TagDefinitionManager } from '@/components/global-scripts/TagDefinitionManager';
import { StatusDefinitionManager } from '@/components/settings/StatusDefinitionManager';
import { OrchestratorSections } from '@/components/settings/OrchestratorSections';
import { HotkeyInput } from '@/components/settings/HotkeyInput';
import { LanguageSection } from '@/components/settings/LanguageSection';
import { UpdatesSection } from '@/components/settings/UpdatesSection';
import { SettingsLayout } from '@/components/settings/SettingsLayout';
import {
  Code,
  Section,
  SectionBody,
  SettingRow,
} from '@/components/settings/SettingsPrimitives';
import { readStoredPage, resolvePage, storePage, type SettingsPageDef, SETTINGS_PAGE_KEY } from '@/components/settings/settingsNav';
import { TerminalPageAction, TerminalSettingsPage } from '@/components/terminal/settings/TerminalSettingsPanel';
import { agentTerminalSections, notificationsPage, terminalSubPages } from '@/components/terminal/settings/terminalPages';
import { generateShellInit, setGlobalHotkey as setGlobalHotkeyApi, getShimStatus, syncShims, installShimPath } from '@/lib/tauri';
import { useThemeStore, applyThemeMode, accentForeground, DEFAULT_COLORS, type ThemeMode } from '@/lib/theme';
import { ACCENT_PRESETS as ZINC_ACCENTS, NEUTRALS as ZINC_NEUTRALS, type NeutralId } from '@zinc/ui/theme';
import { cn } from '@/lib/utils';
import { useT, type Messages } from '@/i18n';
import type { AppSettings, AgentsSettings, ExportSummary, ImportOptions, KeepAwakeMode, ShimStatus } from '@/types';

const DEFAULT_GLOBAL_HOTKEY = 'CmdOrCtrl+Shift+Space';

// Mirrors the Rust defaults (AgentsSettings::default()).
const DEFAULT_AGENTS_SETTINGS: AgentsSettings = {
  claudeConfigDir: undefined,
  codexHome: undefined,
  claudeEnabled: true,
  codexEnabled: true,
  codexLiveThresholdMinutes: 5,
  keepAwake: 'off',
  recentDays: 7,
};

const DEFAULT_COMMAND_TEMPLATES: Record<string, string> = {
  py: 'python {{SCRIPT_FILE}}',
  ps1: 'powershell -ExecutionPolicy Bypass -File {{SCRIPT_FILE}}',
  bat: '{{SCRIPT_FILE}}',
  cmd: '{{SCRIPT_FILE}}',
  sh: 'bash {{SCRIPT_FILE}}',
  bash: 'bash {{SCRIPT_FILE}}',
  js: 'node {{SCRIPT_FILE}}',
  ts: 'npx tsx {{SCRIPT_FILE}}',
  rb: 'ruby {{SCRIPT_FILE}}',
  pl: 'perl {{SCRIPT_FILE}}',
};

const PAGE_KEY = SETTINGS_PAGE_KEY;

// ============================================================================
// The pages
// ============================================================================

// Built from the messages, so the titles and the search words follow the language.
function buildPages(t: Messages): SettingsPageDef[] {
  const p = t.settings.pages;
  return [
    {
      id: 'general',
      title: p.general.title,
      description: p.general.description,
      icon: SlidersHorizontal,
      sections: [
        { id: 'language', title: p.general.language.title, keywords: p.general.language.keywords },
        { id: 'hotkey', title: p.general.hotkey.title, keywords: p.general.hotkey.keywords },
        { id: 'updates', title: p.general.updates.title, keywords: t.settings.updates.keywords },
        { id: 'toolbox', title: p.general.toolbox.title, keywords: p.general.toolbox.keywords },
      ],
    },
    {
      id: 'appearance',
      title: p.appearance.title,
      description: p.appearance.description,
      icon: Palette,
      sections: [{ id: 'appearance', title: p.appearance.colours.title, keywords: p.appearance.colours.keywords }],
    },
    {
      id: 'library',
      title: p.library.title,
      description: p.library.description,
      icon: Library,
      sections: [
        { id: 'tags', title: p.library.tags.title, keywords: p.library.tags.keywords },
        { id: 'statuses', title: p.library.statuses.title, keywords: p.library.statuses.keywords },
        { id: 'templates', title: p.library.templates.title, keywords: p.library.templates.keywords },
      ],
    },
    {
      id: 'shell',
      title: p.shell.title,
      description: p.shell.description,
      icon: Terminal,
      sections: [
        { id: 'shell-init', title: p.shell.shellInit.title, keywords: p.shell.shellInit.keywords },
        { id: 'shims', title: p.shell.shims.title, keywords: p.shell.shims.keywords },
      ],
    },
    {
      id: 'agents',
      title: p.agents.title,
      description: p.agents.description,
      icon: Bot,
      beta: true,
      sections: [
        { id: 'agent-sources', title: p.agents.sources.title, keywords: p.agents.sources.keywords },
        { id: 'agent-keep-awake', title: p.agents.keepAwake.title, keywords: p.agents.keepAwake.keywords },
        ...agentTerminalSections(t),
      ],
    },
    {
      id: 'orchestrator',
      title: t.orchestrator.page.title,
      description: t.orchestrator.page.description,
      icon: AudioLines,
      alpha: true,
      sections: [
        { id: 'orchestrator-main', title: t.orchestrator.direct.title, keywords: t.orchestrator.direct.keywords },
        { id: 'orchestrator-ear', title: t.orchestrator.ear.title, keywords: t.orchestrator.ear.keywords },
        { id: 'orchestrator-end', title: t.orchestrator.end.title, keywords: t.orchestrator.end.keywords },
        { id: 'orchestrator-aloud', title: t.orchestrator.aloud.title, keywords: t.orchestrator.aloud.keywords },
        { id: 'orchestrator-voice', title: t.orchestrator.voice.title, keywords: `${t.orchestrator.voice.keywords} quick write` },
        { id: 'orchestrator-agent', title: t.orchestrator.main.title, keywords: t.orchestrator.main.keywords },
        { id: 'orchestrator-projects', title: t.orchestrator.projects.title, keywords: t.orchestrator.projects.keywords },
        { id: 'orchestrator-instructions', title: t.orchestrator.instructions.title, keywords: t.orchestrator.instructions.keywords },
      ],
    },
    notificationsPage(t, Bell),
    ...terminalSubPages(t),
    {
      id: 'data',
      title: p.data.title,
      description: p.data.description,
      icon: Database,
      sections: [
        { id: 'export-import', title: p.data.exportImport.title, keywords: p.data.exportImport.keywords },
        { id: 'backup', title: p.data.backup.title, keywords: p.data.backup.keywords },
      ],
    },
  ];
}

/** Parse a numeric field, falling back to `fallback` and clamping to [min, max]. */
const clampInt = (raw: string, fallback: number, min: number, max: number): number => {
  const n = parseInt(raw, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
};

async function pickFolder(title: string): Promise<string | null> {
  try {
    const selected = await open({ directory: true, multiple: false, title });
    return selected && typeof selected === 'string' ? selected : null;
  } catch (e) {
    console.error('Failed to open folder picker:', e);
    return null;
  }
}

/** A path input with a browse button, full width. */
function PathInput({
  id,
  value,
  onChange,
  placeholder,
  disabled,
  pickerTitle,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  pickerTitle: string;
}) {
  const t = useT();
  return (
    <div className="flex gap-2">
      <Input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="flex-1"
        disabled={disabled}
      />
      <Button
        variant="outline"
        size="icon"
        aria-label={t.settings.screen.browse}
        title={t.settings.screen.browse}
        disabled={disabled}
        onClick={async () => {
          const picked = await pickFolder(pickerTitle);
          if (picked) onChange(picked);
        }}
      >
        <FolderOpen />
      </Button>
    </div>
  );
}

// ============================================================================
// The screen
// ============================================================================

export function Settings() {
  const { settings, loadSettings, updateSettings, exportScriptsConfig, previewImport, importScriptsConfig, backupToGit } = useAppStore();
  const t = useT();
  const s = t.settings;
  const pages = useMemo(() => buildPages(t), [t]);

  const [showTagManager, setShowTagManager] = useState(false);
  const [showStatusManager, setShowStatusManager] = useState(false);
  const [importDialogOpen, setImportDialogOpen] = useState(false);
  const [importJson, setImportJson] = useState<string | null>(null);
  const [importSummary, setImportSummary] = useState<ExportSummary | null>(null);
  const [importOptions, setImportOptions] = useState<ImportOptions>({
    projects: true,
    scripts: true,
    tools: true,
    apps: true,
    shellConfig: true,
    tagsAndStatuses: true,
    settings: true,
  });
  const [isImporting, setIsImporting] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>('system');
  const [toolboxBaseUrl, setToolboxBaseUrl] = useState('');
  const [backupRepoPath, setBackupRepoPath] = useState('');
  const [globalHotkey, setGlobalHotkey] = useState<string>(DEFAULT_GLOBAL_HOTKEY);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [shimDir, setShimDir] = useState('');
  const [shimStatus, setShimStatus] = useState<ShimStatus | null>(null);
  const [isInstallingPath, setIsInstallingPath] = useState(false);
  const [commandTemplates, setCommandTemplates] = useState<Record<string, string>>({});
  // Agents (beta)
  const [agentsClaudeDir, setAgentsClaudeDir] = useState('');
  const [agentsCodexHome, setAgentsCodexHome] = useState('');
  const [agentsClaudeEnabled, setAgentsClaudeEnabled] = useState(true);
  const [agentsCodexEnabled, setAgentsCodexEnabled] = useState(true);
  const [agentsCodexLiveMinutes, setAgentsCodexLiveMinutes] = useState('5');
  const [agentsRecentDays, setAgentsRecentDays] = useState('7');
  const [agentsKeepAwake, setAgentsKeepAwake] = useState<KeepAwakeMode>('off');
  const [newExtension, setNewExtension] = useState('');
  const [hasChanges, setHasChangesState] = useState(false);
  // Every edit bumps the version: the live-apply effect debounces on it.
  const [editVersion, setEditVersion] = useState(0);
  const setHasChanges = (value: boolean) => {
    setHasChangesState(value);
    if (value) setEditVersion((n) => n + 1);
  };
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved'>('idle');
  const [selectedPage, setSelectedPage] = useState(() => resolvePage(pages, readStoredPage(PAGE_KEY))?.id ?? 'general');
  const [query, setQuery] = useState('');
  // Hydrate from the store only when its content actually changed (the
  // store object is replaced on every reload, our own saves included).
  const lastHydratedRef = useRef<string | null>(null);

  useEffect(() => {
    if (!settings) loadSettings();
  }, [settings, loadSettings]);

  useEffect(() => {
    if (settings) {
      const json = JSON.stringify(settings);
      if (lastHydratedRef.current === json) return;
      lastHydratedRef.current = json;
      setTheme(settings.appearance.theme);
      setToolboxBaseUrl(settings.toolboxBaseUrl ?? '');
      setBackupRepoPath(settings.backupRepoPath ?? '');
      setGlobalHotkey(settings.globalHotkey ?? DEFAULT_GLOBAL_HOTKEY);
      setShimDir(settings.shimDir ?? '');
      setCommandTemplates(settings.scriptsConfig.commandTemplates ?? {});
      const agents = settings.agents ?? DEFAULT_AGENTS_SETTINGS;
      setAgentsClaudeDir(agents.claudeConfigDir ?? '');
      setAgentsCodexHome(agents.codexHome ?? '');
      setAgentsClaudeEnabled(agents.claudeEnabled);
      setAgentsCodexEnabled(agents.codexEnabled);
      setAgentsCodexLiveMinutes(String(agents.codexLiveThresholdMinutes));
      setAgentsRecentDays(String(agents.recentDays));
      setAgentsKeepAwake(agents.keepAwake ?? 'off');
      setHasChanges(false);
    }
  }, [settings]);

  // Refresh shim status (directory, on-PATH, shimmed alias count).
  const refreshShimStatus = async () => {
    try {
      setShimStatus(await getShimStatus());
    } catch (e) {
      console.error('Failed to load shim status:', e);
    }
  };

  useEffect(() => {
    refreshShimStatus();
  }, []);

  const handleInstallShimPath = async () => {
    setIsInstallingPath(true);
    try {
      const outcome = await installShimPath();
      if (outcome.status === 'added') {
        toast.success(s.shell.shims.added);
      } else if (outcome.status === 'alreadyPresent') {
        toast.info(s.shell.shims.alreadyPresent);
      } else {
        toast.message(s.shell.shims.addLine, { description: outcome.instruction });
      }
      await refreshShimStatus();
    } catch (e) {
      toast.error(s.shell.shims.addFailed(String(e)));
    } finally {
      setIsInstallingPath(false);
    }
  };

  const handleExport = async () => {
    try {
      const json = await exportScriptsConfig();
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'cortx-export.json';
      a.click();
      URL.revokeObjectURL(url);
      toast.success(s.data.exported);
    } catch (error) {
      toast.error(s.data.exportFailed(String(error)));
    }
  };

  const handleImport = async () => {
    try {
      const selected = await open({
        multiple: false,
        title: s.data.importPicker,
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (selected && typeof selected === 'string') {
        const { readTextFile } = await import('@tauri-apps/plugin-fs');
        const json = await readTextFile(selected);
        const summary = await previewImport(json);
        setImportJson(json);
        setImportSummary(summary);
        setImportOptions({
          projects: summary.projectsCount > 0,
          scripts: summary.scriptsCount > 0,
          tools: summary.toolsCount > 0,
          apps: summary.appsCount > 0,
          shellConfig: summary.aliasesCount > 0,
          tagsAndStatuses: summary.tagDefinitionsCount > 0 || summary.statusDefinitionsCount > 0,
          settings: summary.hasSettings,
        });
        setImportDialogOpen(true);
      }
    } catch (error) {
      toast.error(s.data.readFailed(String(error)));
    }
  };

  const handleConfirmImport = async () => {
    if (!importJson) return;
    setIsImporting(true);
    try {
      const result = await importScriptsConfig(importJson, importOptions);
      const parts: string[] = [];
      const done = s.data.imported;
      if (result.projectsAdded > 0) parts.push(done.projects(result.projectsAdded));
      if (result.scriptsAdded > 0) parts.push(done.scripts(result.scriptsAdded));
      if (result.toolsAdded > 0) parts.push(done.tools(result.toolsAdded));
      if (result.appsAdded > 0) parts.push(done.apps(result.appsAdded));
      if (result.aliasesAdded > 0) parts.push(done.shellConfig(result.aliasesAdded));
      if (result.tagDefinitionsAdded > 0) parts.push(done.tags(result.tagDefinitionsAdded));
      if (result.statusDefinitionsAdded > 0) parts.push(done.statuses(result.statusDefinitionsAdded));
      if (result.settingsImported) parts.push(done.settings);
      toast.success(parts.length > 0 ? done.done(parts.join(', ')) : done.nothing);
      setImportDialogOpen(false);
      setImportJson(null);
      setImportSummary(null);
      // Reload settings in case they were imported
      if (result.settingsImported) loadSettings();
    } catch (error) {
      toast.error(s.data.importFailed(String(error)));
    } finally {
      setIsImporting(false);
    }
  };

  const handleBackup = async () => {
    setIsBackingUp(true);
    try {
      const message = await backupToGit();
      toast.success(message);
    } catch (error) {
      toast.error(s.data.backupFailed(String(error)));
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleSave = async () => {
    if (!settings) return;

    const newSettings: AppSettings = {
      // Every terminal setting is owned by the cards in
      // components/terminal/settings/, which write to the store themselves
      // (the same cards run in the Terminal window). This page must therefore
      // hand the terminal block back untouched.
      terminal: { ...settings.terminal },
      appearance: {
        // The interface size is saved as soon as it is chosen (below).
        ...settings.appearance,
        theme,
      },
      scriptsConfig: {
        ...settings.scriptsConfig,
        commandTemplates,
      },
      toolboxBaseUrl,
      backupRepoPath: backupRepoPath || undefined,
      globalHotkey: globalHotkey || undefined,
      shimDir: shimDir.trim() || undefined,
      // Written on its own by the Language row: handed back untouched.
      language: settings.language,
      agents: {
        claudeConfigDir: agentsClaudeDir.trim() || undefined,
        codexHome: agentsCodexHome.trim() || undefined,
        claudeEnabled: agentsClaudeEnabled,
        codexEnabled: agentsCodexEnabled,
        codexLiveThresholdMinutes: clampInt(agentsCodexLiveMinutes, DEFAULT_AGENTS_SETTINGS.codexLiveThresholdMinutes, 1, 1440),
        recentDays: clampInt(agentsRecentDays, DEFAULT_AGENTS_SETTINGS.recentDays, 1, 3650),
        keepAwake: agentsKeepAwake,
      },
    };

    try {
      await updateSettings(newSettings);
      // Shim dir may have moved → reconcile launchers and refresh status.
      try {
        await syncShims();
        await refreshShimStatus();
      } catch (err) {
        console.error('Shim sync after settings save failed:', err);
      }
      // Re-register the OS-level hotkey so the change takes effect immediately.
      try {
        await setGlobalHotkeyApi(globalHotkey ?? '');
      } catch (err) {
        toast.error(s.screen.hotkeySavedNotRegistered(String(err)));
      }
      setHasChanges(false);
      applyThemeMode(theme);
    } catch (error) {
      toast.error(s.screen.saveFailed(String(error)));
    }
  };

  // Live apply: edits flag `hasChanges`; 400 ms after the last one the
  // settings are written, with no Save button and without touching the
  // local state (the hydration guard above ignores our own echo).
  const handleSaveRef = useRef(handleSave);
  handleSaveRef.current = handleSave;
  useEffect(() => {
    if (!hasChanges) return;
    const timer = window.setTimeout(() => {
      setSaveState('saving');
      void handleSaveRef.current().then(() => {
        setSaveState('saved');
        window.setTimeout(() => setSaveState((v) => (v === 'saved' ? 'idle' : v)), 1500);
      });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [hasChanges, editVersion]);

  // Only the very first load shows the placeholder: a reload (our own save
  // echoed by the file watcher) must not unmount the page, or the scroll
  // position and any half-typed field would be lost.
  if (!settings) {
    return (
      <Screen title={s.screen.title} narrow>
        <p className="py-10 text-center text-sm text-muted-foreground">{s.screen.loading}</p>
      </Screen>
    );
  }

  const saveActions = (
    <span className="inline-flex h-8 items-center gap-1.5 text-xs text-muted-foreground" aria-live="polite">
      {saveState === 'saving' || hasChanges ? (
        <>
          <Loader2 className="size-3.5 animate-spin" />
          {s.screen.saving}
        </>
      ) : saveState === 'saved' ? (
        <>
          <Save className="size-3.5 text-success" />
          {s.screen.saved}
        </>
      ) : (
        <span className="text-faint">{s.screen.instant}</span>
      )}
    </span>
  );

  const edit =
    <T,>(setter: (value: T) => void) =>
    (value: T) => {
      setter(value);
      setHasChanges(true);
    };

  const renderPage = (id: string) => {
    switch (id) {
      case 'general':
        return (
          <>
            <LanguageSection id="language" title={s.pages.general.language.title} />
            <Section id="hotkey" title={s.pages.general.hotkey.title}>
              <SettingRow
                label={s.general.hotkey.label}
                hint={
                  <>
                    {s.general.hotkey.hintBefore}
                    <kbd className="kbd">Ctrl+K</kbd>
                    {s.general.hotkey.hintAfter}
                  </>
                }
                wide
              >
                <HotkeyInput value={globalHotkey} defaultCombo={DEFAULT_GLOBAL_HOTKEY} onChange={edit(setGlobalHotkey)} />
              </SettingRow>
            </Section>
            <UpdatesSection id="updates" />
            <Section id="toolbox" title={s.pages.general.toolbox.title}>
              <SettingRow
                label={s.general.toolbox.label}
                htmlFor="toolbox-base-url"
                hint={s.general.toolbox.hint}
                wide
              >
                <Input
                  id="toolbox-base-url"
                  value={toolboxBaseUrl}
                  onChange={(e) => edit(setToolboxBaseUrl)(e.target.value)}
                  placeholder="https://docs.example.com"
                />
              </SettingRow>
            </Section>
          </>
        );
      case 'appearance':
        return <AppearanceSection theme={theme} onThemeChange={edit(setTheme)} />;
      case 'library':
        return (
          <>
            <TagsSection onManage={() => setShowTagManager(true)} />
            <StatusesSection onManage={() => setShowStatusManager(true)} />
            <Section
              id="templates"
              title={s.pages.library.templates.title}
              description={
                <>
                  {s.library.templates.descriptionBefore}
                  <Code>{'{{SCRIPT_FILE}}'}</Code>
                  {s.library.templates.descriptionAfter}
                </>
              }
              action={
                <Button variant="ghost" size="xs" onClick={() => edit(setCommandTemplates)({ ...DEFAULT_COMMAND_TEMPLATES })}>
                  <RotateCcw />
                  {s.library.templates.resetDefaults}
                </Button>
              }
            >
              {Object.entries(commandTemplates)
                .sort(([a], [b]) => a.localeCompare(b))
                .map(([ext, template]) => (
                  <div key={ext} className="flex items-center gap-3 px-4 py-2">
                    <label htmlFor={`template-${ext}`} className="w-14 shrink-0 truncate font-mono text-xs text-muted-foreground">
                      .{ext}
                    </label>
                    <Input
                      id={`template-${ext}`}
                      value={template}
                      onChange={(e) => edit(setCommandTemplates)({ ...commandTemplates, [ext]: e.target.value })}
                      placeholder={s.library.templates.placeholder(ext)}
                      className="flex-1"
                    />
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={s.library.templates.remove(ext)}
                      title={t.common.remove}
                      className="text-faint hover:text-destructive"
                      onClick={() => {
                        const next = { ...commandTemplates };
                        delete next[ext];
                        edit(setCommandTemplates)(next);
                      }}
                    >
                      <Trash2 />
                    </Button>
                  </div>
                ))}
              <div className="flex items-center gap-3 px-4 py-2">
                <Input
                  value={newExtension}
                  onChange={(e) => setNewExtension(e.target.value.replace(/^\./, '').replace(/\s/g, ''))}
                  placeholder={s.library.templates.extPlaceholder}
                  aria-label={s.library.templates.newExtension}
                  className="w-14 shrink-0 px-2"
                />
                <Button
                  variant="outline"
                  size="sm"
                  disabled={!newExtension || newExtension in commandTemplates}
                  onClick={() => {
                    if (newExtension && !(newExtension in commandTemplates)) {
                      edit(setCommandTemplates)({ ...commandTemplates, [newExtension]: '{{SCRIPT_FILE}}' });
                      setNewExtension('');
                    }
                  }}
                >
                  <Plus />
                  {s.library.templates.addExtension}
                </Button>
              </div>
            </Section>
          </>
        );
      case 'shell':
        return (
          <>
            <ShellSetupSection />
            <Section
              id="shims"
              title={s.pages.shell.shims.title}
              description={s.shell.shims.description}
            >
              <SettingRow
                label={s.shell.shims.dirLabel}
                htmlFor="shim-dir"
                hint={s.shell.shims.dirHint}
                wide
              >
                <PathInput
                  id="shim-dir"
                  value={shimDir}
                  onChange={edit(setShimDir)}
                  placeholder={shimStatus?.dir || s.shell.shims.dirPlaceholder}
                  pickerTitle={s.shell.shims.dirPicker}
                />
              </SettingRow>
              <SettingRow
                label={
                  <span className="inline-flex items-center gap-2">
                    {s.shell.shims.onPath}
                    {shimStatus?.onPath ? (
                      <Badge variant="success">
                        <Check /> {t.common.yes}
                      </Badge>
                    ) : (
                      <Badge variant="warning">{t.common.no}</Badge>
                    )}
                  </span>
                }
                hint={
                  shimStatus?.onPath
                    ? s.shell.shims.onPathHint(shimStatus.count)
                    : s.shell.shims.offPathHint
                }
              >
                <Button variant="outline" size="sm" onClick={handleInstallShimPath} disabled={isInstallingPath || !!shimStatus?.onPath}>
                  <Globe />
                  {isInstallingPath ? s.shell.shims.adding : s.shell.shims.addToPath}
                </Button>
              </SettingRow>
            </Section>
          </>
        );
      case 'orchestrator':
        return <OrchestratorSections />;
      case 'agents':
        return (
          <>
            <Section
              id="agent-sources"
              title={s.pages.agents.sources.title}
              description={s.agents.sourcesDescription}
            >
              <SettingRow
                label="Claude Code"
                htmlFor="agents-claude-enabled"
                hint={s.agents.claudeHint}
              >
                <Switch id="agents-claude-enabled" checked={agentsClaudeEnabled} onCheckedChange={edit(setAgentsClaudeEnabled)} />
              </SettingRow>
              <SettingRow label={s.agents.configDir} htmlFor="agents-claude-dir" wide indent disabled={!agentsClaudeEnabled}>
                <PathInput
                  id="agents-claude-dir"
                  value={agentsClaudeDir}
                  onChange={edit(setAgentsClaudeDir)}
                  placeholder={s.agents.claudeDirPlaceholder}
                  disabled={!agentsClaudeEnabled}
                  pickerTitle={s.agents.claudeDirPicker}
                />
              </SettingRow>
              <SettingRow label="Codex" htmlFor="agents-codex-enabled" hint={s.agents.codexHint}>
                <Switch id="agents-codex-enabled" checked={agentsCodexEnabled} onCheckedChange={edit(setAgentsCodexEnabled)} />
              </SettingRow>
              <SettingRow label={s.agents.codexHome} htmlFor="agents-codex-home" wide indent disabled={!agentsCodexEnabled}>
                <PathInput
                  id="agents-codex-home"
                  value={agentsCodexHome}
                  onChange={edit(setAgentsCodexHome)}
                  placeholder={s.agents.codexHomePlaceholder}
                  disabled={!agentsCodexEnabled}
                  pickerTitle={s.agents.codexHomePicker}
                />
              </SettingRow>
              <SettingRow
                label={s.agents.threshold}
                htmlFor="agents-codex-live"
                hint={s.agents.thresholdHint}
                indent
                disabled={!agentsCodexEnabled}
              >
                <Input
                  id="agents-codex-live"
                  type="number"
                  min={1}
                  max={1440}
                  value={agentsCodexLiveMinutes}
                  onChange={(e) => edit(setAgentsCodexLiveMinutes)(e.target.value)}
                  className="w-24 tabular-nums"
                  disabled={!agentsCodexEnabled}
                />
                <span className="w-6 text-xs text-muted-foreground">{s.agents.minutes}</span>
              </SettingRow>
              <SettingRow
                label={s.agents.recent}
                htmlFor="agents-recent-days"
                hint={s.agents.recentHint}
              >
                <Input
                  id="agents-recent-days"
                  type="number"
                  min={1}
                  max={3650}
                  value={agentsRecentDays}
                  onChange={(e) => edit(setAgentsRecentDays)(e.target.value)}
                  className="w-24 tabular-nums"
                />
                <span className="w-6 text-xs text-muted-foreground">{s.agents.days}</span>
              </SettingRow>
            </Section>
            <Section id="agent-keep-awake" title={s.pages.agents.keepAwake.title} description={s.agents.keepAwake.description}>
              <SettingRow label={s.agents.keepAwake.label} htmlFor="agents-keep-awake" hint={s.agents.keepAwake.hint}>
                <Select value={agentsKeepAwake} onValueChange={(v) => edit(setAgentsKeepAwake)(v as KeepAwakeMode)}>
                  <SelectTrigger id="agents-keep-awake" className="w-72">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(['off', 'system', 'display'] as const).map((mode) => (
                      <SelectItem key={mode} value={mode}>
                        {s.agents.keepAwake.modes[mode]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </SettingRow>
            </Section>
            <TerminalSettingsPage page="agents" />
          </>
        );
      case 'data':
        return (
          <>
            <Section id="export-import" title={s.pages.data.exportImport.title}>
              <SettingRow label={s.data.exportLabel} hint={s.data.exportHint}>
                <Button variant="outline" size="sm" onClick={handleExport}>
                  <Download />
                  {s.data.exportButton}
                </Button>
              </SettingRow>
              <SettingRow label={s.data.importLabel} hint={s.data.importHint}>
                <Button variant="outline" size="sm" onClick={handleImport}>
                  <Upload />
                  {s.data.importButton}
                </Button>
              </SettingRow>
            </Section>
            <Section id="backup" title={s.pages.data.backup.title}>
              <SettingRow
                label={s.data.repository}
                htmlFor="backup-repo-path"
                hint={s.data.repositoryHint}
                wide
              >
                <PathInput
                  id="backup-repo-path"
                  value={backupRepoPath}
                  onChange={edit(setBackupRepoPath)}
                  placeholder={s.data.repositoryPlaceholder}
                  pickerTitle={s.data.repositoryPicker}
                />
              </SettingRow>
              <SettingRow label={s.data.backupLabel} hint={s.data.backupHint}>
                <Button variant="outline" size="sm" onClick={handleBackup} disabled={isBackingUp || !settings.backupRepoPath}>
                  <Upload />
                  {isBackingUp ? s.data.backingUp : s.data.backupLabel}
                </Button>
              </SettingRow>
            </Section>
          </>
        );
      default:
        return <TerminalSettingsPage page={id} />;
    }
  };

  const titleOf = (id: string) => pages.find((p) => p.id === id)?.title ?? '';

  return (
    <Screen title={s.screen.title} actions={saveActions} fill>
      <SettingsLayout
        pages={pages}
        selected={selectedPage}
        onSelect={(id) => {
          setSelectedPage(id);
          storePage(PAGE_KEY, id);
        }}
        query={query}
        onQueryChange={setQuery}
        renderPage={renderPage}
        renderPageAction={(id) => <TerminalPageAction page={id} title={titleOf(id)} />}
        footer={
          // Info stays discreet: the guide and the changelog open from here (and the palette).
          <button type="button" className="zn-nav text-muted-foreground" onClick={() => useAppStore.getState().setCurrentView('info')}>
            <Info className="size-4 shrink-0" />
            <span className="truncate">{s.screen.guide}</span>
          </button>
        }
      />

      <TagDefinitionManager open={showTagManager} onOpenChange={setShowTagManager} />
      <StatusDefinitionManager open={showStatusManager} onOpenChange={setShowStatusManager} />

      {/* Import preview dialog */}
      <Dialog
        open={importDialogOpen}
        onOpenChange={(open) => {
          if (!isImporting) {
            setImportDialogOpen(open);
            if (!open) {
              setImportJson(null);
              setImportSummary(null);
            }
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{s.data.dialog.title}</DialogTitle>
            {importSummary && (
              <DialogDescription>
                {s.data.dialog.meta(importSummary.version, new Date(importSummary.exportedAt).toLocaleDateString())}
              </DialogDescription>
            )}
          </DialogHeader>
          {importSummary && (
            <div className="space-y-3">
              <ImportCheckboxRow
                id="projects"
                label={s.data.dialog.projects}
                count={importSummary.projectsCount}
                checked={importOptions.projects}
                disabled={importSummary.projectsCount === 0}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, projects: !!v }))}
              />
              <ImportCheckboxRow
                id="scripts"
                label={s.data.dialog.scripts}
                count={importSummary.scriptsCount}
                checked={importOptions.scripts}
                disabled={importSummary.scriptsCount === 0}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, scripts: !!v }))}
              />
              <ImportCheckboxRow
                id="tools"
                label={s.data.dialog.tools}
                count={importSummary.toolsCount}
                checked={importOptions.tools}
                disabled={importSummary.toolsCount === 0}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, tools: !!v }))}
              />
              <ImportCheckboxRow
                id="apps"
                label={s.data.dialog.apps}
                count={importSummary.appsCount}
                checked={importOptions.apps}
                disabled={importSummary.appsCount === 0}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, apps: !!v }))}
              />
              <ImportCheckboxRow
                id="shellConfig"
                label={s.data.dialog.shellConfig}
                count={importSummary.aliasesCount}
                checked={importOptions.shellConfig}
                disabled={importSummary.aliasesCount === 0}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, shellConfig: !!v }))}
              />
              <ImportCheckboxRow
                id="tagsAndStatuses"
                label={s.data.dialog.tagsAndStatuses}
                count={importSummary.tagDefinitionsCount}
                extra={importSummary.statusDefinitionsCount > 0 ? s.data.dialog.statusesExtra(importSummary.statusDefinitionsCount) : undefined}
                checked={importOptions.tagsAndStatuses}
                disabled={importSummary.tagDefinitionsCount === 0 && importSummary.statusDefinitionsCount === 0}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, tagsAndStatuses: !!v }))}
              />
              <ImportCheckboxRow
                id="settings"
                label={s.data.dialog.settings}
                subtitle={s.data.dialog.replacesCurrent}
                checked={importOptions.settings}
                disabled={!importSummary.hasSettings}
                onCheckedChange={(v) => setImportOptions((o) => ({ ...o, settings: !!v }))}
              />
            </div>
          )}
          <DialogFooter>
            <Button
              variant="ghost"
              onClick={() => {
                setImportDialogOpen(false);
                setImportJson(null);
                setImportSummary(null);
              }}
              disabled={isImporting}
            >
              {t.common.cancel}
            </Button>
            <Button onClick={handleConfirmImport} disabled={isImporting || !Object.values(importOptions).some(Boolean)}>
              {isImporting ? s.data.dialog.importing : s.data.dialog.import}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Screen>
  );
}

// ============================================================================
// Appearance — the three Zinc seeds. The mode is saved in the app settings
// (the CLI reads it, and it can follow the OS); accent and neutral are
// per-machine and apply instantly through the theme store.
// ============================================================================

const themeModeOptions = (t: Messages): { value: ThemeMode; label: string; icon: typeof Sun }[] => [
  { value: 'light', label: t.settings.appearance.light, icon: Sun },
  { value: 'dark', label: t.settings.appearance.dark, icon: Moon },
  { value: 'system', label: t.settings.appearance.system, icon: MonitorCog },
];

/**
 * The size of CortX's interface, saved at once (as a zoom you choose once).
 * Ctrl+= / Ctrl+− / Ctrl+0 zoom on top of it in the main window. The
 * terminals and the agent view keep their own sizes.
 */
function InterfaceSizeRow() {
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const t = useT();
  const value = String(settings?.appearance.interfaceSize ?? 100);
  return (
    <SettingRow label={t.settings.appearance.interfaceSize} hint={t.settings.appearance.interfaceSizeHint}>
      <Segmented
        size="sm"
        value={value}
        onChange={(v) => {
          if (settings) void updateSettings({ ...settings, appearance: { ...settings.appearance, interfaceSize: Number(v) } });
        }}
        options={INTERFACE_SIZES.map((n) => ({ value: String(n), label: `${n}%` }))}
      />
    </SettingRow>
  );
}

function AppearanceSection({ theme, onThemeChange }: { theme: ThemeMode; onThemeChange: (value: ThemeMode) => void }) {
  const { accent, neutral, setColors, reset } = useThemeStore();
  const t = useT();
  const a = t.settings.appearance;
  const dark = document.documentElement.classList.contains('dark');
  const presetId = 'preset' in accent ? accent.preset : null;
  const customHex = 'color' in accent ? accent.color : null;
  const isDefault =
    neutral === DEFAULT_COLORS.neutral && presetId !== null && 'preset' in DEFAULT_COLORS.accent && presetId === DEFAULT_COLORS.accent.preset;

  return (
    <Section
      id="appearance"
      title={t.settings.pages.appearance.colours.title}
      action={
        <Button variant="ghost" size="xs" onClick={reset} disabled={isDefault}>
          <RotateCcw />
          {a.reset}
        </Button>
      }
    >
      <SettingRow label={a.mode} hint={a.modeHint}>
        <Segmented size="sm" value={theme} onChange={onThemeChange} options={themeModeOptions(t)} />
      </SettingRow>

      <InterfaceSizeRow />

      <SettingRow label={a.accent} hint={a.accentHint} wide>
        <div className="flex flex-wrap items-center gap-2">
          {ZINC_ACCENTS.map((p) => {
            const active = presetId === p.id;
            const color = dark ? p.dark : p.light;
            return (
              <button
                key={p.id}
                type="button"
                title={a.accents[p.id] ?? p.name}
                aria-label={a.accents[p.id] ?? p.name}
                aria-pressed={active}
                onClick={() => setColors({ accent: { preset: p.id } })}
                className={cn(
                  'grid size-7 place-items-center rounded-full border border-border transition-shadow',
                  active && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
                )}
                style={{ backgroundColor: color }}
              >
                {active && <Check className="size-3.5" style={{ color: accentForeground(color) }} />}
              </button>
            );
          })}
          <span className="mx-1 h-5 w-px bg-border" />
          {/* CortX's own picker, not `<input type="color">`: that one opens
              Windows' colour dialog, which knows nothing of the app's theme. */}
          <ColorField
            value={customHex ?? ''}
            onChange={(hex) => {
              if (/^#[0-9a-fA-F]{6}$/.test(hex)) setColors({ accent: { color: hex.toLowerCase() } });
            }}
            swatches={ZINC_ACCENTS.map((p) => (dark ? p.dark : p.light))}
            aria-label={a.customAccent}
            trigger={
              <button
                type="button"
                title={a.customColour}
                aria-label={a.customAccent}
                className={cn(
                  'grid size-7 cursor-pointer place-items-center rounded-full border border-dashed border-border-strong',
                  customHex && 'border-solid ring-2 ring-ring ring-offset-2 ring-offset-background'
                )}
                style={customHex ? { backgroundColor: customHex } : undefined}
              >
                {customHex ? (
                  <Check className="size-3.5" style={{ color: accentForeground(customHex) }} />
                ) : (
                  <Palette className="size-3.5 text-faint" />
                )}
              </button>
            }
          />
          {customHex && <span className="font-mono text-xs text-faint">{customHex}</span>}
        </div>
      </SettingRow>

      <SettingRow label={a.neutral} hint={a.neutralHint}>
        <Segmented<NeutralId>
          size="sm"
          value={neutral}
          onChange={(value) => setColors({ neutral: value })}
          options={ZINC_NEUTRALS.map((n) => ({ value: n.id, label: a.neutrals[n.id] ?? n.name }))}
        />
      </SettingRow>
    </Section>
  );
}

// ============================================================================
// Tags / statuses (definitions live in dialogs; the card shows a preview)
// ============================================================================

function TagsSection({ onManage }: { onManage: () => void }) {
  const { tagDefinitions } = useAppStore();
  const t = useT();
  const sorted = [...tagDefinitions].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  return (
    <Section
      id="tags"
      title={t.settings.pages.library.tags.title}
      description={t.settings.library.tags.description}
      action={
        <Button variant="outline" size="sm" onClick={onManage}>
          {t.settings.library.tags.manage}
        </Button>
      }
    >
      <SectionBody>
        {sorted.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {sorted.map((def) => (
              <Chip key={def.name} color={def.color} neutral={!def.color} dot={false}>
                {def.name}
              </Chip>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t.settings.library.tags.empty}</p>
        )}
      </SectionBody>
    </Section>
  );
}

function StatusesSection({ onManage }: { onManage: () => void }) {
  const { statusDefinitions } = useAppStore();
  const t = useT();
  const sorted = [...statusDefinitions].sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  return (
    <Section
      id="statuses"
      title={t.settings.pages.library.statuses.title}
      description={t.settings.library.statuses.description}
      action={
        <Button variant="outline" size="sm" onClick={onManage}>
          {t.settings.library.statuses.manage}
        </Button>
      }
    >
      <SectionBody>
        {sorted.length > 0 ? (
          <div className="flex flex-wrap gap-1.5">
            {sorted.map((def) => (
              <Chip key={def.name} color={def.color} neutral={!def.color}>
                {def.name}
              </Chip>
            ))}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t.settings.library.statuses.empty}</p>
        )}
      </SectionBody>
    </Section>
  );
}

// ============================================================================
// Shell profile (cortx init)
// ============================================================================

const SHELL_INIT_LINES: { shell: string; label: string; profileLine: string; profileFile: string }[] = [
  {
    shell: 'powershell',
    label: 'PowerShell',
    profileLine: 'cortx init powershell | Out-String | Invoke-Expression',
    profileFile: '$PROFILE',
  },
  { shell: 'bash', label: 'Bash', profileLine: 'eval "$(cortx init bash)"', profileFile: '~/.bashrc' },
  { shell: 'zsh', label: 'Zsh', profileLine: 'eval "$(cortx init zsh)"', profileFile: '~/.zshrc' },
  { shell: 'fish', label: 'Fish', profileLine: 'cortx init fish | source', profileFile: '~/.config/fish/config.fish' },
];

function ShellSetupSection() {
  const { aliases } = useAppStore();
  const t = useT();
  const sh = t.settings.shell.init;
  const [selectedShell, setSelectedShell] = useState('powershell');
  const [copiedLine, setCopiedLine] = useState(false);
  const [showPreview, setShowPreview] = useState(false);
  const [previewOutput, setPreviewOutput] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);

  const selected = SHELL_INIT_LINES.find((s) => s.shell === selectedShell) ?? SHELL_INIT_LINES[0];

  const handleCopyLine = async () => {
    try {
      await navigator.clipboard.writeText(selected.profileLine);
      setCopiedLine(true);
      setTimeout(() => setCopiedLine(false), 2000);
      toast.success(sh.copied);
    } catch {
      toast.error(sh.copyFailed);
    }
  };

  const handleTogglePreview = async () => {
    if (showPreview) {
      setShowPreview(false);
      return;
    }
    setIsGenerating(true);
    try {
      const output = await generateShellInit(selectedShell);
      setPreviewOutput(output);
      setShowPreview(true);
    } catch (e) {
      toast.error(sh.previewFailed, { description: String(e) });
    } finally {
      setIsGenerating(false);
    }
  };

  return (
    <Section
      id="shell-init"
      title={t.settings.pages.shell.shellInit.title}
      description={sh.description(aliases.length)}
    >
      <SettingRow label={sh.shell}>
        <Segmented
          size="sm"
          value={selectedShell}
          onChange={(shell) => {
            setSelectedShell(shell);
            setShowPreview(false);
            setPreviewOutput(null);
          }}
          options={SHELL_INIT_LINES.map((s) => ({ value: s.shell, label: s.label }))}
        />
      </SettingRow>
      <SettingRow label={sh.addTo(selected.profileFile)} wide>
        <div className="flex items-center gap-2">
          <code className="flex-1 select-all overflow-x-auto whitespace-nowrap rounded-sm border border-border bg-surface-sunken px-3 py-1.5 font-mono text-xs">
            {selected.profileLine}
          </code>
          <Button variant="outline" size="icon" className="shrink-0" onClick={handleCopyLine} aria-label={sh.copyLine} title={t.common.copy}>
            {copiedLine ? <Check className="text-st-done" /> : <Copy />}
          </Button>
        </div>
      </SettingRow>
      <SettingRow label={sh.generated} hint={sh.generatedHint} wide={showPreview && !!previewOutput}>
        <Button variant="ghost" size="sm" onClick={handleTogglePreview} disabled={isGenerating}>
          {showPreview ? <ChevronUp /> : <ChevronDown />}
          {isGenerating ? sh.generating : showPreview ? sh.hide : sh.show}
        </Button>
        {showPreview && previewOutput && (
          <pre className="mt-2.5 max-h-48 overflow-auto whitespace-pre-wrap rounded-sm border border-border bg-surface-sunken p-3 font-mono text-[11px] text-muted-foreground">
            {previewOutput}
          </pre>
        )}
      </SettingRow>
    </Section>
  );
}

// ============================================================================
// Import Checkbox Row
// ============================================================================

function ImportCheckboxRow({
  id,
  label,
  count,
  extra,
  subtitle,
  checked,
  disabled,
  onCheckedChange,
}: {
  id: string;
  label: string;
  count?: number;
  extra?: string;
  subtitle?: string;
  checked: boolean;
  disabled: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const countLabel = count !== undefined ? (extra ? `${count} ${label.toLowerCase()}, ${extra}` : `${count}`) : undefined;

  return (
    <div className={cn('flex items-center gap-3', disabled && 'opacity-50')}>
      <Checkbox id={`import-${id}`} checked={checked && !disabled} disabled={disabled} onCheckedChange={onCheckedChange} />
      <label htmlFor={`import-${id}`} className="flex-1 cursor-pointer select-none text-sm">
        {label}
        {countLabel && <span className="ml-1 text-muted-foreground">({countLabel})</span>}
        {subtitle && <span className="ml-1 text-xs text-muted-foreground">({subtitle})</span>}
      </label>
    </div>
  );
}


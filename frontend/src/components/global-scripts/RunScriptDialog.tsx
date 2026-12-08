/**
 * Run a global script: its parameters, a preset, extra arguments, and where
 * it runs — the script's own folder, the active terminal's, a project's, or
 * another one. The choices are prepared by the backend
 * (`cortx_core::run_prep`), the same way the TUI and `cortx run` do, and
 * remembered for the script's next run, in all three.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Select, SelectContent, SelectGroup, SelectItem, SelectLabel, SelectSeparator, SelectTrigger, SelectValue } from '@/components/ui/select';
import { AlertTriangle, FolderOpen, Play, RotateCcw } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import { toast } from 'sonner';
import * as api from '@/lib/tauri';
import { activeTerminalId, terminalCwd } from '@/components/terminal/actions';
import type { GlobalScript, PreparedRun, RunChoices, WorkingDirChoice } from '@/types';
import { msg, useT } from '@/i18n';

/** Before CORT-61 the app kept the last run here; read once, then the backend keeps it. */
const OLD_PREFIX = 'cortx-run:';

function oldSavedChoices(scriptId: string): RunChoices | null {
  try {
    const raw = localStorage.getItem(OLD_PREFIX + scriptId);
    if (!raw) return null;
    const s = JSON.parse(raw) as { workingDir?: string; paramValues?: Record<string, string>; paramEnabled?: Record<string, boolean>; extraArgs?: string; presetId?: string };
    return {
      values: s.paramValues ?? {},
      enabled: s.paramEnabled ?? {},
      extraArgs: s.extraArgs ?? '',
      presetId: s.presetId && s.presetId !== '__none__' ? s.presetId : undefined,
      workingDir: s.workingDir?.trim() ? { kind: 'path', path: s.workingDir.trim() } : { kind: 'script' },
    };
  } catch {
    return null;
  }
}

/** Folder holding the script file, or '' when the script isn't a file. */
function scriptFolder(script: GlobalScript): string {
  if (!script.scriptPath?.trim()) return '';
  const normalized = script.scriptPath.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash > 0 ? normalized.slice(0, lastSlash) : '';
}

/** The active terminal's folder, when the app knows one. */
function activeTerminalFolder(): string | undefined {
  try {
    const id = activeTerminalId();
    return id ? terminalCwd(id) : undefined;
  } catch {
    return undefined;
  }
}

interface RunScriptDialogProps {
  script: GlobalScript | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** The "Runs in" select's value: `script`, `here`, `project:<id>`, `other`. */
function choiceKey(choice: WorkingDirChoice, projects: { id: string; rootPath: string }[]): string {
  if (choice.kind !== 'path') return choice.kind;
  const p = projects.find((x) => x.rootPath === choice.path);
  return p ? `project:${p.id}` : 'other';
}

export function RunScriptDialog({ script, open: isOpen, onOpenChange }: RunScriptDialogProps) {
  const t = useT();
  const tr = t.main.globalScripts.run;
  const projects = useAppStore((s) => s.projects);
  const openTerminal = useAppStore((s) => s.openTerminal);
  const [choices, setChoices] = useState<RunChoices | null>(null);
  const [here, setHere] = useState<string | undefined>(undefined);
  const [preview, setPreview] = useState<PreparedRun | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  // "Other folder" chosen, even before a path is typed.
  const [otherOpen, setOtherOpen] = useState(false);

  // The starting choices: the last run's (the app's older ones once), else the defaults.
  useEffect(() => {
    if (!isOpen || !script) return;
    setHere(activeTerminalFolder());
    setChoices(null);
    setOtherOpen(false);
    const old = oldSavedChoices(script.id);
    if (old) {
      setChoices(old);
      return;
    }
    api
      .globalScriptRunChoices(script.id)
      .then(setChoices)
      .catch((e) => toast.error(msg().main.globalScripts.run.readFailed, { description: String(e) }));
  }, [isOpen, script]);

  // The command it would run, and where — or what stops it — as you change things.
  const seq = useRef(0);
  useEffect(() => {
    if (!script || !choices) return;
    const n = ++seq.current;
    const timer = window.setTimeout(() => {
      api
        .previewGlobalScriptRun(script.id, choices, here)
        .then((run) => {
          if (n !== seq.current) return;
          setPreview(run);
          setProblem(null);
        })
        .catch((e) => {
          if (n !== seq.current) return;
          setProblem(String(e));
        });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [script, choices, here]);

  const projectChoices = useMemo(() => projects.filter((p) => p.rootPath?.trim()).sort((a, b) => a.name.localeCompare(b.name)), [projects]);

  if (!script) return null;
  const folder = scriptFolder(script);
  const ownFolder = script.workingDir?.trim() || folder;
  const update = (patch: Partial<RunChoices>) => setChoices((c) => (c ? { ...c, ...patch } : c));
  const setValue = (name: string, value: string) => setChoices((c) => (c ? { ...c, values: { ...c.values, [name]: value } } : c));
  const setEnabled = (name: string, on: boolean) => setChoices((c) => (c ? { ...c, enabled: { ...c.enabled, [name]: on } } : c));

  const applyPreset = (presetId: string) => {
    void api
      .globalScriptDefaultChoices(script.id, presetId === '__none__' ? undefined : presetId)
      .then((d) => setChoices((c) => (c ? { ...d, extraArgs: c.extraArgs, workingDir: c.workingDir } : d)))
      .catch(() => {});
  };

  const onRunsIn = (key: string) => {
    if (!choices) return;
    setOtherOpen(key === 'other');
    if (key === 'script' || key === 'here') update({ workingDir: { kind: key } });
    else if (key.startsWith('project:')) {
      const p = projects.find((x) => `project:${x.id}` === key);
      if (p) update({ workingDir: { kind: 'path', path: p.rootPath } });
    } else if (key === 'other') {
      update({ workingDir: { kind: 'path', path: choices.workingDir.kind === 'path' ? choices.workingDir.path : '' } });
    }
  };

  const browse = async (apply: (path: string) => void, directory = true) => {
    try {
      const selected = await open({ directory, multiple: false, title: directory ? tr.chooseFolder : tr.chooseFile });
      if (selected && typeof selected === 'string') apply(selected);
    } catch {
      // ignore
    }
  };

  const handleRun = async () => {
    if (!choices || problem) return;
    setIsRunning(true);
    try {
      await api.runGlobalScriptWith(script.id, choices, here);
      try {
        localStorage.removeItem(OLD_PREFIX + script.id);
      } catch {
        // ignore
      }
      await openTerminal('global-script', script.id);
      onOpenChange(false);
    } catch (e) {
      toast.error(tr.runFailed, { description: String(e) });
    } finally {
      setIsRunning(false);
    }
  };

  const runsInKey = choices ? (otherOpen ? 'other' : choiceKey(choices.workingDir, projectChoices)) : 'script';
  const commandText = preview ? [preview.program, ...preview.args].map((a) => (/\s/.test(a) || !a ? `"${a}"` : a)).join(' ') : script.command;

  return (
    <Dialog open={isOpen} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Play className="size-4 text-primary" />
            {tr.title(script.name)}
          </DialogTitle>
          <DialogDescription asChild>
            <div className="mt-1 space-y-1">
              <code className="block w-full rounded-sm border border-border bg-muted/60 px-2.5 py-1.5 font-mono text-[11px] leading-relaxed break-all text-foreground/80">
                {commandText}
              </code>
              {preview && (
                <span className="block truncate text-[11px] text-muted-foreground" title={preview.workingDir}>
                  {tr.inFolder}<code className="font-mono">{preview.workingDir}</code>
                </span>
              )}
            </div>
          </DialogDescription>
        </DialogHeader>

        {!choices ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{t.common.loading}</p>
        ) : (
          <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6">
            {/* Where it runs */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{tr.runsIn}</Label>
              <Select value={runsInKey} onValueChange={onRunsIn}>
                <SelectTrigger size="sm" className="w-full text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="script">
                    {tr.scriptFolder}
                    <span className="ml-1.5 font-mono text-[11px] text-faint">{ownFolder || tr.noneSet}</span>
                  </SelectItem>
                  {here && (
                    <SelectItem value="here">
                      {tr.terminalFolder} <span className="ml-1.5 font-mono text-[11px] text-faint">{here}</span>
                    </SelectItem>
                  )}
                  {projectChoices.length > 0 && (
                    <>
                      <SelectSeparator />
                      <SelectGroup>
                        <SelectLabel>{tr.projects}</SelectLabel>
                        {projectChoices.map((p) => (
                          <SelectItem key={p.id} value={`project:${p.id}`}>
                            {p.name} <span className="ml-1.5 font-mono text-[11px] text-faint">{p.rootPath}</span>
                          </SelectItem>
                        ))}
                      </SelectGroup>
                    </>
                  )}
                  <SelectSeparator />
                  <SelectItem value="other">{tr.otherFolder}</SelectItem>
                </SelectContent>
              </Select>
              {runsInKey === 'other' && (
                <div className="flex gap-2">
                  <Input
                    value={choices.workingDir.kind === 'path' ? choices.workingDir.path : ''}
                    onChange={(e) => update({ workingDir: { kind: 'path', path: e.target.value } })}
                    placeholder={tr.pathPlaceholder}
                    className="font-mono text-[12px]"
                  />
                  <Button
                    variant="outline"
                    size="icon"
                    onClick={() => void browse((path) => update({ workingDir: { kind: 'path', path } }))}
                    title={t.common.browse}
                    aria-label={t.main.globalScripts.form.browseFolder}
                  >
                    <FolderOpen />
                  </Button>
                </div>
              )}
            </div>

            {/* Parameters */}
            {script.parameters.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="eyebrow">{t.main.globalScripts.params.title}</span>
                  <div className="flex items-center gap-1">
                    {script.parameterPresets.length > 0 && (
                      <Select value={choices.presetId ?? '__none__'} onValueChange={applyPreset}>
                        <SelectTrigger size="sm" className="w-[170px] text-xs">
                          <SelectValue placeholder={tr.presetPlaceholder} />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="__none__">{tr.noPreset}</SelectItem>
                          {script.parameterPresets.map((p) => (
                            <SelectItem key={p.id} value={p.id}>
                              {p.name}
                              {p.id === script.defaultPresetId ? tr.defaultSuffix : ''}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => applyPreset(script.defaultPresetId ?? '__none__')}
                      title={tr.backToDefaults}
                      aria-label={tr.backToDefaults}
                    >
                      <RotateCcw />
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  {script.parameters.map((param) => {
                    const isEnabled = param.required || (choices.enabled[param.name] ?? false);
                    const isOptional = !param.required;
                    const value = choices.values[param.name] ?? '';
                    return (
                      <div
                        key={param.name}
                        className={cn(
                          'space-y-1.5 rounded-sm border p-2.5 transition-[opacity,border-color]',
                          isEnabled ? 'border-border bg-card/60' : 'border-border/60 opacity-60'
                        )}
                      >
                        <div className="flex items-center gap-2">
                          {isOptional && <Checkbox checked={isEnabled} onCheckedChange={(checked) => setEnabled(param.name, checked === true)} />}
                          <Label className="flex-1 flex-wrap gap-x-1.5 gap-y-0.5 text-xs">
                            <span className="font-medium">{param.name}</span>
                            {param.required && <span className="-ml-1 text-destructive">*</span>}
                            {param.nargs && <Badge variant="info">{param.nargs === '+' ? t.main.globalScripts.params.multi : t.main.globalScripts.params.nValues(param.nargs)}</Badge>}
                            {(param.longFlag || param.shortFlag) && (
                              <code className="font-mono text-[11px] text-faint">{param.longFlag || param.shortFlag}</code>
                            )}
                            {param.description && <span className="font-normal text-muted-foreground">— {param.description}</span>}
                          </Label>
                        </div>

                        {isEnabled && (
                          <div className={isOptional ? 'pl-6' : ''}>
                            {param.paramType === 'bool' ? (
                              <div className="flex items-center gap-2">
                                <Switch checked={value === 'true'} onCheckedChange={(checked) => setValue(param.name, checked ? 'true' : 'false')} />
                                <span className="text-xs text-muted-foreground">{value === 'true' ? tr.on : tr.off}</span>
                              </div>
                            ) : param.paramType === 'enum' && param.enumValues.length > 0 && !param.nargs ? (
                              <Select value={value} onValueChange={(v) => setValue(param.name, v)}>
                                <SelectTrigger size="sm" className="w-full text-xs">
                                  <SelectValue placeholder={tr.choose} />
                                </SelectTrigger>
                                <SelectContent>
                                  {param.enumValues.map((v) => (
                                    <SelectItem key={v} value={v}>
                                      {v}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            ) : (
                              <div className="flex gap-2">
                                <Input
                                  value={value}
                                  inputMode={param.paramType === 'number' ? 'decimal' : undefined}
                                  onChange={(e) => setValue(param.name, e.target.value)}
                                  placeholder={
                                    param.paramType === 'enum' && param.enumValues.length
                                      ? param.enumValues.join(' ')
                                      : param.nargs
                                        ? tr.valuesPlaceholder
                                        : param.defaultValue || `${param.name}…`
                                  }
                                  className="h-8 font-mono text-xs"
                                />
                                {param.paramType === 'path' && (
                                  <Button
                                    variant="outline"
                                    size="icon-sm"
                                    onClick={() => void browse((p) => setValue(param.name, p), false)}
                                    title={t.common.browse}
                                    aria-label={tr.browseFor(param.name)}
                                  >
                                    <FolderOpen />
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Extra Arguments */}
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-muted-foreground">{tr.extraArgs}</Label>
              <Textarea
                value={choices.extraArgs}
                onChange={(e) => update({ extraArgs: e.target.value })}
                placeholder={tr.extraArgsPlaceholder}
                className="resize-none font-mono text-[12px]"
                rows={2}
              />
            </div>

            {problem && (
              <p className="flex items-start gap-1.5 text-xs text-destructive">
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
                {problem}
              </p>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>
            {t.common.cancel}
          </Button>
          <Button onClick={() => void handleRun()} disabled={isRunning || !choices || !!problem}>
            <Play />
            {isRunning ? tr.starting : t.common.run}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

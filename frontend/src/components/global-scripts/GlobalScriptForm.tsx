import { useState, useEffect, useRef } from 'react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { TagBadge } from '@/components/ui/TagBadge';
import { ComboboxInput } from '@/components/ui/combobox-input';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { FileSearch, FolderOpen } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import type { GlobalScript, CreateGlobalScriptInput, UpdateGlobalScriptInput } from '@/types';
import { useT } from '@/i18n';
import { IconField } from '@/components/ui/EntityIcon';

const SCRIPT_COLORS = [
  '#8b5cf6', '#06b6d4', '#f97316', '#22c55e',
  '#ec4899', '#eab308', '#3b82f6', '#ef4444',
];

interface GlobalScriptFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  script?: GlobalScript;
  onSubmit: (data: CreateGlobalScriptInput | UpdateGlobalScriptInput) => Promise<void>;
}

export function GlobalScriptForm({ open, onOpenChange, script, onSubmit }: GlobalScriptFormProps) {
  const tr = useT();
  const tf = tr.main.globalScripts.form;
  const { tagDefinitions, statusDefinitions } = useAppStore();

  const [name, setName] = useState('');
  const [icon, setIcon] = useState('');
  const [description, setDescription] = useState('');
  const [command, setCommand] = useState('');
  const [scriptPath, setScriptPath] = useState('');
  const [workingDir, setWorkingDir] = useState('');
  // KEY=value, one a line: what the script gets on top of your environment.
  const [envText, setEnvText] = useState('');
  const [status, setStatus] = useState('');
  const [color, setColor] = useState(SCRIPT_COLORS[0]);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [showTagSuggestions, setShowTagSuggestions] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tagInputRef = useRef<HTMLInputElement>(null);

  const isEditing = !!script;

  const handleBrowseScriptPath = async () => {
    try {
      const selected = await openDialog({
        directory: false,
        multiple: false,
        title: tr.main.scripts.form.pickFile,
        filters: [
          {
            name: tr.main.scripts.title,
            extensions: ['sh', 'ps1', 'bat', 'cmd', 'py', 'js', 'ts', 'rb', 'pl', '*'],
          },
        ],
      });
      if (selected && typeof selected === 'string') {
        setScriptPath(selected);
        if (!name.trim()) {
          const normalized = selected.replace(/\\/g, '/');
          const lastSlash = normalized.lastIndexOf('/');
          const filename = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
          const lastDot = filename.lastIndexOf('.');
          setName(lastDot > 0 ? filename.slice(0, lastDot) : filename);
        }
      }
    } catch (error) {
      console.error('Failed to open file dialog:', error);
    }
  };

  useEffect(() => {
    if (open) {
      if (script) {
        setName(script.name);
        setIcon(script.icon || '');
        setDescription(script.description || '');
        setCommand(script.command);
        setScriptPath(script.scriptPath || '');
        setWorkingDir(script.workingDir || '');
        setEnvText(Object.entries(script.envVars ?? {}).map(([k, v]) => `${k}=${v}`).join('\n'));
        setStatus(script.status || '');
        setColor(script.color || SCRIPT_COLORS[0]);
        setTags([...script.tags]);
      } else {
        setName('');
        setIcon('');
        setDescription('');
        setCommand('');
        setScriptPath('');
        setWorkingDir('');
        setEnvText('');
        setStatus('');
        setColor(SCRIPT_COLORS[Math.floor(Math.random() * SCRIPT_COLORS.length)]);
        setTags([]);
      }
      setTagInput('');
      setShowTagSuggestions(false);
      setError(null);
    }
  }, [open, script]);

  const addTag = (tag: string) => {
    const trimmed = tag.trim().toLowerCase();
    if (trimmed && !tags.some((t) => t.toLowerCase() === trimmed)) {
      setTags([...tags, trimmed]);
    }
    setTagInput('');
    setShowTagSuggestions(false);
    tagInputRef.current?.focus();
  };

  const removeTag = (tag: string) => {
    setTags(tags.filter((t) => t !== tag));
  };

  const handleTagInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      if (tagInput.trim()) {
        addTag(tagInput);
      }
    } else if (e.key === 'Backspace' && !tagInput && tags.length > 0) {
      setTags(tags.slice(0, -1));
    }
  };

  const tagSuggestions = tagInput.trim()
    ? tagDefinitions.filter(
        (d) =>
          d.name.toLowerCase().includes(tagInput.toLowerCase()) &&
          !tags.some((t) => t.toLowerCase() === d.name.toLowerCase())
      )
    : tagDefinitions.filter(
        (d) => !tags.some((t) => t.toLowerCase() === d.name.toLowerCase())
      );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError(tr.main.scripts.form.nameRequired);
      return;
    }
    if (!command.trim()) {
      setError(tr.main.scripts.form.commandRequired);
      return;
    }
    const envVars: Record<string, string> = {};
    for (const line of envText.split('\n')) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq <= 0) {
        setError(tf.envInvalid(t));
        return;
      }
      envVars[t.slice(0, eq).trim()] = t.slice(eq + 1);
    }
    setIsSubmitting(true);
    try {
      // Editing, an emptied field is sent empty: that clears it.
      const blank = isEditing ? '' : undefined;
      const data: CreateGlobalScriptInput | UpdateGlobalScriptInput = {
        name: name.trim(),
        // Sent empty when editing: that clears it.
        icon: icon || (isEditing ? '' : undefined),
        description: description.trim() || blank,
        command: command.trim(),
        scriptPath: scriptPath.trim() || blank,
        workingDir: workingDir.trim() || blank,
        envVars: isEditing || Object.keys(envVars).length ? envVars : undefined,
        color,
        tags: tags.length > 0 ? tags : undefined,
        // Sent even when empty: an empty status is how the backend is told to clear it.
        status: status.trim(),
      };
      await onSubmit(data);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{isEditing ? tr.main.scripts.edit : tr.main.scripts.add}</DialogTitle>
            <DialogDescription>
              {isEditing
                ? tr.main.scripts.form.editDescription
                : tf.addDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6">
            <div className="flex items-end gap-3">
              <IconField value={icon} onChange={setIcon} size={36} />
              <div className="min-w-0 flex-1 space-y-2">
                <Label htmlFor="gs-name">{tf.name}</Label>
                <Input
                  id="gs-name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={tf.namePlaceholder}
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-description">{tr.main.scripts.form.description}</Label>
              <Textarea
                id="gs-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tr.main.scripts.form.descriptionPlaceholder}
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-command">{tr.main.scripts.form.command}</Label>
              <Input
                id="gs-command"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={tf.commandPlaceholder}
                className="font-mono text-[12px]"
              />
              {scriptPath && command.includes('{{SCRIPT_FILE}}') && (
                <p className="text-xs text-muted-foreground">
                  {tf.scriptFileReplaced.before}<code className="rounded-xs bg-muted px-1 font-mono">{'{{SCRIPT_FILE}}'}</code>{tf.scriptFileReplaced.after}
                </p>
              )}
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-script-path">{tf.scriptFile}</Label>
              <div className="flex gap-2">
                <Input
                  id="gs-script-path"
                  value={scriptPath}
                  onChange={(e) => setScriptPath(e.target.value)}
                  placeholder={tf.scriptFilePlaceholder}
                  className="flex-1 font-mono text-[12px]"
                />
                <Button type="button" variant="outline" size="icon" onClick={handleBrowseScriptPath} title={tr.common.browse} aria-label={tr.main.scripts.form.browseFile}>
                  <FileSearch />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {tf.scriptFileHint.before}<code className="rounded-xs bg-muted px-1 font-mono">{'{{SCRIPT_FILE}}'}</code>{tf.scriptFileHint.after}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-working-dir">{tf.runsIn}</Label>
              <div className="flex gap-2">
                <Input
                  id="gs-working-dir"
                  value={workingDir}
                  onChange={(e) => setWorkingDir(e.target.value)}
                  placeholder={scriptPath.trim() ? tf.runsInScriptFolder : tf.runsInLaunch}
                  className="flex-1 font-mono text-[12px]"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  title={tr.common.browse}
                  aria-label={tf.browseFolder}
                  onClick={async () => {
                    try {
                      const selected = await openDialog({ directory: true, multiple: false, title: tf.pickRunsIn });
                      if (selected && typeof selected === 'string') setWorkingDir(selected);
                    } catch {
                      // ignore
                    }
                  }}
                >
                  <FolderOpen />
                </Button>
              </div>
              <p className="text-xs text-muted-foreground">
                {tf.runsInHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-env">{tf.env}</Label>
              <Textarea
                id="gs-env"
                value={envText}
                onChange={(e) => setEnvText(e.target.value)}
                placeholder={'DISCORD_TOKEN=…\nLOG_LEVEL=debug'}
                rows={2}
                spellCheck={false}
                className="font-mono text-[12px]"
              />
              <p className="text-xs text-muted-foreground">
                {tf.envHint.before}<code className="rounded-xs bg-muted px-1 font-mono">KEY=value</code>{tf.envHint.after}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-tags">{tr.main.projects.form.tags}</Label>
              <div className="relative">
                <div className="flex min-h-9 flex-wrap items-center gap-1 rounded-sm border border-input bg-[var(--bg-input)] px-2 py-1.5 shadow-soft transition-[border-color,box-shadow] focus-within:border-accent-border focus-within:ring-2 focus-within:ring-ring/40">
                  {tags.map((tag) => (
                    <TagBadge key={tag} tag={tag} tagDefinitions={tagDefinitions} onRemove={() => removeTag(tag)} />
                  ))}
                  <input
                    ref={tagInputRef}
                    id="gs-tags"
                    value={tagInput}
                    onChange={(e) => {
                      setTagInput(e.target.value);
                      setShowTagSuggestions(true);
                    }}
                    onFocus={() => setShowTagSuggestions(true)}
                    onBlur={() => {
                      // Delay to allow click on suggestion
                      setTimeout(() => setShowTagSuggestions(false), 150);
                    }}
                    onKeyDown={handleTagInputKeyDown}
                    placeholder={tags.length === 0 ? tf.tagsPlaceholder : ''}
                    className="min-w-[80px] flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
                  />
                </div>
                {showTagSuggestions && tagSuggestions.length > 0 && (
                  <div className="bg-popover absolute top-full z-10 mt-1 max-h-36 w-full overflow-y-auto rounded-lg border border-border-strong p-1.5 shadow-pop">
                    {tagSuggestions.map((def) => (
                      <button
                        key={def.name}
                        type="button"
                        className="flex w-full items-center gap-2 rounded-[calc(var(--radius-sm)-2px)] px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          addTag(def.name);
                        }}
                      >
                        <span
                          className="size-2.5 shrink-0 rounded-full"
                          style={{ backgroundColor: def.color || 'var(--text-faint)' }}
                        />
                        {def.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {tf.tagsHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="gs-status">{tr.main.projects.form.status}</Label>
              <ComboboxInput
                id="gs-status"
                value={status}
                onChange={setStatus}
                options={statusDefinitions.map((d) => d.name)}
                placeholder={tf.statusPlaceholder}
              />
            </div>

            <div className="space-y-2">
              <Label>{tr.main.service.form.color}</Label>
              <div className="flex gap-2">
                {SCRIPT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={tr.main.scripts.form.useColor(c)}
                    aria-pressed={color === c}
                    className={cn(
                      'size-6 rounded-full transition-[box-shadow,transform] hover:scale-110',
                      color === c && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
                    )}
                    style={{ backgroundColor: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
              </div>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {tr.common.cancel}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? tr.main.scripts.form.saving : isEditing ? tr.main.projects.form.saveChanges : tr.main.scripts.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

import { useState, useEffect } from 'react';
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
import { Checkbox } from '@/components/ui/checkbox';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { FolderOpen, FileSearch } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { Script, Service, CreateScriptInput, UpdateScriptInput } from '@/types';
import { useT } from '@/i18n';

// Calculate relative path from base to target
function getRelativePath(basePath: string, targetPath: string): string {
  // Normalize paths (convert backslashes to forward slashes)
  const normalizedBase = basePath.replace(/\\/g, '/').replace(/\/$/, '');
  const normalizedTarget = targetPath.replace(/\\/g, '/').replace(/\/$/, '');

  // If they're the same, return "."
  if (normalizedBase === normalizedTarget) {
    return '.';
  }

  // Check if target is inside base
  if (normalizedTarget.startsWith(normalizedBase + '/')) {
    return './' + normalizedTarget.slice(normalizedBase.length + 1);
  }

  // If target is not inside base, return the full path
  return targetPath;
}

// Get directory from file path
function getDirectory(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(0, lastSlash) : '.';
}

// Get filename without extension
function getBasename(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  const filename = lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
  const lastDot = filename.lastIndexOf('.');
  return lastDot > 0 ? filename.slice(0, lastDot) : filename;
}

const SCRIPT_COLORS = [
  '#8b5cf6', // violet
  '#06b6d4', // cyan
  '#f97316', // orange
  '#22c55e', // green
  '#ec4899', // pink
  '#eab308', // yellow
  '#3b82f6', // blue
  '#ef4444', // red
];

interface ScriptFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  script?: Script;
  services: Service[];
  projectPath?: string;
  onSubmit: (data: CreateScriptInput | UpdateScriptInput) => Promise<void>;
}

export function ScriptForm({ open, onOpenChange, script, services, projectPath, onSubmit }: ScriptFormProps) {
  const t = useT();
  const tf = t.main.scripts.form;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [command, setCommand] = useState('');
  const [scriptPath, setScriptPath] = useState('');
  const [workingDir, setWorkingDir] = useState('.');
  const [color, setColor] = useState(SCRIPT_COLORS[0]);
  const [linkedServiceIds, setLinkedServiceIds] = useState<string[]>([]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = !!script;

  const handleBrowseWorkingDir = async () => {
    if (!projectPath) return;

    try {
      const selected = await openDialog({
        directory: true,
        multiple: false,
        defaultPath: projectPath,
        title: t.main.service.form.pickFolder,
      });

      if (selected && typeof selected === 'string') {
        const relativePath = getRelativePath(projectPath, selected);
        setWorkingDir(relativePath);
      }
    } catch (error) {
      console.error('Failed to open folder dialog:', error);
    }
  };

  const handleBrowseScriptPath = async () => {
    if (!projectPath) return;

    try {
      const selected = await openDialog({
        directory: false,
        multiple: false,
        defaultPath: projectPath,
        title: tf.pickFile,
        filters: [
          {
            name: t.main.scripts.title,
            extensions: ['sh', 'ps1', 'bat', 'cmd', 'py', 'js', 'ts', 'rb', 'pl', '*'],
          },
        ],
      });

      if (selected && typeof selected === 'string') {
        const relativePath = getRelativePath(projectPath, selected);
        setScriptPath(relativePath);

        // Auto-fill working directory if empty or default
        if (!workingDir.trim() || workingDir === '.') {
          const scriptDir = getDirectory(selected);
          const relativeDir = getRelativePath(projectPath, scriptDir);
          setWorkingDir(relativeDir);
        }

        // Auto-fill name if empty
        if (!name.trim()) {
          const baseName = getBasename(selected);
          if (baseName) {
            setName(baseName);
          }
        }
      }
    } catch (error) {
      console.error('Failed to open file dialog:', error);
    }
  };

  // Reset form when opening/closing or when script changes
  useEffect(() => {
    if (open) {
      if (script) {
        setName(script.name);
        setDescription(script.description || '');
        setCommand(script.command);
        setScriptPath(script.scriptPath || '');
        setWorkingDir(script.workingDir || '.');
        setColor(script.color || SCRIPT_COLORS[0]);
        setLinkedServiceIds(script.linkedServiceIds || []);
      } else {
        setName('');
        setDescription('');
        setCommand('');
        setScriptPath('');
        setWorkingDir('.');
        setColor(SCRIPT_COLORS[Math.floor(Math.random() * SCRIPT_COLORS.length)]);
        setLinkedServiceIds([]);
      }
      setError(null);
    }
  }, [open, script]);

  const toggleService = (serviceId: string) => {
    setLinkedServiceIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError(tf.nameRequired);
      return;
    }

    if (!command.trim()) {
      setError(tf.commandRequired);
      return;
    }

    setIsSubmitting(true);
    try {
      const data: CreateScriptInput | UpdateScriptInput = {
        name: name.trim(),
        description: description.trim() || undefined,
        command: command.trim(),
        scriptPath: scriptPath.trim() || undefined,
        workingDir: workingDir.trim() || '.',
        color,
        linkedServiceIds,
      };
      await onSubmit(data);
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : t.main.projects.form.genericError);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{isEditing ? t.main.scripts.edit : t.main.scripts.add}</DialogTitle>
            <DialogDescription>
              {isEditing
                ? tf.editDescription
                : tf.addDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-6 min-h-0 flex-1 space-y-4 overflow-y-auto px-6">
            <div className="space-y-2">
              <Label htmlFor="script-name">{tf.name}</Label>
              <Input
                id="script-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tf.namePlaceholder}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="description">{tf.description}</Label>
              <Textarea
                id="description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={tf.descriptionPlaceholder}
                rows={2}
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="command">{tf.command}</Label>
              <Input
                id="command"
                value={command}
                onChange={(e) => setCommand(e.target.value)}
                placeholder={tf.commandPlaceholder}
                className="font-mono text-[12px]"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="script-path">{tf.scriptPath}</Label>
              <div className="flex gap-2">
                <Input
                  id="script-path"
                  value={scriptPath}
                  onChange={(e) => setScriptPath(e.target.value)}
                  placeholder={tf.scriptPathPlaceholder}
                  className="flex-1 font-mono text-[12px]"
                />
                {projectPath && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleBrowseScriptPath}
                    title={tf.browseFile}
                    aria-label={tf.browseFile}
                  >
                    <FileSearch />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {tf.scriptPathHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label htmlFor="working-dir">{t.main.service.form.workingDir}</Label>
              <div className="flex gap-2">
                <Input
                  id="working-dir"
                  value={workingDir}
                  onChange={(e) => setWorkingDir(e.target.value)}
                  placeholder="."
                  className="flex-1 font-mono text-[12px]"
                />
                {projectPath && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handleBrowseWorkingDir}
                    title={tf.browseFolder}
                    aria-label={tf.browseFolder}
                  >
                    <FolderOpen />
                  </Button>
                )}
              </div>
              <p className="text-xs text-muted-foreground">
                {tf.workingDirHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label>{t.main.service.form.color}</Label>
              <div className="flex gap-2">
                {SCRIPT_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={tf.useColor(c)}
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

            {services.length > 0 && (
              <div className="space-y-2">
                <Label>{tf.linkedServices}</Label>
                <div className="max-h-32 space-y-2 overflow-y-auto rounded-sm border border-border bg-card/60 p-2.5">
                  {services.map((service) => (
                    <div key={service.id} className="flex items-center gap-2">
                      <Checkbox
                        id={`service-${service.id}`}
                        checked={linkedServiceIds.includes(service.id)}
                        onCheckedChange={() => toggleService(service.id)}
                      />
                      <label htmlFor={`service-${service.id}`} className="flex items-center gap-2 text-sm">
                        <span
                          className="size-2.5 rounded-full"
                          style={{ backgroundColor: service.color || 'var(--text-faint)' }}
                        />
                        {service.name}
                      </label>
                    </div>
                  ))}
                </div>
                <p className="text-xs text-muted-foreground">
                  {tf.linkedServicesHint}
                </p>
              </div>
            )}

            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? tf.saving : isEditing ? t.main.projects.form.saveChanges : t.main.scripts.add}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

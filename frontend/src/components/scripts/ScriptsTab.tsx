import { useState } from 'react';
import { useAppStore } from '@/stores/appStore';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/EmptyState';
import { ScriptItem } from './ScriptItem';
import { ScriptForm } from './ScriptForm';
import type { Project, Script, CreateScriptInput, UpdateScriptInput } from '@/types';
import { Plus, FileCode } from 'lucide-react';
import { toast } from 'sonner';
import { useT } from '@/i18n';

interface ScriptsTabProps {
  project: Project;
}

export function ScriptsTab({ project }: ScriptsTabProps) {
  const t = useT();
  const { addScript, updateScript, deleteScript, scriptRuntimes } = useAppStore();
  const [formOpen, setFormOpen] = useState(false);
  const [editingScript, setEditingScript] = useState<Script | undefined>();

  const scripts = project.scripts || [];
  const services = project.services || [];
  const total = scripts.length;
  const running = scripts.filter((s) => scriptRuntimes.get(s.id)?.status === 'running').length;

  const handleAdd = () => {
    setEditingScript(undefined);
    setFormOpen(true);
  };

  const handleEdit = (script: Script) => {
    setEditingScript(script);
    setFormOpen(true);
  };

  const handleDelete = async (script: Script) => {
    try {
      await deleteScript(script.id);
      toast.success(t.main.scripts.deleted(script.name));
    } catch (error) {
      toast.error(t.main.scripts.deleteFailed(script.name, error));
    }
  };

  const handleSubmit = async (data: CreateScriptInput | UpdateScriptInput) => {
    if (editingScript) {
      await updateScript(editingScript.id, data as UpdateScriptInput);
      toast.success(t.main.scripts.updated(data.name || editingScript.name));
    } else {
      await addScript(project.id, data as CreateScriptInput);
      toast.success(t.main.scripts.added(data.name ?? ''));
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold">{t.main.scripts.title}</h2>
          <p className="text-xs text-muted-foreground">
            {total === 0
              ? t.main.scripts.subtitleEmpty
              : t.main.scripts.subtitle(total, running)}
          </p>
        </div>
        <Button size="sm" variant={total === 0 ? 'default' : 'outline'} onClick={handleAdd}>
          <Plus className="size-4" />
          {t.main.scripts.add}
        </Button>
      </div>

      {total === 0 ? (
        <div className="rounded-lg border border-dashed border-border-strong">
          <EmptyState
            compact
            icon={FileCode}
            title={t.main.scripts.empty.title}
            description={t.main.scripts.empty.description}
            action={
              <Button onClick={handleAdd}>
                <Plus />
                {t.main.scripts.add}
              </Button>
            }
          />
        </div>
      ) : (
        <div className="space-y-3">
          {scripts
            .slice()
            .sort((a, b) => a.order - b.order)
            .map((script) => (
              <ScriptItem
                key={script.id}
                script={script}
                services={services}
                onEdit={() => handleEdit(script)}
                onDelete={() => handleDelete(script)}
              />
            ))}
        </div>
      )}

      <ScriptForm
        open={formOpen}
        onOpenChange={setFormOpen}
        script={editingScript}
        services={services}
        projectPath={project.rootPath}
        onSubmit={handleSubmit}
      />
    </div>
  );
}

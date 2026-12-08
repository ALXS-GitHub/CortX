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
import { Badge } from '@/components/ui/badge';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { CircleDot, Pencil, Plus, Trash2 } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { useAppStore } from '@/stores/appStore';
import { toast } from 'sonner';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import type { StatusDefinition } from '@/types';

const STATUS_COLORS = [
  '#22c55e', '#eab308', '#f97316', '#6b7280',
  '#3b82f6', '#8b5cf6', '#ec4899', '#ef4444',
];

interface StatusDefinitionManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function StatusDefinitionManager({ open, onOpenChange }: StatusDefinitionManagerProps) {
  const { statusDefinitions, deleteStatusDefinition } = useAppStore();
  const t = useT();
  const st = t.settings.statuses;

  const [showForm, setShowForm] = useState(false);
  const [formStatus, setFormStatus] = useState<StatusDefinition | null>(null);
  const [deletingStatus, setDeletingStatus] = useState<StatusDefinition | null>(null);

  const handleClose = () => {
    setShowForm(false);
    setFormStatus(null);
    onOpenChange(false);
  };

  const handleDelete = async () => {
    if (!deletingStatus) return;
    try {
      await deleteStatusDefinition(deletingStatus.name);
      toast.success(st.deleted(deletingStatus.name));
    } catch (e) {
      toast.error(st.deleteFailed, { description: String(e) });
    }
    setDeletingStatus(null);
  };

  const sorted = [...statusDefinitions].sort(
    (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity)
  );

  return (
    <>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{st.title}</DialogTitle>
            <DialogDescription>{st.description}</DialogDescription>
          </DialogHeader>

          <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
            {sorted.length === 0 ? (
              <EmptyState
                compact
                icon={CircleDot}
                title={st.emptyTitle}
                description={st.emptyDescription}
              />
            ) : (
              <div className="space-y-1.5">
                {sorted.map((status) => (
                  <div
                    key={status.name}
                    className="group flex h-10 items-center justify-between gap-3 rounded-sm border border-border bg-card px-3"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <Chip color={status.color} neutral={!status.color}>
                        {status.name}
                      </Chip>
                      {status.order != null && (
                        <Badge variant="secondary" title={st.displayOrder}>#{status.order}</Badge>
                      )}
                    </div>
                    <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={st.edit(status.name)}
                        onClick={() => {
                          setFormStatus(status);
                          setShowForm(true);
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={st.delete(status.name)}
                        className="text-destructive hover:text-destructive"
                        onClick={() => setDeletingStatus(status)}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={handleClose}>
              {t.common.close}
            </Button>
            <Button
              onClick={() => {
                setFormStatus(null);
                setShowForm(true);
              }}
            >
              <Plus />
              {st.newStatus}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <StatusForm
        open={showForm}
        onOpenChange={(o) => {
          setShowForm(o);
          if (!o) setFormStatus(null);
        }}
        status={formStatus}
      />

      <AlertDialog open={!!deletingStatus} onOpenChange={(o) => !o && setDeletingStatus(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{st.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{st.deleteDescription(deletingStatus?.name ?? '')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDelete}>
              {t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

interface StatusFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status?: StatusDefinition | null;
}

function StatusForm({ open, onOpenChange, status }: StatusFormProps) {
  const { createStatusDefinition, updateStatusDefinition } = useAppStore();
  const t = useT();
  const st = t.settings.statuses;

  const [name, setName] = useState('');
  const [color, setColor] = useState(STATUS_COLORS[0]);
  const [orderStr, setOrderStr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = !!status;

  useEffect(() => {
    if (open) {
      setName(status?.name || '');
      setColor(status?.color || STATUS_COLORS[0]);
      setOrderStr(status?.order != null ? String(status.order) : '');
      setError(null);
    }
  }, [open, status]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();
    if (!trimmed) {
      setError(st.nameRequired);
      return;
    }

    const order = orderStr.trim() !== '' ? parseInt(orderStr, 10) : undefined;
    if (order !== undefined && isNaN(order)) {
      setError(st.orderNumber);
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEditing) {
        await updateStatusDefinition(status!.name, { name: trimmed, color, order });
        toast.success(st.updated);
      } else {
        await createStatusDefinition({ name: trimmed, color, order });
        toast.success(st.created);
      }
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={handleSubmit} className="contents">
          <DialogHeader>
            <DialogTitle>{isEditing ? st.editTitle : st.newStatus}</DialogTitle>
            <DialogDescription>{isEditing ? st.editDescription : st.newDescription}</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid gap-2">
              <Label htmlFor="status-name" className="text-xs font-medium text-muted-foreground">{st.name}</Label>
              <Input
                id="status-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={st.namePlaceholder}
                autoFocus
              />
            </div>

            <div className="grid gap-2">
              <Label className="text-xs font-medium text-muted-foreground">{st.color}</Label>
              <div className="flex flex-wrap items-center gap-2">
                {STATUS_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={c}
                    aria-pressed={color === c}
                    className={cn(
                      'size-6 rounded-full transition-transform hover:scale-110',
                      color === c && 'ring-2 ring-primary ring-offset-2 ring-offset-background'
                    )}
                    style={{ backgroundColor: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
                <Chip color={color} className="ml-auto">
                  {name.trim() || st.preview}
                </Chip>
              </div>
            </div>

            <div className="grid gap-2">
              <Label htmlFor="status-order" className="text-xs font-medium text-muted-foreground">{st.order}</Label>
              <Input
                id="status-order"
                type="number"
                min="0"
                value={orderStr}
                onChange={(e) => setOrderStr(e.target.value)}
                placeholder={st.orderPlaceholder}
                className="font-mono text-[12px]"
              />
              <p className="text-xs text-muted-foreground">{st.orderHint}</p>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? st.saving : isEditing ? t.common.save : t.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

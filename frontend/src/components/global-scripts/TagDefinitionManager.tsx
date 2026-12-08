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
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { Pencil, Trash2, Plus, Tag } from 'lucide-react';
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
import { cn } from '@/lib/utils';
import { useAppStore } from '@/stores/appStore';
import { toast } from 'sonner';
import type { TagDefinition } from '@/types';
import { useT } from '@/i18n';

const TAG_COLORS = [
  '#6b7280', '#3b82f6', '#22c55e', '#f97316',
  '#8b5cf6', '#ec4899', '#06b6d4', '#eab308',
];

interface TagDefinitionManagerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingTag?: TagDefinition | null;
}

export function TagDefinitionManager({ open, onOpenChange, editingTag }: TagDefinitionManagerProps) {
  const t = useT();
  const tt = t.main.tags;
  const { tagDefinitions, deleteTagDefinition } = useAppStore();

  const [showForm, setShowForm] = useState(false);
  const [formTag, setFormTag] = useState<TagDefinition | null>(null);
  const [deletingTag, setDeletingTag] = useState<TagDefinition | null>(null);

  // If editingTag is provided when opening, go straight to the form. Read
  // during the render, not from an effect: the effect painted the tag list for
  // one frame before replacing it with the form, and the correction was a
  // second render every time. `seen` is what makes it fire on the *change* of
  // the pair only — the form can still be closed on its own while the manager
  // stays open (`onOpenChange` below), and it must not spring back.
  const [seen, setSeen] = useState<{ open: boolean; tag: TagDefinition | null | undefined } | null>(null);
  if (!seen || seen.open !== open || seen.tag !== editingTag) {
    setSeen({ open, tag: editingTag });
    if (open && editingTag) {
      setFormTag(editingTag);
      setShowForm(true);
    }
  }

  const handleClose = () => {
    setShowForm(false);
    setFormTag(null);
    onOpenChange(false);
  };

  const handleDeleteTag = async () => {
    if (!deletingTag) return;
    try {
      await deleteTagDefinition(deletingTag.name);
      toast.success(tt.deleted(deletingTag.name));
    } catch (e) {
      toast.error(tt.deleteFailed, { description: String(e) });
    }
    setDeletingTag(null);
  };

  const sortedTags = [...tagDefinitions].sort(
    (a, b) => (a.order ?? Infinity) - (b.order ?? Infinity)
  );

  return (
    <>
      <Dialog open={open} onOpenChange={handleClose}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{tt.manage}</DialogTitle>
            <DialogDescription>
              {tt.manageDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="-mx-6 min-h-0 flex-1 overflow-y-auto px-6">
            {sortedTags.length === 0 ? (
              <div className="rounded-lg border border-dashed border-border-strong">
                <EmptyState compact icon={Tag} title={tt.empty.title} description={tt.empty.description} />
              </div>
            ) : (
              <div className="overflow-hidden rounded-lg border border-border bg-card/60">
                {sortedTags.map((tag) => (
                  <div
                    key={tag.name}
                    className="group flex h-10 items-center gap-2 border-b border-border px-3 transition-colors last:border-b-0 hover:bg-accent/50"
                  >
                    <Chip color={tag.color} neutral={!tag.color} dot={false}>{tag.name}</Chip>
                    {tag.order != null && (
                      <span className="font-mono text-[11px] text-faint">#{tag.order}</span>
                    )}
                    <span className="flex-1" />
                    <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={tt.editTag(tag.name)}
                        onClick={() => {
                          setFormTag(tag);
                          setShowForm(true);
                        }}
                      >
                        <Pencil className="size-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="text-destructive hover:text-destructive"
                        aria-label={tt.deleteTag(tag.name)}
                        onClick={() => setDeletingTag(tag)}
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
                setFormTag(null);
                setShowForm(true);
              }}
            >
              <Plus />
              {tt.newTag}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Tag Form Dialog */}
      <TagForm
        open={showForm}
        onOpenChange={(o) => {
          setShowForm(o);
          if (!o) setFormTag(null);
        }}
        tag={formTag}
      />

      {/* Delete Confirmation */}
      <AlertDialog open={!!deletingTag} onOpenChange={(o) => !o && setDeletingTag(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tt.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>
              {tt.deleteConfirm(deletingTag?.name ?? '')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={handleDeleteTag}>
              {t.common.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/* ---- Inner form for creating / editing a single tag definition ---- */

interface TagFormProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tag?: TagDefinition | null;
}

function TagForm({ open, onOpenChange, tag }: TagFormProps) {
  const t = useT();
  const tt = t.main.tags;
  const { createTagDefinition, updateTagDefinition } = useAppStore();

  const [name, setName] = useState('');
  const [color, setColor] = useState(TAG_COLORS[0]);
  const [orderStr, setOrderStr] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isEditing = !!tag;

  useEffect(() => {
    if (open) {
      setName(tag?.name || '');
      setColor(tag?.color || TAG_COLORS[0]);
      setOrderStr(tag?.order != null ? String(tag.order) : '');
      setError(null);
    }
  }, [open, tag]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim().toLowerCase();
    if (!trimmed) {
      setError(tt.nameRequired);
      return;
    }

    const order = orderStr.trim() !== '' ? parseInt(orderStr, 10) : undefined;
    if (order !== undefined && isNaN(order)) {
      setError(tt.orderNumber);
      return;
    }

    setIsSubmitting(true);
    try {
      if (isEditing) {
        await updateTagDefinition(tag!.name, { name: trimmed, color, order });
        toast.success(tt.updated);
      } else {
        await createTagDefinition({ name: trimmed, color, order });
        toast.success(tt.created);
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
        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col gap-5">
          <DialogHeader>
            <DialogTitle>{isEditing ? tt.editTitle : tt.newTag}</DialogTitle>
            <DialogDescription>
              {isEditing ? tt.editDescription : tt.newDescription}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="tag-name">{t.main.globalScripts.form.name}</Label>
              <Input
                id="tag-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={tt.namePlaceholder}
                autoFocus
              />
              <p className="text-xs text-muted-foreground">
                {tt.nameHint}
              </p>
            </div>

            <div className="space-y-2">
              <Label>{t.main.service.form.color}</Label>
              <div className="flex items-center gap-2">
                {TAG_COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    aria-label={t.main.scripts.form.useColor(c)}
                    aria-pressed={color === c}
                    className={cn(
                      'size-6 rounded-full transition-[box-shadow,transform] hover:scale-110',
                      color === c && 'ring-2 ring-ring ring-offset-2 ring-offset-background'
                    )}
                    style={{ backgroundColor: c }}
                    onClick={() => setColor(c)}
                  />
                ))}
                <span className="ml-auto">
                  <Chip color={color} dot={false}>{name.trim().toLowerCase() || tt.preview}</Chip>
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="tag-order">{tt.order}</Label>
              <Input
                id="tag-order"
                type="number"
                min="0"
                value={orderStr}
                onChange={(e) => setOrderStr(e.target.value)}
                placeholder={tt.orderPlaceholder}
              />
              <p className="text-xs text-muted-foreground">
                {tt.orderHint}
              </p>
            </div>

            {error && <p className="text-sm text-destructive">{error}</p>}
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={isSubmitting}>
              {t.common.cancel}
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? t.main.scripts.form.saving : isEditing ? t.common.save : t.common.create}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

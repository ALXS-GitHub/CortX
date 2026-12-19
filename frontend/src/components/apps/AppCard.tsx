import type { CSSProperties } from 'react';
import { Card } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Button } from '@/components/ui/button';
import { AppWindow, MoreVertical, Pencil, Trash2, FileText, Rocket } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TagBadge } from '@/components/ui/TagBadge';
import { StatusBadge } from '@/components/ui/StatusBadge';
import { FavoriteButton } from '@/components/ui/FavoriteButton';
import { useLaunchApp } from './useLaunchApp';
import { useT } from '@/i18n';
import { EntityIcon } from '@/components/ui/EntityIcon';
import type { App, TagDefinition } from '@/types';

interface AppCardProps {
  app: App;
  tagDefinitions?: TagDefinition[];
  onEdit: () => void;
  onDelete: () => void;
  onClick: () => void;
  onToggleFavorite: () => void;
}

/** Tinted tile with the app icon, coloured with the app's colour. Shared by the list shapes and the detail header. */
export function AppIcon({ color, icon, size = 'md', className }: { color?: string | null; icon?: string | null; size?: 'sm' | 'md' | 'lg'; className?: string }) {
  // The icon the user chose, at the tile's size, in its place.
  if (icon) return <EntityIcon icon={icon} size={size === 'sm' ? 24 : size === 'lg' ? 40 : 36} className={className} />;
  const c = color || 'var(--text-faint)';
  const box = size === 'sm' ? 'size-6 rounded-[var(--rad-xs)]' : size === 'lg' ? 'size-10 rounded-[var(--rad-sm)]' : 'size-9 rounded-[var(--rad-sm)]';
  const glyph = size === 'sm' ? 'size-3.5' : size === 'lg' ? 'size-5' : 'size-4';
  return (
    <span
      className={cn('grid shrink-0 place-items-center', box, className)}
      style={{ color: c, backgroundColor: `color-mix(in srgb, ${c} 14%, transparent)` } as CSSProperties}
      aria-hidden
    >
      <AppWindow className={glyph} />
    </span>
  );
}

/** The "…" menu shared by the three app list shapes. */
export function AppMenu({ onEdit, onDelete, className }: { onEdit: () => void; onDelete: () => void; className?: string }) {
  const t = useT();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild onClick={(e) => e.stopPropagation()}>
        <Button variant="ghost" size="icon-sm" className={className} aria-label={t.tools.apps.actions}>
          <MoreVertical className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={(e) => { e.stopPropagation(); onEdit(); }}>
          <Pencil />
          {t.tools.apps.edit}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={(e) => { e.stopPropagation(); onDelete(); }}>
          <Trash2 />
          {t.tools.apps.delete}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Hover-only control classes (stay visible while a menu is open). */
export const hoverMenuClass = 'opacity-0 transition-opacity group-hover:opacity-100 data-[state=open]:opacity-100';

/** List row (the "list" view mode). */
export function AppCard({ app, tagDefinitions, onEdit, onDelete, onClick, onToggleFavorite }: AppCardProps) {
  const t = useT();
  const launch = useLaunchApp(app);
  const configs = app.configPaths.length;

  return (
    <Card interactive size="sm" className="group py-3" onClick={onClick}>
      <div className="flex items-center gap-4 px-4">
        <AppIcon color={app.color} icon={app.icon} />

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="truncate font-display text-[15px] font-semibold tracking-tight">{app.name}</h3>
            <StatusBadge status={app.status} className="shrink-0" />
          </div>
          {app.description ? (
            <p className="line-clamp-1 text-xs text-muted-foreground">{app.description}</p>
          ) : app.executablePath ? (
            <p className="truncate font-mono text-[11px] text-faint" title={app.executablePath}>{app.executablePath}</p>
          ) : null}
          {app.tags.length > 0 && (
            <div className="mt-1 flex flex-wrap gap-1">
              {app.tags.map((tag) => (
                <TagBadge key={tag} tag={tag} tagDefinitions={tagDefinitions} />
              ))}
            </div>
          )}
        </div>

        {configs > 0 && (
          <Badge variant="secondary" className="hidden shrink-0 sm:inline-flex" title={t.tools.shared.configPaths}>
            <FileText />
            {t.tools.shared.configCount(configs)}
          </Badge>
        )}

        <div className="flex shrink-0 items-center gap-1.5">
          <FavoriteButton favorite={app.favorite} onToggle={onToggleFavorite} />
          <Button size="sm" variant="outline" onClick={launch} title={t.tools.apps.launch}>
            <Rocket className="size-3.5" />
            {t.tools.apps.launch}
          </Button>
          <AppMenu onEdit={onEdit} onDelete={onDelete} className={hoverMenuClass} />
        </div>
      </div>
    </Card>
  );
}

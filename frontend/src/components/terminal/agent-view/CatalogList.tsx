/**
 * The pieces of the agent view's list panels — skills, plugins, connectors,
 * sub-agents, hooks, permissions — drawn the way Claude Code's terminal
 * menus read: a search field first (typing goes there), filters by state
 * and scope, one compact line per item (its switch, its name, where it comes
 * from, its description cut to the line), its details a click away.
 */
import { useState, type ReactNode } from 'react';
import { SCOPE } from './catalogSearch';
import { ChevronRight, Lock, Search, X } from 'lucide-react';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

export function ScopeBadge({ scope, className }: { scope: string | null | undefined; className?: string }) {
  // Its hint is read in the current language.
  useT();
  if (!scope) return null;
  const s = SCOPE[scope] ?? { label: scope, hint: scope, tone: 'bg-muted text-muted-foreground' };
  return (
    <span className={cn('inline-flex h-4 shrink-0 items-center rounded-xs px-1.5 text-[10px] leading-none font-medium', s.tone, className)} title={s.hint}>
      {s.label}
    </span>
  );
}

/** A small switch: on, off; locked shows a padlock and does not move. */
export function Switch({
  on,
  onChange,
  disabled,
  locked,
  title,
}: {
  on: boolean;
  onChange?: (on: boolean) => void;
  disabled?: boolean;
  locked?: string | null;
  title?: string;
}) {
  const t = useT().agentPanels.catalog;
  if (locked) {
    return (
      <span className="grid size-6 shrink-0 place-items-center text-faint" title={locked}>
        <Lock className="size-3" />
      </span>
    );
  }
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={disabled || !onChange}
      onClick={(e) => {
        e.stopPropagation();
        onChange?.(!on);
      }}
      title={title ?? (on ? t.switchOn : t.switchOff)}
      className={cn(
        'relative inline-flex h-4 w-7 shrink-0 items-center rounded-full transition-colors disabled:opacity-50',
        on ? 'bg-primary' : 'bg-border-strong'
      )}
    >
      <span className={cn('inline-block size-3 rounded-full bg-white shadow-sm transition-transform', on ? 'translate-x-3.5' : 'translate-x-0.5')} />
    </button>
  );
}

export interface Filter {
  id: string;
  label: string;
  count?: number;
}

/** The search field and the filters, over the list. Typing goes to the field. */
export function SearchBar({
  query,
  onQuery,
  placeholder,
  filters,
  filter,
  onFilter,
  right,
}: {
  query: string;
  onQuery: (q: string) => void;
  placeholder: string;
  filters?: Filter[];
  filter?: string;
  onFilter?: (id: string) => void;
  right?: ReactNode;
}) {
  const t = useT().agentPanels.catalog;
  return (
    <div className="sticky -top-2 z-10 -mx-2 -mt-2 mb-1 space-y-1.5 border-b border-border/60 bg-card px-2 pt-2 pb-1.5">
      <div className="flex items-center gap-2">
        <label className="flex h-7 min-w-0 flex-1 items-center gap-2 rounded-md border border-border bg-background/60 px-2 focus-within:border-accent-text/50">
          <Search className="size-3.5 shrink-0 text-faint" />
          <input
            autoFocus
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                e.stopPropagation();
                onQuery('');
              }
            }}
            placeholder={placeholder}
            className="min-w-0 flex-1 bg-transparent text-xs text-foreground outline-none placeholder:text-faint"
          />
          {query && (
            <button type="button" onClick={() => onQuery('')} className="text-faint hover:text-foreground" aria-label={t.clearSearch}>
              <X className="size-3" />
            </button>
          )}
        </label>
        {right}
      </div>
      {filters && filters.length > 1 && (
        <div className="flex flex-wrap gap-1">
          {filters.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => onFilter?.(f.id)}
              className={cn(
                'inline-flex h-5 items-center gap-1 rounded-full border px-2 text-[11px] transition-colors',
                filter === f.id
                  ? 'border-accent-text/50 bg-accent-text/10 text-foreground'
                  : 'border-border text-muted-foreground hover:bg-accent hover:text-foreground'
              )}
            >
              {f.label}
              {f.count !== undefined && <span className="text-faint">{f.count}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function GroupHeading({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h4 className="flex items-center gap-1.5 px-2 pt-2.5 pb-0.5 text-[10.5px] font-medium tracking-wide text-faint uppercase">
      {children}
      {count !== undefined && <span className="font-normal normal-case">· {count}</span>}
    </h4>
  );
}

/**
 * One item on one line: what leads (a switch, a dot), its name, its badges,
 * its description cut to the line, what trails (counts, buttons). A click
 * opens its details under it.
 */
export function ItemRow({
  lead,
  name,
  mono = true,
  badges,
  description,
  trail,
  details,
  dim,
  onActivate,
}: {
  lead?: ReactNode;
  name: string;
  mono?: boolean;
  badges?: ReactNode;
  description?: string | null;
  trail?: ReactNode;
  details?: ReactNode;
  dim?: boolean;
  /** Double click / Enter: its main action (insert a skill…). */
  onActivate?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const expandable = !!details;
  return (
    <div className={cn('rounded-md', open && 'bg-accent/40')}>
      <div
        role={expandable ? 'button' : undefined}
        tabIndex={expandable || onActivate ? 0 : undefined}
        onClick={() => expandable && setOpen((o) => !o)}
        onDoubleClick={onActivate}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && onActivate) {
            e.preventDefault();
            onActivate();
          } else if (e.key === ' ' && expandable) {
            e.preventDefault();
            setOpen((o) => !o);
          }
        }}
        className={cn(
          'group/item flex h-8 min-w-0 items-center gap-2.5 rounded-md px-2 text-sm outline-none focus-visible:ring-1 focus-visible:ring-accent-text/50',
          (expandable || onActivate) && 'cursor-pointer hover:bg-accent/60'
        )}
      >
        {lead}
        <span className={cn('shrink-0 truncate text-foreground', mono && 'font-mono text-[12.5px]', dim && 'text-muted-foreground line-through decoration-border-strong')} title={name}>
          {name}
        </span>
        {badges}
        <span className={cn('min-w-0 flex-1 truncate text-xs text-muted-foreground', dim && 'opacity-70')} title={description ?? undefined}>
          {description}
        </span>
        {trail}
        {expandable && (
          <ChevronRight className={cn('size-3.5 shrink-0 text-faint opacity-0 transition-all group-hover/item:opacity-100', open && 'rotate-90 opacity-100')} />
        )}
      </div>
      {open && details && <div className="space-y-1.5 px-2 pt-0.5 pb-2 pl-11 text-xs text-muted-foreground">{details}</div>}
    </div>
  );
}

/** A line of details: a label, its value. */
export function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <p className="flex min-w-0 gap-2">
      <span className="w-20 shrink-0 text-faint">{label}</span>
      <span className="min-w-0 flex-1 break-words text-foreground/90">{children}</span>
    </p>
  );
}

export function SmallButton({ children, onClick, disabled, title, danger }: { children: ReactNode; onClick: () => void; disabled?: boolean; title?: string; danger?: boolean }) {
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        onClick();
      }}
      disabled={disabled}
      title={title}
      className={cn(
        'inline-flex h-6 shrink-0 items-center gap-1 rounded-sm border border-border px-2 text-[11px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50',
        danger && 'hover:border-destructive/50 hover:text-destructive'
      )}
    >
      {children}
    </button>
  );
}

export function NoMatch({ query }: { query: string }) {
  const t = useT();
  return <p className="px-3 py-4 text-center text-xs text-muted-foreground">{t.common.noMatch(query)}</p>;
}

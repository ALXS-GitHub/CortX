/**
 * The one visual system every settings surface is built from (ticket #64).
 *
 * There used to be four: `Section`/`Field` here, `SettingField`/`Group` in the
 * terminal controls, a local `Row` in the terminal appearance card, a
 * `BehaviourRow` in the shortcuts card — plus hand-written label + switch
 * pairs. Each drew its label, hint and control a little differently, which is
 * most of what read as "ugly". Now:
 *
 * - `Section` — a heading (title, one-line description, optional action on
 *   the right) above a card (`surface-subtle`, hairline border, no shadow).
 * - Inside the card, **rows separated by hairlines**: `SettingRow` puts the
 *   label and hint on the left and a short control on the right, or — `wide`
 *   — the control under the label at full width. `indent` marks a setting
 *   that depends on the one above it.
 * - `SectionBody` for free content inside a card (a preview, a list),
 *   `SectionNote` for a line of explanation, `SectionSubheading` to split a
 *   long card.
 *
 * The terminal wrappers in `components/terminal/settings/controls.tsx` add
 * the "changed" dot and the reset gesture on top of `SettingRow`.
 */
import { Fragment, useContext, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { SectionFilterContext, useSectionVisible } from './settingsNav';

/** Width of a short control in a row (select, text input, colour field). */
export const CONTROL_WIDTH = 'w-56';

/** One titled card. Skipped when a search filters it out (`id`). */
export function Section({
  id,
  title,
  description,
  action,
  children,
  className,
}: {
  /** The id the page definition lists it under, for the search. */
  id?: string;
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const visible = useSectionVisible(id);
  if (!visible) return null;
  return (
    <section className="space-y-2.5">
      <div className="flex min-h-7 items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
      </div>
      {children && (
        <div className={cn('divide-y divide-border rounded-md border border-border bg-surface-subtle', className)}>
          {children}
        </div>
      )}
    </section>
  );
}

/**
 * One setting: label and hint on the left, the control on the right — or,
 * `wide`, the control under them at full width (font field, text areas,
 * lists, colour rows).
 */
export function SettingRow({
  label,
  htmlFor,
  hint,
  reset,
  wide,
  indent,
  disabled,
  children,
}: {
  label: ReactNode;
  htmlFor?: string;
  hint?: ReactNode;
  /** The per-setting reset gesture, drawn beside the control (or the label, when wide). */
  reset?: ReactNode;
  wide?: boolean;
  /** A sub-setting of the row above it. */
  indent?: boolean;
  /** Greys the label; the control carries its own `disabled`. */
  disabled?: boolean;
  children: ReactNode;
}) {
  // Never narrower than this beside its control: a wide control (a choice of
  // looks and its buttons) goes under it instead of squeezing it to a word a line.
  const text = (
    <div className={cn('flex-1', wide ? 'min-w-0' : 'min-w-[min(100%,14rem)]')}>
      <Label htmlFor={htmlFor} className={cn('leading-5', disabled && 'text-muted-foreground')}>
        {label}
      </Label>
      {hint && <div className="mt-0.5 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
  return (
    <div className={cn('px-4 py-3', indent && 'pl-10')}>
      {wide ? (
        <>
          <div className="flex items-start justify-between gap-3">
            {text}
            {reset && <div className="flex shrink-0 items-center">{reset}</div>}
          </div>
          <div className="mt-2.5">{children}</div>
        </>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          {text}
          <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
            {reset}
            {children}
          </div>
        </div>
      )}
    </div>
  );
}

/** Free content inside a card, with the row padding. */
export function SectionBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('px-4 py-3', className)}>{children}</div>;
}

/** A line of explanation inside a card. */
export function SectionNote({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'warning' }) {
  return (
    <p className={cn('px-4 py-2.5 text-xs', tone === 'warning' ? 'text-st-progress' : 'text-muted-foreground')}>
      {children}
    </p>
  );
}

/** Splits a long card in two, with a small capitalised heading. */
export function SectionSubheading({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-9 items-center justify-between gap-3 px-4 pt-3 pb-1">
      <span className="eyebrow">{children}</span>
      {action}
    </div>
  );
}

/**
 * The settings of a card few people touch, folded at its end. Always open in
 * the results of a search: what was looked for must be in sight.
 */
export function MoreSettings({ label, children }: { label?: string; children: ReactNode }) {
  const t = useT().settings.more;
  const searching = useContext(SectionFilterContext) !== null;
  const [open, setOpen] = useState(false);
  if (searching) return <>{children}</>;
  return (
    <>
      {open && children}
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-xs text-muted-foreground hover:text-foreground"
      >
        {open ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
        {label ?? (open ? t.fewer : t.more)}
      </button>
    </>
  );
}

/** Title and one-line description of a settings page, with its action on the right. */
export function PageHeading({
  title,
  description,
  action,
}: {
  title: ReactNode;
  description?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="mb-6 flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h2 className="zn-section-title">{title}</h2>
        {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </div>
  );
}

/**
 * A translated sentence with elements in it (a `<Code>`, a key): the
 * message's pieces of text, with `nodes[i]` between `parts[i]` and
 * `parts[i + 1]`. The messages keep the pieces in an order both languages
 * can read naturally.
 */
export function Interleave({ parts, nodes }: { parts: readonly string[]; nodes: readonly ReactNode[] }) {
  return (
    <>
      {parts.map((part, i) => (
        <Fragment key={i}>
          {part}
          {i < nodes.length && nodes[i]}
        </Fragment>
      ))}
    </>
  );
}

/** Inline code snippet inside a hint. */
export function Code({ children }: { children: ReactNode }) {
  return <code className="rounded-xs bg-surface-muted px-1 py-px font-mono text-[11px] text-foreground">{children}</code>;
}

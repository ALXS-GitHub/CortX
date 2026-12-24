import { MousePointer2, Radio, Snowflake } from 'lucide-react';

import { useT } from '@/i18n';

/** Freeze the screen, or let it live again (F). Nothing where it cannot go live. */
export function FreezeButton({ live, canLive, onToggle, label = false }: { live: boolean; canLive: boolean; onToggle: () => void; label?: boolean }) {
  const t = useT().screen.live;
  if (!canLive) return null;
  const Icon = live ? Radio : Snowflake;
  const what = live ? t.freeze : t.thaw;
  return (
    <button
      type="button"
      className={label ? 'screen-btn pointer-events-auto !h-7 !w-auto gap-1.5 px-2 text-xs' : 'screen-btn'}
      style={label ? { display: 'flex' } : undefined}
      aria-pressed={!live}
      title={`${what} (F)`}
      aria-label={what}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onToggle}
    >
      <Icon size={label ? 14 : 17} />
      {label && (live ? t.live : t.frozen)}
    </button>
  );
}

/** The mouse mode (M): use the apps below while the tool stays. */
export function MouseButton({ mouse, onToggle }: { mouse: boolean; onToggle: () => void }) {
  const t = useT().screen.live;
  return (
    <button type="button" className="screen-btn" aria-pressed={mouse} title={`${t.mouse} (M)`} aria-label={t.mouse} onClick={onToggle}>
      <MousePointer2 size={16} />
    </button>
  );
}

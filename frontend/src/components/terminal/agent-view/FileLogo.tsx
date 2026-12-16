import { useMemo, type ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { fileIconFor } from './fileIcons';

/**
 * The logo of a file (Python, JSON…), as editors show them: the dark-theme
 * logo on dark themes, its light twin (when it has one) on light ones.
 * Nothing (or `fallback`) when the text names no file.
 *
 * In running text, a logo before a name that wraps would wrap apart from
 * it: there `className` places it out of the flow, in the padding its
 * (relative) parent keeps at the start of its first line.
 */
export function FileLogo({
  text,
  isPath = false,
  className,
  fallback = null,
}: {
  text: string;
  isPath?: boolean;
  className?: string;
  fallback?: ReactNode;
}) {
  const icon = useMemo(() => fileIconFor(text, isPath), [text, isPath]);
  if (!icon) return fallback;
  const cls = cn('av-file-icon pointer-events-none inline-block shrink-0 select-none', className ?? 'mr-[0.3em] size-[1.05em] align-[-0.17em]');
  if (!icon.light) return <img src={icon.dark} alt="" draggable={false} className={cls} />;
  return (
    <>
      <img src={icon.light} alt="" draggable={false} className={cn(cls, 'dark:hidden')} />
      <img src={icon.dark} alt="" draggable={false} className={cn(cls, 'hidden dark:inline-block')} />
    </>
  );
}

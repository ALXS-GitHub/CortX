/**
 * "Theme's suggestions" or "My settings" — for the window, the wallpaper and
 * the agent view, each on its own — and the moment it matters: switching.
 *
 * A switch that changes what you see asks first, in a dialog listing each
 * value that changes, from → to. Same for "Use the theme's values", which
 * writes the theme's values over yours. A switch that changes nothing goes
 * through at once.
 */
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/Segmented';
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
import { toast } from 'sonner';
import { cn } from '@/lib/utils';

import type { LookChange } from './lookChanges';

interface Pending {
  title: string;
  description: string;
  confirm: string;
  changes: LookChange[];
  run: () => void | Promise<void>;
}

export function LookChoice({
  follows,
  onFollow,
  switchChanges,
  adopt,
  suggestions,
  extra,
  disabled,
  what,
}: {
  follows: boolean;
  onFollow: (follows: boolean) => void;
  /** What switching to `toTheme` would change on screen. */
  switchChanges: (toTheme: boolean) => LookChange[];
  /** "Use the theme's values": what it writes over your settings, and doing it. Null: not offered. */
  adopt: { changes: () => LookChange[]; run: () => void } | null;
  /**
   * Editing the theme's suggestions — only from "Theme's suggestions", never
   * from your settings: a draft, then "Save to the theme" (confirmed, listing
   * what changes in the theme's file) or "Cancel". Null: not offered.
   */
  suggestions?: {
    theme: string;
    editing: boolean;
    start: () => void;
    cancel: () => void;
    changes: () => LookChange[];
    save: () => Promise<void>;
  } | null;
  extra?: ReactNode;
  disabled?: boolean;
  /** "the window", "the wallpaper", "the agent view". */
  what: string;
}) {
  const [pending, setPending] = useState<Pending | null>(null);

  const choose = (value: 'theme' | 'settings') => {
    const toTheme = value === 'theme';
    if (toTheme === follows) return;
    // Leaving the theme's suggestions drops a draft of them.
    if (!toTheme && suggestions?.editing) suggestions.cancel();
    const changes = switchChanges(toTheme);
    if (changes.length === 0) return onFollow(toTheme);
    setPending({
      title: toTheme ? "Use the theme's suggestions?" : 'Use your settings?',
      description: toTheme
        ? `The theme's suggestions for ${what} apply, and lock what they set. Your settings are kept, for when you come back.`
        : `Your own settings for ${what} apply. The theme's suggestions stay available.`,
      confirm: toTheme ? "Theme's suggestions" : 'My settings',
      changes,
      run: () => onFollow(toTheme),
    });
  };

  return (
    <>
      <div className={cn('flex flex-wrap items-center gap-2', disabled && 'pointer-events-none opacity-50')}>
        <Segmented<'theme' | 'settings'>
          size="sm"
          value={follows ? 'theme' : 'settings'}
          onChange={choose}
          options={[
            { value: 'theme', label: "Theme's suggestions" },
            { value: 'settings', label: 'My settings' },
          ]}
        />
        {adopt && (
          <Button
            variant="ghost"
            size="xs"
            title="Copy the theme's suggestions into your settings"
            onClick={() => {
              const changes = adopt.changes();
              if (changes.length === 0) return adopt.run();
              setPending({
                title: "Copy the theme's values into your settings?",
                description: `These settings of yours for ${what} take the theme's values. The toast that follows can undo it.`,
                confirm: 'Copy them',
                changes,
                run: adopt.run,
              });
            }}
          >
            Use the theme's values
          </Button>
        )}
        {suggestions && follows && !suggestions.editing && (
          <Button
            variant="ghost"
            size="xs"
            title={`Change what ${suggestions.theme} suggests for ${what}, in its file (your settings are not touched)`}
            onClick={suggestions.start}
          >
            Edit the suggestions
          </Button>
        )}
        {suggestions && follows && suggestions.editing && (
          <>
            <Button
              size="xs"
              onClick={() => {
                const changes = suggestions.changes();
                if (changes.length === 0) {
                  toast('Nothing changed');
                  suggestions.cancel();
                  return;
                }
                setPending({
                  title: `Save to ${suggestions.theme}?`,
                  description: `These suggestions for ${what} are written into the theme's file. Your own settings do not change.`,
                  confirm: 'Save to the theme',
                  changes,
                  run: suggestions.save,
                });
              }}
            >
              Save to the theme
            </Button>
            <Button variant="ghost" size="xs" onClick={suggestions.cancel}>
              Cancel
            </Button>
          </>
        )}
        {extra}
      </div>
      <AlertDialog open={pending !== null} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{pending?.title}</AlertDialogTitle>
            <AlertDialogDescription>{pending?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <ul className="max-h-72 space-y-1 overflow-y-auto text-sm">
            {pending?.changes.map((c) => (
              <li key={c.label} className="flex items-baseline justify-between gap-3 rounded-sm px-1 py-0.5 odd:bg-surface-muted">
                <span className="min-w-0 truncate">{c.label}</span>
                <span className="shrink-0 text-xs">
                  <span className="text-muted-foreground line-through">{c.from}</span>
                  <span className="text-faint"> {'→'} </span>
                  <span className="text-foreground">{c.to}</span>
                </span>
              </li>
            ))}
          </ul>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                void pending?.run();
                setPending(null);
              }}
            >
              {pending?.confirm}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

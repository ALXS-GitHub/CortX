import { useEffect, useState, type ReactNode } from 'react';
import { AlertCircle, CheckCircle2, Play } from 'lucide-react';
import { toast } from 'sonner';

import { HotkeyInput } from '@/components/settings/HotkeyInput';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useT } from '@/i18n';
import {
  DEFAULT_FROZEN,
  DEFAULT_SCREEN_HOTKEYS,
  openScreenTool,
  screenToolHotkeys,
  type HotkeyStatus,
  type ScreenToolId,
} from '@/lib/screenTools';
import { useAppStore } from '@/stores/appStore';
import { SelectField } from './fields';
import { SETTING, useScreenHotkey } from './screenHotkey';

const WINDOWS = /Win/.test(navigator.platform);
const LINUX = /Linux/.test(navigator.platform);
/** Live, they read the screen under them; X11 cannot leave them out of it. */
const READS_LIVE: ScreenToolId[] = ['picker', 'ruler', 'zoom'];

/**
 * The page of a screen tool in Utilities: open it now, its global shortcut
 * (registered at once, and whether another app holds it), the keys it
 * answers to, whether the screen freezes under it, then its own options.
 *
 * Part of the socle, not a module: it touches the app's settings, which a
 * module may not (`types.ts`).
 */
export function ScreenToolPanel({ tool, children }: { tool: ScreenToolId; children?: ReactNode }) {
  const t = useT().screen.panel;
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const combo = useScreenHotkey(tool);
  const [status, setStatus] = useState<HotkeyStatus | null>(null);

  useEffect(() => {
    let cancelled = false;
    screenToolHotkeys(false).then(
      (list) => {
        if (!cancelled) setStatus(list.find((s) => s.tool === tool) ?? null);
      },
      () => {},
    );
    return () => {
      cancelled = true;
    };
  }, [tool]);

  const changeHotkey = (next: string) => {
    if (!settings) return;
    const screenTools = { ...settings.screenTools, [SETTING[tool]]: next };
    updateSettings({ ...settings, screenTools })
      .then(() => screenToolHotkeys(true))
      .then((list) => setStatus(list.find((s) => s.tool === tool) ?? null))
      .catch((error: unknown) => toast.error(String(error)));
  };

  const frozen = settings?.screenTools?.frozen?.[tool] ?? DEFAULT_FROZEN[tool];
  const reads = READS_LIVE.includes(tool);
  const changeFrozen = (next: boolean) => {
    if (!settings) return;
    const screenTools = { ...settings.screenTools, frozen: { ...settings.screenTools?.frozen, [tool]: next } };
    updateSettings({ ...settings, screenTools }).catch((error: unknown) => toast.error(String(error)));
  };

  const open = () => {
    openScreenTool(tool).catch((error: unknown) => toast.error(t.openFailed(String(error))));
  };

  const rows = t.keyRows[tool];
  const taken = status && status.combo === combo && status.error;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="space-y-4">
        <Card size="sm">
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Button size="lg" className="w-full" onClick={open}>
                <Play />
                {t.open}
              </Button>
              <p className="text-center text-xs text-faint">{t.openHint}</p>
            </div>
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-muted-foreground">{t.shortcut}</p>
              <HotkeyInput value={combo} onChange={changeHotkey} defaultCombo={DEFAULT_SCREEN_HOTKEYS[tool]} />
              {!combo ? (
                <p className="text-xs text-faint">{t.shortcutOff}</p>
              ) : taken ? (
                <p className="flex items-start gap-1.5 text-xs text-warning">
                  <AlertCircle className="mt-px size-3.5 shrink-0" />
                  {t.shortcutTaken(status.error ?? '')}
                </p>
              ) : (
                <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <CheckCircle2 className="size-3.5 shrink-0 text-st-done" />
                  {t.shortcutActive}
                </p>
              )}
            </div>
            {LINUX && reads ? (
              <p className="text-xs text-faint">{t.screenLinux}</p>
            ) : (
              <div className="space-y-1.5">
                <SelectField
                  label={t.screen}
                  value={frozen ? 'frozen' : 'live'}
                  onChange={(v) => changeFrozen(v === 'frozen')}
                  options={[
                    { value: 'live', label: t.screenLive },
                    { value: 'frozen', label: t.screenFrozen },
                  ]}
                />
                <p className="text-xs text-faint">
                  {t.screenHint}
                  {WINDOWS && reads && !frozen && ` ${t.screenShare}`}
                </p>
              </div>
            )}
          </CardContent>
        </Card>
        <Card size="sm">
          <CardContent className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">{t.keys}</p>
            <dl className="grid grid-cols-[auto_1fr] items-baseline gap-x-3 gap-y-1.5 text-xs">
              {rows.map(([keys, what]) => (
                <div key={keys} className="contents">
                  <dt className="flex flex-wrap gap-1">
                    {keys.split(/\s{2,}/).map((k) => (
                      <kbd key={k} className="kbd whitespace-nowrap">
                        {k}
                      </kbd>
                    ))}
                  </dt>
                  <dd className="text-muted-foreground">{what}</dd>
                </div>
              ))}
            </dl>
          </CardContent>
        </Card>
      </div>
      {children && <div className="min-w-0 space-y-4">{children}</div>}
    </div>
  );
}

/** A titled block of options on a screen tool's page. */
export function ScreenOptions({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card size="sm">
      <CardContent className="space-y-4">
        <p className="text-sm font-medium">{title}</p>
        {children}
      </CardContent>
    </Card>
  );
}

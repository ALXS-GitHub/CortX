import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { COLOR_FORMATS, readScreenPrefs, writeScreenPrefs } from '@/lib/screenTools';

import { SelectField, Toggle } from '../../fields';
import { ScreenOptions, ScreenToolPanel } from '../../ScreenToolPanel';
import type { UtilityPanelProps } from '../../types';

export default function ColorPickerPanel({ ctx }: UtilityPanelProps) {
  const t = useT().screen.panel;
  const [prefs, setPrefs] = useState(() => readScreenPrefs('picker'));

  // A colour picked while this page is open shows at once.
  useEffect(() => {
    const unlisten = listen<{ kind: string }>('screen-tool-result', (e) => {
      if (e.payload.kind === 'color') setPrefs(readScreenPrefs('picker'));
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  return (
    <ScreenToolPanel tool="picker">
      <ScreenOptions title={t.options}>
        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t.picker.format}
            value={prefs.format}
            onChange={(format) => setPrefs(writeScreenPrefs('picker', { format }))}
            options={COLOR_FORMATS.map((f) => ({ value: f, label: t.picker.formats[f] }))}
          />
          <div className="flex items-end pb-2">
            <Toggle
              label={t.picker.uppercase}
              checked={prefs.uppercase}
              onChange={(uppercase) => setPrefs(writeScreenPrefs('picker', { uppercase }))}
            />
          </div>
        </div>
      </ScreenOptions>
      <ScreenOptions title={t.picker.history}>
        {prefs.history.length === 0 ? (
          <p className="text-sm text-faint">{t.picker.historyEmpty}</p>
        ) : (
          <>
            <div className="flex flex-wrap gap-2">
              {prefs.history.map((hex) => (
                <button
                  key={hex}
                  type="button"
                  onClick={() => void ctx.copy(hex)}
                  title={hex}
                  className="group flex flex-col items-center gap-1 rounded-md p-1 hover:bg-accent"
                >
                  <span className="size-10 rounded-md ring-1 ring-border" style={{ background: hex }} />
                  <span className="font-mono text-[10px] text-muted-foreground group-hover:text-foreground">{hex}</span>
                </button>
              ))}
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-faint">{t.picker.historyHint}</p>
              <Button variant="ghost" size="sm" onClick={() => setPrefs(writeScreenPrefs('picker', { history: [] }))}>
                <Trash2 />
                {t.picker.clearHistory}
              </Button>
            </div>
          </>
        )}
      </ScreenOptions>
    </ScreenToolPanel>
  );
}

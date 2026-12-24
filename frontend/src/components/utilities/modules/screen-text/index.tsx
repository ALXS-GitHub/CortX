import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { Trash2 } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { IS_MAC } from '@/lib/keybindings';
import { readScreenPrefs, writeScreenPrefs } from '@/lib/screenTools';

import { Row, SelectField } from '../../fields';
import { ScreenOptions, ScreenToolPanel } from '../../ScreenToolPanel';
import type { UtilityPanelProps } from '../../types';

const ENGINE: 'windows' | 'mac' | 'linux' = IS_MAC ? 'mac' : /Win/.test(navigator.platform) ? 'windows' : 'linux';

export default function ScreenTextPanel({ ctx }: UtilityPanelProps) {
  const t = useT().screen.panel;
  const [prefs, setPrefs] = useState(() => readScreenPrefs('text'));

  // A text read while this page is open shows at once.
  useEffect(() => {
    const unlisten = listen<{ kind: string }>('screen-tool-result', (e) => {
      if (e.payload.kind === 'text') setPrefs(readScreenPrefs('text'));
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  return (
    <ScreenToolPanel tool="text">
      <ScreenOptions title={t.options}>
        <div className="max-w-xs">
          <SelectField
            label={t.text.keepLines}
            value={prefs.keepLines ? 'keep' : 'join'}
            onChange={(v) => setPrefs(writeScreenPrefs('text', { keepLines: v === 'keep' }))}
            options={[
              { value: 'keep', label: t.text.keepLinesOn },
              { value: 'join', label: t.text.keepLinesOff },
            ]}
          />
        </div>
        <Row label={t.text.engine}>
          <p className="text-sm text-muted-foreground">{t.text.engines[ENGINE]}</p>
        </Row>
      </ScreenOptions>
      <ScreenOptions title={t.text.history}>
        {prefs.history.length === 0 ? (
          <p className="text-sm text-faint">{t.text.historyEmpty}</p>
        ) : (
          <>
            <ul className="flex flex-col gap-1.5">
              {prefs.history.map((text) => (
                <li key={text}>
                  <button
                    type="button"
                    onClick={() => void ctx.copy(text)}
                    title={text}
                    className="line-clamp-2 w-full rounded-md border border-border bg-muted/30 px-2.5 py-1.5 text-left text-xs whitespace-pre-line hover:bg-accent"
                  >
                    {text}
                  </button>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-faint">{t.text.historyHint}</p>
              <Button variant="ghost" size="sm" onClick={() => setPrefs(writeScreenPrefs('text', { history: [] }))}>
                <Trash2 />
                {t.text.clearHistory}
              </Button>
            </div>
          </>
        )}
      </ScreenOptions>
    </ScreenToolPanel>
  );
}

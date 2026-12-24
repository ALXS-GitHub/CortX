import { useEffect, useState } from 'react';
import { listen } from '@tauri-apps/api/event';
import { FolderOpen, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { defaultCaptureFolder, readScreenPrefs, writeScreenPrefs, type CapturePrefs } from '@/lib/screenTools';

import { Row, SelectField } from '../../fields';
import { ScreenOptions, ScreenToolPanel } from '../../ScreenToolPanel';
import type { UtilityPanelProps } from '../../types';

const ACTIONS: CapturePrefs['action'][] = ['copy', 'save', 'both'];

export default function ScreenCapturePanel({ ctx }: UtilityPanelProps) {
  const t = useT().screen.panel;
  const [prefs, setPrefs] = useState(() => readScreenPrefs('capture'));
  const [fallback, setFallback] = useState('');
  const [last, setLast] = useState<string | null>(null);

  useEffect(() => {
    defaultCaptureFolder().then(setFallback, () => {});
    const unlisten = listen<{ kind: string; value: string }>('screen-tool-result', (e) => {
      if (e.payload.kind === 'capture') setLast(e.payload.value);
    });
    return () => {
      void unlisten.then((off) => off());
    };
  }, []);

  const choose = async () => {
    const folder = await ctx.files.pickDirectory(t.capture.folder);
    if (folder) setPrefs(writeScreenPrefs('capture', { folder }));
  };

  return (
    <ScreenToolPanel tool="capture">
      <ScreenOptions title={t.options}>
        <div className="max-w-xs">
          <SelectField
            label={t.capture.action}
            value={prefs.action}
            onChange={(action) => setPrefs(writeScreenPrefs('capture', { action }))}
            options={ACTIONS.map((a) => ({ value: a, label: t.capture.actions[a] }))}
          />
        </div>
        <Row label={t.capture.folder} hint={prefs.folder ? t.capture.folderDefault(fallback) : undefined}>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded-sm border border-border bg-muted/40 px-2.5 py-1.5 font-mono text-xs" title={prefs.folder || fallback}>
              {prefs.folder || fallback}
            </code>
            <Button variant="outline" size="sm" onClick={() => void choose()}>
              <FolderOpen />
              {t.capture.choose}
            </Button>
            {prefs.folder && (
              <Button variant="ghost" size="sm" onClick={() => setPrefs(writeScreenPrefs('capture', { folder: '' }))}>
                <RotateCcw />
                {t.capture.reset}
              </Button>
            )}
          </div>
        </Row>
        {last && (
          <Row label={t.capture.lastSaved}>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate font-mono text-xs text-muted-foreground">{last}</code>
              <Button variant="outline" size="sm" onClick={() => void ctx.files.reveal(last)}>
                {t.capture.show}
              </Button>
            </div>
          </Row>
        )}
      </ScreenOptions>
    </ScreenToolPanel>
  );
}

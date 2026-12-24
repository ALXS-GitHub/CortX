import { useState } from 'react';

import { useT } from '@/i18n';
import { readScreenPrefs, writeScreenPrefs } from '@/lib/screenTools';

import { Row, SelectField } from '../../fields';
import { ScreenOptions, ScreenToolPanel } from '../../ScreenToolPanel';

const STARTS = ['1.5', '2', '3', '4'] as const;
const COLORS = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ffffff', '#18181b'];

export default function ScreenZoomPanel() {
  const t = useT().screen.panel;
  const [prefs, setPrefs] = useState(() => readScreenPrefs('zoom'));
  const start = STARTS.find((s) => Number(s) === prefs.start) ?? '2';

  return (
    <ScreenToolPanel tool="zoom">
      <ScreenOptions title={t.options}>
        <div className="max-w-xs">
          <SelectField
            label={t.zoom.start}
            value={start}
            onChange={(v) => setPrefs(writeScreenPrefs('zoom', { start: Number(v) }))}
            options={STARTS.map((s) => ({ value: s, label: `${Number(s).toLocaleString(document.documentElement.lang || undefined)}×` }))}
          />
        </div>
        <Row label={t.zoom.color}>
          <div className="flex gap-1.5">
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                aria-label={c}
                aria-pressed={c === prefs.color}
                onClick={() => setPrefs(writeScreenPrefs('zoom', { color: c }))}
                className="size-7 rounded-full ring-1 ring-border ring-offset-2 ring-offset-background aria-pressed:ring-2 aria-pressed:ring-primary"
                style={{ background: c }}
              />
            ))}
          </div>
        </Row>
        <p className="text-xs text-faint">{t.zoom.tips}</p>
      </ScreenOptions>
    </ScreenToolPanel>
  );
}

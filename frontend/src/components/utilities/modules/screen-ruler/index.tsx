import { useState } from 'react';

import { useT } from '@/i18n';
import { readScreenPrefs, writeScreenPrefs, type RulerPrefs } from '@/lib/screenTools';

import { Row, SelectField } from '../../fields';
import { ScreenOptions, ScreenToolPanel } from '../../ScreenToolPanel';

const MODES: RulerPrefs['mode'][] = ['spacing', 'horizontal', 'vertical', 'bounds'];

export default function ScreenRulerPanel() {
  const t = useT().screen;
  const [prefs, setPrefs] = useState(() => readScreenPrefs('ruler'));

  return (
    <ScreenToolPanel tool="ruler">
      <ScreenOptions title={t.panel.options}>
        <div className="max-w-xs">
          <SelectField
            label={t.panel.ruler.mode}
            value={prefs.mode}
            onChange={(mode) => setPrefs(writeScreenPrefs('ruler', { mode }))}
            options={MODES.map((m) => ({ value: m, label: t.ruler.modes[m] }))}
          />
        </div>
        <Row label={t.panel.ruler.tolerance} hint={t.panel.ruler.toleranceHint}>
          <div className="flex max-w-sm items-center gap-3">
            <input
              type="range"
              min={0}
              max={120}
              step={2}
              value={prefs.tolerance}
              onChange={(e) => setPrefs(writeScreenPrefs('ruler', { tolerance: Number(e.target.value) }))}
              className="flex-1 accent-primary"
              aria-label={t.panel.ruler.tolerance}
            />
            <span className="w-8 text-right font-mono text-xs tabular-nums text-muted-foreground">{prefs.tolerance}</span>
          </div>
        </Row>
      </ScreenOptions>
    </ScreenToolPanel>
  );
}

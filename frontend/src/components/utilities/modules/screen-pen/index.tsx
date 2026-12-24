import { useState } from 'react';
import { RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { readScreenPrefs, writeScreenPrefs } from '@/lib/screenTools';

import { SelectField } from '../../fields';
import { ScreenOptions, ScreenToolPanel } from '../../ScreenToolPanel';

const FADES = [800, 1400, 2500, 4000];

export default function ScreenPenPanel() {
  const t = useT().screen.panel;
  const [prefs, setPrefs] = useState(() => readScreenPrefs('draw'));

  return (
    <ScreenToolPanel tool="draw">
      <ScreenOptions title={t.options}>
        <p className="text-sm text-muted-foreground">{t.draw.tips}</p>
        <div className="max-w-xs">
          <SelectField
            label={t.draw.laserFade}
            value={String(prefs.laserFade)}
            onChange={(v) => setPrefs(writeScreenPrefs('draw', { laserFade: Number(v) }))}
            options={FADES.map((ms) => ({ value: String(ms), label: t.draw.seconds(ms / 1000) }))}
          />
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={!prefs.toolbar}
          onClick={() => setPrefs(writeScreenPrefs('draw', { toolbar: null }))}
        >
          <RotateCcw />
          {t.draw.resetToolbar}
        </Button>
      </ScreenOptions>
    </ScreenToolPanel>
  );
}

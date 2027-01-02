import { Square } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useT } from '@/i18n';
import { stopReading, useReadingAloud } from '@/lib/reading';

/** In the title bars, while an answer is read aloud: from any window, in this one or another. */
export function StopReadingButton() {
  const label = useT().orchestrator.bubble.stopReading;
  if (!useReadingAloud()) return null;
  return (
    <Button variant="outline" size="xs" onClick={() => void stopReading()} title={label} className="text-accent-text">
      <Square className="fill-current" />
      {label}
    </Button>
  );
}

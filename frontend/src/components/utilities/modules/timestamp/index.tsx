import { useId, useMemo, useState } from 'react';
import { AlertCircle, Clock, Copy, RotateCcw } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useLocale, useT } from '@/i18n';

import { Advanced, PanelLayout, Row, SelectField } from '../../fields';
import { formatRelative } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import {
  dayOfYear,
  datePartsIn,
  formatIsoWeek,
  isoWeek,
  isValidTimeZone,
  listTimeZones,
  parseInput,
  toIsoLocal,
  toRfc2822,
  UNIT_SETTINGS,
  type UnitSetting,
} from './parse';

interface TimestampOptions {
  unit: UnitSetting;
  zone: string;
}

const DEFAULT_OPTIONS: TimestampOptions = { unit: 'auto', zone: '' };

const LOCAL_ZONE = new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

export default function TimestampPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.timestamp;
  const locale = useLocale();
  const { options, update, reset } = usePanelOptions<TimestampOptions>(ctx, DEFAULT_OPTIONS);
  const [input, setInput] = useState('');
  const now = useNow(1000);
  const zoneListId = useId();
  const zones = useMemo(() => listTimeZones(), []);

  const parsed = useMemo(() => parseInput(input, options.unit), [input, options.unit]);
  const zone = options.zone.trim();
  const zoneValid = isValidTimeZone(zone);

  const rows = useMemo(() => {
    if (!parsed.ok) return [];
    const ms = parsed.ms;
    const long = (timeZone?: string) =>
      new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'long', timeZone }).format(ms);
    const local = datePartsIn(ms);
    const yearLength = dayOfYear(local.year, 12, 31);
    const list: { id: string; label: string; value: string }[] = [
      { id: 'local', label: m.rows.local(LOCAL_ZONE), value: long() },
      { id: 'utc', label: m.rows.utc, value: long('UTC') },
    ];
    if (zoneValid && zone !== 'UTC' && zone !== LOCAL_ZONE) list.push({ id: 'zone', label: zone, value: long(zone) });
    list.push(
      // Filled at render time: it moves every second, the rest only with the input.
      { id: 'relative', label: m.rows.relative, value: '' },
      { id: 'iso', label: m.rows.iso, value: new Date(ms).toISOString() },
      { id: 'isoLocal', label: m.rows.isoLocal, value: toIsoLocal(ms) },
      { id: 'rfc2822', label: m.rows.rfc2822, value: toRfc2822(ms) },
      { id: 'seconds', label: m.rows.seconds, value: String(Math.floor(ms / 1000)) },
      { id: 'milliseconds', label: m.rows.milliseconds, value: String(ms) },
      {
        id: 'dayOfYear',
        label: m.rows.dayOfYear,
        value: m.dayOfYear(dayOfYear(local.year, local.month, local.day), yearLength),
      },
      { id: 'isoWeek', label: m.rows.isoWeek, value: formatIsoWeek(isoWeek(local.year, local.month, local.day)) },
    );
    return list;
  }, [parsed, locale, m, zone, zoneValid]);

  const relative = parsed.ok ? formatRelative(parsed.ms, now, locale) : '';
  const nowSeconds = Math.floor(now / 1000);

  const unitOptions = UNIT_SETTINGS.map((value) => ({ value, label: m.units[value] }));

  return (
    <PanelLayout
      options={
        <>
          <Row label={m.otherZone} hint={zone && !zoneValid ? m.unknownZone : m.otherZoneHint}>
            <Input
              value={options.zone}
              onChange={(e) => update({ zone: e.target.value })}
              list={zoneListId}
              className="font-mono text-xs"
              spellCheck={false}
              aria-invalid={zone !== '' && !zoneValid}
            />
            <datalist id={zoneListId}>
              {zones.map((z) => (
                <option key={z} value={z} />
              ))}
            </datalist>
          </Row>

          <Advanced active={options.unit !== 'auto'}>
            <SelectField label={m.readAs} value={options.unit} onChange={(unit) => update({ unit })} options={unitOptions} />
          </Advanced>

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-card px-4 py-3">
            <Clock className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <div className="text-xs text-muted-foreground">{m.now}</div>
              <div className="font-mono text-xl tabular-nums">{nowSeconds}</div>
            </div>
            <div className="ml-auto flex gap-2">
              <Button size="icon-sm" variant="ghost" title={t.common.copy} onClick={() => ctx.copy(String(nowSeconds))}>
                <Copy />
              </Button>
              <Button size="sm" variant="outline" onClick={() => setInput(String(Math.floor(Date.now() / 1000)))}>
                {m.useNow}
              </Button>
            </div>
          </div>

          <Row label={m.input} hint={m.inputHint}>
            <Input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="font-mono"
              spellCheck={false}
              aria-invalid={!parsed.ok && parsed.error !== 'empty'}
            />
          </Row>

          {!parsed.ok && parsed.error === 'empty' && <p className="text-sm text-muted-foreground">{m.emptyHint}</p>}

          {!parsed.ok && parsed.error !== 'empty' && (
            <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              {m.errors[parsed.error]}
            </div>
          )}

          {parsed.ok && (
            <>
              <Badge variant="outline">{m.kinds[parsed.kind]}</Badge>
              <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card">
                {rows.map((row) => ({ ...row, value: row.id === 'relative' ? relative : row.value })).map(
                  (row) => (
                    <div key={row.id} className="group flex items-start gap-3 px-3 py-2">
                      <span className="w-40 shrink-0 pt-0.5 text-xs text-muted-foreground">{row.label}</span>
                      <code className="min-w-0 flex-1 break-words font-mono text-[13px]">{row.value}</code>
                      <Button size="icon-xs" variant="ghost" title={t.common.copy} onClick={() => ctx.copy(row.value)}>
                        <Copy />
                      </Button>
                    </div>
                  ),
                )}
              </div>
            </>
          )}
        </>
      }
    />
  );
}

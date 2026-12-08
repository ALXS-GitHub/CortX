import { useMemo, useState } from 'react';
import { Copy, RotateCcw } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useT } from '@/i18n';

import { NumberField, PanelLayout, Row, TextField, Toggle } from '../../fields';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import { DEFAULT_CASE_OPTIONS, convert, type CaseOptions } from './convert';

export default function CaseConverterPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.caseConverter;
  const sample = m.sample;
  const { options, update, reset } = usePanelOptions<CaseOptions>(ctx, DEFAULT_CASE_OPTIONS);
  const [input, setInput] = useState('');

  const results = useMemo(() => convert(input || sample, options), [input, sample, options]);
  const isSample = input.trim().length === 0;

  return (
    <PanelLayout
      options={
        <>
          <Row label={m.input}>
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={sample}
              className="min-h-32 font-mono text-sm"
            />
          </Row>

          <Toggle
            label={m.perLine}
            checked={options.perLine}
            onChange={(perLine) => update({ perLine })}
          />
          <Toggle
            label={m.stripAccents}
            checked={options.stripAccents}
            onChange={(stripAccents) => update({ stripAccents })}
          />
          <Toggle
            label={m.splitAcronyms}
            checked={options.splitAcronyms}
            onChange={(splitAcronyms) => update({ splitAcronyms })}
          />
          <Toggle
            label={m.splitDigits}
            checked={options.splitDigits}
            onChange={(splitDigits) => update({ splitDigits })}
          />

          <div className="grid grid-cols-2 gap-3">
            <TextField
              label={m.slugSeparator}
              maxLength={3}
              value={options.slugSeparator}
              onChange={(slugSeparator) => update({ slugSeparator })}
            />
            <NumberField
              label={m.slugMaxLength}
              hint={m.noLimit}
              min={0}
              max={200}
              value={options.slugMaxLength}
              onChange={(slugMaxLength) => update({ slugMaxLength })}
            />
          </div>

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          {isSample && (
            <p className="text-xs text-muted-foreground">
              {m.sampleNotice}
            </p>
          )}
          <div className="divide-y rounded-md border">
            {results.map((result) => (
              <button
                key={result.id}
                type="button"
                onClick={() => ctx.copy(result.value)}
                title={t.tools.utilities.clickToCopy}
                className="group flex w-full items-start gap-3 px-3 py-2 text-left hover:bg-accent/50"
              >
                <span className="w-32 shrink-0 pt-0.5 text-xs text-muted-foreground">
                  {m.labels[result.id] ?? result.label}
                </span>
                <code className="min-w-0 flex-1 whitespace-pre-wrap break-all font-mono text-sm">
                  {result.value || '—'}
                </code>
                <Copy className="mt-0.5 size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ))}
          </div>
        </>
      }
    />
  );
}

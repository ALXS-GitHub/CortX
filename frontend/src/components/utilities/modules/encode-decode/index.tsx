import { useMemo, useState, type ReactNode } from 'react';
import { AlertCircle, ArrowUpDown, Copy, RotateCcw, ShieldAlert, TriangleAlert } from 'lucide-react';

import { Badge } from '@/components/ui/badge';
import { Segmented } from '@/components/ui/Segmented';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useLocale, useT } from '@/i18n';

import { Advanced, PanelLayout, Row, SelectField, Toggle } from '../../fields';
import { formatRelative } from '../../lib/time';
import { useNow } from '../../lib/useNow';
import { usePanelOptions } from '../../options';
import type { UtilityPanelProps } from '../../types';
import { DEFAULT_CODEC_OPTIONS, MODES, transform, type CodecOptions, type Direction, type Mode } from './codecs';
import { decodeJwt, jwtStatus, TIME_CLAIMS, type DecodedJwt } from './jwt';

type PanelMode = Mode | 'jwt';

interface EncodeOptions extends CodecOptions {
  mode: PanelMode;
  direction: Direction;
}

const DEFAULT_OPTIONS: EncodeOptions = {
  ...DEFAULT_CODEC_OPTIONS,
  mode: 'base64',
  direction: 'encode',
};

const PANEL_MODES: PanelMode[] = [...MODES, 'jwt'];

function ErrorBox({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
      <AlertCircle className="mt-0.5 size-4 shrink-0" />
      <span>{children}</span>
    </div>
  );
}

function CopyBlock({ label, value, onCopy, copyTitle }: { label: string; value: string; onCopy: () => void; copyTitle: string }) {
  return (
    <Row label={label}>
      <div className="relative">
        <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all rounded-md border bg-card p-3 pr-10 font-mono text-[13px]">
          {value}
        </pre>
        <Button size="icon-xs" variant="ghost" className="absolute right-1.5 top-1.5" title={copyTitle} onClick={onCopy}>
          <Copy />
        </Button>
      </div>
    </Row>
  );
}

function JwtView({ jwt, ctx }: { jwt: DecodedJwt; ctx: UtilityPanelProps['ctx'] }) {
  const t = useT();
  const m = t.tools.utilities.encodeDecode.jwt;
  const locale = useLocale();
  const now = useNow(15_000);
  const status = jwtStatus(jwt.times, now);
  const dateFormat = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'medium' });
  const relative = (ms: number) => formatRelative(ms, now, locale);
  const alg = typeof jwt.header.alg === 'string' ? jwt.header.alg : null;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {status.state === 'expired' && <Badge variant="destructive">{m.status.expired(relative(status.at))}</Badge>}
        {status.state === 'notYetValid' && <Badge variant="warning">{m.status.notYetValid(relative(status.at))}</Badge>}
        {status.state === 'valid' && <Badge variant="success">{m.status.valid(relative(status.at))}</Badge>}
        {status.state === 'noExpiry' && <Badge variant="outline">{m.status.noExpiry}</Badge>}
        {alg && <Badge variant="outline">alg: {alg}</Badge>}
      </div>

      <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/14 px-3 py-2 text-sm">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-warning" />
        <span>{jwt.signature ? m.notVerified : m.unsigned}</span>
      </div>

      {TIME_CLAIMS.some((claim) => jwt.times[claim] !== undefined) && (
        <div className="divide-y divide-border overflow-hidden rounded-lg border border-border bg-card text-sm">
          {TIME_CLAIMS.map((claim) => {
            const at = jwt.times[claim];
            if (at === undefined) return null;
            return (
              <div key={claim} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 px-3 py-2">
                <span className="w-36 shrink-0 text-xs text-muted-foreground">{m.claims[claim]}</span>
                <span className="tabular-nums">{dateFormat.format(at)}</span>
                <span className="text-xs text-muted-foreground">{relative(at)}</span>
              </div>
            );
          })}
        </div>
      )}

      <CopyBlock label={m.header} value={jwt.headerJson} onCopy={() => ctx.copy(jwt.headerJson)} copyTitle={t.common.copy} />
      <CopyBlock label={m.payload} value={jwt.payloadJson} onCopy={() => ctx.copy(jwt.payloadJson)} copyTitle={t.common.copy} />
      {jwt.signature && (
        <CopyBlock label={m.signature} value={jwt.signature} onCopy={() => ctx.copy(jwt.signature)} copyTitle={t.common.copy} />
      )}
    </>
  );
}

export default function EncodeDecodePanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const m = t.tools.utilities.encodeDecode;
  const { options, update, reset } = usePanelOptions<EncodeOptions>(ctx, DEFAULT_OPTIONS);
  const [input, setInput] = useState('');

  const isJwt = options.mode === 'jwt';
  const encoding = options.direction === 'encode';

  const result = useMemo(
    () => (options.mode === 'jwt' || !input ? null : transform(options.mode, options.direction, input, options)),
    [input, options],
  );
  const jwt = useMemo(() => (isJwt && input.trim() ? decodeJwt(input) : null), [isJwt, input]);

  const swap = () => {
    if (result?.ok && !result.binary) setInput(result.value);
    update({ direction: encoding ? 'decode' : 'encode' });
  };

  const modeOptions = PANEL_MODES.map((value) => ({ value, label: m.modes[value] }));

  return (
    <PanelLayout
      options={
        <>
          <SelectField label={m.mode} value={options.mode} onChange={(mode) => update({ mode })} options={modeOptions} />

          {!isJwt && (
            <Row label={m.direction}>
              <Segmented
                value={options.direction}
                onChange={(direction) => update({ direction })}
                options={[
                  { value: 'encode', label: m.encode },
                  { value: 'decode', label: m.decode },
                ]}
                className="flex w-full *:flex-1"
              />
            </Row>
          )}

          {options.mode === 'base64' && encoding && (
            <>
              <Toggle label={m.urlSafe} checked={options.urlSafe} onChange={(urlSafe) => update({ urlSafe })} />
              <Advanced active={!options.padding}>
                <Toggle label={m.padding} checked={options.padding} onChange={(padding) => update({ padding })} />
              </Advanced>
            </>
          )}

          {options.mode === 'url' && (
            <>
              <Row label={m.urlScope} hint={m.urlScopeHints[options.urlScope]}>
                <Segmented
                  value={options.urlScope}
                  onChange={(urlScope) => update({ urlScope })}
                  options={[
                    { value: 'component', label: m.urlScopes.component },
                    { value: 'full', label: m.urlScopes.full },
                  ]}
                  className="flex w-full *:flex-1"
                />
              </Row>
              {!encoding && (
                <Advanced active={options.plusAsSpace}>
                  <Toggle
                    label={m.plusAsSpace}
                    checked={options.plusAsSpace}
                    onChange={(plusAsSpace) => update({ plusAsSpace })}
                  />
                </Advanced>
              )}
            </>
          )}

          {options.mode === 'html' && encoding && (
            <Advanced active={options.htmlAllNonAscii}>
              <Toggle
                label={m.htmlAllNonAscii}
                checked={options.htmlAllNonAscii}
                onChange={(htmlAllNonAscii) => update({ htmlAllNonAscii })}
              />
            </Advanced>
          )}

          {options.mode === 'hex' && encoding && (
            <>
              <Toggle
                label={m.hexSpaced}
                checked={options.hexSeparator === 'space'}
                onChange={(on) => update({ hexSeparator: on ? 'space' : 'none' })}
              />
              <Toggle label={m.hexUpper} checked={options.hexUpper} onChange={(hexUpper) => update({ hexUpper })} />
            </>
          )}

          {options.mode === 'unicode' && encoding && (
            <Advanced active={options.unicodeAll}>
              <Toggle label={m.unicodeAll} checked={options.unicodeAll} onChange={(unicodeAll) => update({ unicodeAll })} />
            </Advanced>
          )}

          <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={reset}>
            <RotateCcw className="size-3.5" />
            {t.tools.utilities.resetDefaults}
          </Button>
        </>
      }
      output={
        <>
          <Row label={isJwt ? m.input.jwt : m.input[options.direction]}>
            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="min-h-32 font-mono text-sm"
              spellCheck={false}
            />
          </Row>

          {!isJwt && (
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="outline" size="sm" onClick={swap} title={m.swapTitle}>
                <ArrowUpDown />
                {m.swap}
              </Button>
              {input && (
                <Button variant="ghost" size="sm" onClick={() => setInput('')}>
                  {m.clear}
                </Button>
              )}
            </div>
          )}

          {!input.trim() && <p className="text-sm text-muted-foreground">{isJwt ? m.jwt.emptyHint : m.emptyHint}</p>}

          {result &&
            (result.ok ? (
              <>
                {result.binary && (
                  <div className="flex items-start gap-2 rounded-md border border-warning/40 bg-warning/14 px-3 py-2 text-sm">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                    {m.binary}
                  </div>
                )}
                <CopyBlock
                  label={m.output[options.direction]}
                  value={result.value}
                  onCopy={() => ctx.copy(result.value)}
                  copyTitle={t.common.copy}
                />
              </>
            ) : (
              <ErrorBox>{m.errors[result.error]}</ErrorBox>
            ))}

          {jwt && (jwt.ok ? <JwtView jwt={jwt.jwt} ctx={ctx} /> : <ErrorBox>{m.jwt.errors[jwt.error]}</ErrorBox>)}
        </>
      }
    />
  );
}

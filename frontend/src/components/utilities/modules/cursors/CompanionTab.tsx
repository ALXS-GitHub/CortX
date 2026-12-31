import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { useT } from '@/i18n';
import { cn } from '@/lib/utils';

import type { UtilityContext } from '../../types';
import { animate } from './lib/loop';
import { COATS, createRabbit } from './lib/rabbit';

/** The companion's settings file (`crates/cortx-cursor/src/config.rs`). */
export interface Companion {
  enabled: boolean;
  bunny: boolean;
  coat: number;
  bunnySize: number;
  ribbon: boolean;
  sparks: boolean;
  waves: boolean;
  elastic: boolean;
  pauseFullscreen: boolean;
}

const DEFAULTS: Companion = {
  enabled: false,
  bunny: true,
  coat: 0,
  bunnySize: 1,
  ribbon: false,
  sparks: false,
  waves: true,
  elastic: false,
  pauseFullscreen: true,
};
const EFFECTS = ['ribbon', 'sparks', 'waves', 'elastic'] as const;

interface Usage {
  running: boolean;
  cpu: number;
  memoryMb: number;
}

const errorText = (e: unknown) => (e instanceof Error ? e.message : String(e));

export function CompanionTab({ ctx, saved }: { ctx: UtilityContext; saved: Partial<Companion> | null }) {
  const t = useT().cursors.companion;
  const [config, setConfig] = useState<Companion>(() => ({ ...DEFAULTS, ...saved }));
  const [usage, setUsage] = useState<Usage | null>(null);
  const [busy, setBusy] = useState(false);
  const later = useRef<ReturnType<typeof setTimeout> | null>(null);

  const send = async (next: Companion, before: Companion) => {
    setBusy(true);
    try {
      await ctx.invoke('cursor_companion_configure', { config: { ...next, menu: t.menu } });
    } catch (e) {
      toast.error(t.failed(errorText(e)));
      if (next.enabled !== before.enabled) setConfig(before);
    }
    setBusy(false);
  };
  const change = (patch: Partial<Companion>) => {
    const next = { ...config, ...patch };
    setConfig(next);
    if (later.current) clearTimeout(later.current);
    // A slider being dragged is one change, the switch is at once.
    if ('enabled' in patch) void send(next, config);
    else later.current = setTimeout(() => void send(next, config), 200);
  };

  useEffect(() => {
    if (!config.enabled || busy) return;
    let gone = false;
    const look = () =>
      ctx
        .invoke<Usage>('cursor_companion_usage')
        .then((u) => !gone && setUsage(u))
        .catch(() => {});
    void look();
    const timer = setInterval(() => void look(), 2000);
    return () => {
      gone = true;
      clearInterval(timer);
    };
  }, [ctx, config.enabled, busy]);

  const number = (n: number) => n.toLocaleString(undefined, { maximumFractionDigits: 1 });

  return (
    <div className="max-w-4xl space-y-5">
      <Card size="sm">
        <CardContent className="space-y-3">
          <Row label={t.enable} hint={t.enableHint} checked={config.enabled} disabled={busy} onChange={(enabled) => change({ enabled })} />
          {config.enabled && usage && !busy && (
            <p className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
              {usage.running ? t.usage(number(usage.cpu), number(usage.memoryMb)) : t.stopped}
              {!usage.running && (
                <Button variant="outline" size="sm" onClick={() => void send(config, config)}>
                  {t.startAgain}
                </Button>
              )}
            </p>
          )}
        </CardContent>
      </Card>

      <div className={cn('grid gap-5 md:grid-cols-2', !config.enabled && 'opacity-60')}>
        <Card size="sm">
          <CardContent className="space-y-4">
            <Row label={t.rabbit} hint={t.rabbitHint} checked={config.bunny} onChange={(bunny) => change({ bunny })} />
            <RabbitPreview coat={Math.min(config.coat, COATS.length - 1)} />
            <div className="flex flex-wrap gap-2" role="group" aria-label={t.coat}>
              {COATS.map(({ id, colors }, i) => (
                <button
                  key={id}
                  type="button"
                  title={t.coats[id]}
                  aria-label={t.coats[id]}
                  aria-pressed={config.coat === i}
                  onClick={() => change({ coat: i })}
                  className={cn(
                    'size-8 rounded-full border border-border-strong outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    config.coat === i && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
                  )}
                  style={{ background: `linear-gradient(135deg, ${colors[0]} 50%, ${colors[1]} 50%)` }}
                />
              ))}
            </div>
            <label className="flex items-center gap-3 text-sm">
              <span className="font-medium">{t.size}</span>
              <input
                type="range"
                min={0.6}
                max={2}
                step={0.1}
                value={config.bunnySize}
                onChange={(e) => change({ bunnySize: Number(e.target.value) })}
                className="flex-1 accent-primary"
              />
              <span className="w-12 text-right font-mono text-xs tabular-nums text-muted-foreground">
                {Math.round(config.bunnySize * 100)} %
              </span>
            </label>
          </CardContent>
        </Card>

        <Card size="sm">
          <CardContent className="space-y-4">
            <div>
              <h2 className="text-sm font-semibold">{t.effects}</h2>
              <p className="text-xs text-faint">{t.effectsHint}</p>
            </div>
            {EFFECTS.map((id) => (
              <Row key={id} label={t[id]} hint={t[`${id}Hint`]} checked={config[id]} onChange={(on) => change({ [id]: on })} />
            ))}
            <div className="border-t border-border pt-4">
              <Row
                label={t.pause}
                hint={t.pauseHint}
                checked={config.pauseFullscreen}
                onChange={(pauseFullscreen) => change({ pauseFullscreen })}
              />
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function Row({
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  hint: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4">
      <span className="space-y-0.5">
        <span className="block text-sm font-medium">{label}</span>
        <span className="block text-xs text-muted-foreground">{hint}</span>
      </span>
      <Switch checked={checked} disabled={disabled} onCheckedChange={onChange} aria-label={label} className="mt-0.5" />
    </label>
  );
}

/** The rabbit in the coat chosen, looking at the pointer. */
function RabbitPreview({ coat }: { coat: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const wanted = useRef(coat);
  useEffect(() => {
    wanted.current = coat;
  }, [coat]);
  useEffect(() => {
    const canvas = ref.current;
    const draw = canvas && createRabbit(canvas);
    if (!canvas || !draw) return;
    let look = [0, 0];
    const follow = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      const near = (d: number, reach: number) => Math.max(-1, Math.min(1, d / reach));
      look = [near(e.clientX - r.left - r.width / 2, 300), near(e.clientY - r.top - r.height / 2, 300)];
    };
    window.addEventListener('pointermove', follow);
    const head = [0, 0];
    const stop = animate(canvas, (now) => {
      head[0] += (look[0] - head[0]) * 0.08;
      head[1] += (look[1] - head[1]) * 0.08;
      const breath = Math.sin(now / 450);
      draw({
        coat: wanted.current,
        yaw: head[0] * 0.6,
        headYaw: head[0] * 0.4,
        headPitch: head[1] * 0.25,
        squash: 1 + breath * 0.012,
        ear: breath * 0.03,
        blink: now % 3400 < 130 ? 1 : 0,
      });
    });
    return () => {
      stop();
      window.removeEventListener('pointermove', follow);
    };
  }, []);
  return <canvas ref={ref} width={360} height={360} aria-hidden className="mx-auto block size-45" />;
}

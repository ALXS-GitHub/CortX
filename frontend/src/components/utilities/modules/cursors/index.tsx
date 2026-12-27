import { useCallback, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

import { Segmented } from '@/components/ui/Segmented';
import { useT } from '@/i18n';

import type { UtilityPanelProps } from '../../types';
import { CompanionTab, type Companion } from './CompanionTab';
import { PointersTab, type CursorStatus } from './PointersTab';
import colorRabbit from './assets/rabbit-color.webp';
import darkRabbit from './assets/rabbit-dark.webp';
import lightRabbit from './assets/rabbit-light.webp';
import { listImports, type Import } from './lib/choice';
import { setRabbit, type Variant } from './lib/sets';

/** The rabbit set is the only one with pictures (its model is in 3D). */
let rabbit: Promise<void> | null = null;
function loadRabbit(): Promise<void> {
  const files: [Variant, string][] = [
    ['color', colorRabbit],
    ['light', lightRabbit],
    ['dark', darkRabbit],
  ];
  rabbit ??= Promise.all(
    files.map(async ([variant, url]) => {
      const picture = new Image();
      picture.src = url;
      await picture.decode();
      setRabbit(variant, picture);
    }),
  ).then(() => {});
  return rabbit;
}

interface Loaded {
  status: CursorStatus;
  imports: Import[];
  companion: Partial<Companion> | null;
}

export default function CursorsPanel({ ctx }: UtilityPanelProps) {
  const t = useT();
  const [tab, setTab] = useState<'pointers' | 'companion'>('pointers');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let gone = false;
    const load = async () => {
      const [status, companion] = await Promise.all([
        ctx.invoke<CursorStatus>('cursor_status'),
        ctx.invoke<Partial<Companion> | null>('cursor_companion_config'),
        loadRabbit(),
      ]);
      const imports = await listImports(ctx, status.folder);
      if (!gone) setLoaded({ status, companion, imports });
    };
    load().catch((e: unknown) => !gone && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      gone = true;
    };
  }, [ctx]);

  const refreshStatus = useCallback(async () => {
    const status = await ctx.invoke<CursorStatus>('cursor_status');
    setLoaded((l) => l && { ...l, status });
  }, [ctx]);
  const folder = loaded?.status.folder ?? '';
  const refreshImports = useCallback(async () => {
    const imports = await listImports(ctx, folder);
    setLoaded((l) => l && { ...l, imports });
    return imports;
  }, [ctx, folder]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (!loaded) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" />
        {t.common.loading}
      </div>
    );
  }
  return (
    <div className="space-y-4">
      <Segmented
        value={tab}
        onChange={setTab}
        options={[
          { value: 'pointers', label: t.cursors.tabs.pointers },
          { value: 'companion', label: t.cursors.tabs.companion },
        ]}
      />
      {/* Both stay: a change on its way is not lost by looking at the other. */}
      <div hidden={tab !== 'pointers'}>
        <PointersTab ctx={ctx} status={loaded.status} onStatus={refreshStatus} imports={loaded.imports} onImports={refreshImports} />
      </div>
      <div hidden={tab !== 'companion'}>
        <CompanionTab ctx={ctx} saved={loaded.companion} />
      </div>
    </div>
  );
}

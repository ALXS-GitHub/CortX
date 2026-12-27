import { Suspense, useMemo, useState } from 'react';
import { Loader2, Search, Wand2 } from 'lucide-react';

import { Screen } from '@/components/layout/Screen';
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Chip } from '@/components/ui/Chip';
import { EmptyState } from '@/components/ui/EmptyState';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

import { formatCombo } from '@/components/settings/hotkeyCombo';

import { useUtilityContext } from './context';
import { useScreenHotkey } from './screenHotkey';
import { useUtilitySelection } from './selection';
import { UTILITIES, getUtility, sectionOf, type RegisteredUtility, type UtilitySection } from './registry';
import { useT } from '@/i18n';

import { UTILITY_CATEGORIES, type UtilityCategory } from './types';

function UtilityCard({ utility, onOpen }: { utility: RegisteredUtility; onOpen: () => void }) {
  const { meta } = utility;
  const Icon = meta.icon;

  return (
    <Card
      interactive
      size="sm"
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      className="h-full outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
    >
      <CardHeader className="h-full">
        <div className="flex h-full items-start gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-[var(--rad-sm)] bg-accent text-primary">
            <Icon className="size-4.5" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col gap-1 self-stretch">
            <CardTitle className="truncate">{meta.name}</CardTitle>
            <CardDescription className="line-clamp-3 text-xs">{meta.description}</CardDescription>
            {meta.screenTool && <ShortcutChip tool={meta.screenTool} />}
          </div>
        </div>
      </CardHeader>
    </Card>
  );
}

/** A screen tool's global shortcut, under its name. */
function ShortcutChip({ tool }: { tool: NonNullable<RegisteredUtility['meta']['screenTool']> }) {
  const combo = useScreenHotkey(tool);
  if (!combo) return null;
  return (
    <span className="mt-auto flex flex-wrap gap-1 pt-1">
      {formatCombo(combo).map((k, i) => (
        <kbd key={i} className="kbd text-[10px]">
          {k}
        </kbd>
      ))}
    </span>
  );
}

function UtilityGrid({ items, onOpen }: { items: RegisteredUtility[]; onOpen: (id: string) => void }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
      {items.map((u) => (
        <UtilityCard key={u.meta.id} utility={u} onOpen={() => onOpen(u.meta.id)} />
      ))}
    </div>
  );
}

function UtilityHost({ id, section, onBack }: { id: string; section: UtilitySection; onBack: () => void }) {
  const t = useT();
  const m = t.tools.utilities;
  const home = section === 'screen' ? t.screen.panel : { section: m.title, back: m.back };
  const utility = getUtility(id);
  // Hooks must run unconditionally, so build the context before the guard.
  const ctx = useUtilityContext(id);

  if (!utility) {
    return (
      <Screen title={m.unknownTitle} eyebrow={home.section} onBack={onBack} backLabel={home.back}>
        <p className="text-sm text-muted-foreground">{m.unknown}<span className="font-mono text-[11px]">{id}</span></p>
      </Screen>
    );
  }

  const { meta, Panel } = utility;
  const Icon = meta.icon;

  return (
    <Screen
      eyebrow={home.section}
      title={
        <span className="inline-flex items-center gap-2">
          <Icon className="size-4 shrink-0 text-primary" />
          {meta.name}
        </span>
      }
      subtitle={meta.description}
      onBack={onBack}
      backLabel={home.back}
    >
      <Suspense
        fallback={
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" />
            {t.common.loading}
          </div>
        }
      >
        <Panel meta={meta} ctx={ctx} />
      </Suspense>
    </Screen>
  );
}

/** Both sections: the utilities, and what works over the screen. */
export function UtilitiesView({ section = 'utilities' }: { section?: UtilitySection }) {
  const t = useT();
  const m = t.tools.utilities;
  const { openId, openUtility } = useUtilitySelection();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<UtilityCategory | null>(null);

  const all = useMemo(() => UTILITIES.filter((u) => sectionOf(u.meta) === section), [section]);
  const categories = useMemo(() => {
    const present = new Set(all.map((u) => u.meta.category));
    return UTILITY_CATEGORIES.filter((c) => present.has(c));
  }, [all]);

  const filtered = useMemo(() => {
    let result = all;

    if (category) {
      result = result.filter((u) => u.meta.category === category);
    }

    if (search.trim()) {
      const q = search.toLowerCase();
      result = result.filter(
        (u) =>
          u.meta.name.toLowerCase().includes(q) ||
          u.meta.description.toLowerCase().includes(q) ||
          u.meta.keywords?.some((k) => k.toLowerCase().includes(q)),
      );
    }

    // By name in the current language (the registry sorts by the English one).
    return result.slice().sort((a, b) => a.meta.name.localeCompare(b.meta.name));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `t`: the localized names and keywords follow the language
  }, [all, search, category, t]);

  // One of the other section, left open there: this one shows its own list.
  const open = openId ? getUtility(openId) : undefined;
  if (openId && (!open || sectionOf(open.meta) === section)) {
    return <UtilityHost id={openId} section={section} onBack={() => openUtility(null)} />;
  }

  const count = all.length;

  return (
    <Screen
      title={section === 'screen' ? t.screen.panel.section : m.title}
      subtitle={section === 'screen' ? t.screen.panel.subtitle : m.subtitle(count)}
      toolbar={
        <>
          <div className="relative min-w-[200px] flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-faint" />
            <Input
              placeholder={section === 'screen' ? t.screen.panel.search : m.searchPlaceholder}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="pl-9"
            />
          </div>
          {categories.length > 1 && (
            <div className="flex flex-wrap items-center gap-1.5">
              {categories.map((c) => {
                const isActive = category === c;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setCategory(isActive ? null : c)}
                    className={cn(
                      'rounded-full transition-opacity',
                      isActive ? 'ring-2 ring-ring/50 ring-offset-1 ring-offset-background' : 'opacity-60 hover:opacity-100',
                    )}
                  >
                    <Chip dot={false} neutral={!isActive}>
                      {m.categories[c]}
                    </Chip>
                  </button>
                );
              })}
            </div>
          )}
        </>
      }
    >
      {filtered.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border-strong">
          <EmptyState
            compact
            icon={Wand2}
            title={count === 0 ? m.noneInstalled : m.noMatch}
            description={count === 0 ? undefined : m.noMatchDescription}
          />
        </div>
      ) : section === 'screen' ? (
        <div className="space-y-7">
          {/* The tools opened with a shortcut, then what stays. */}
          {[filtered.filter((u) => !u.meta.screenTool), filtered.filter((u) => u.meta.screenTool)].map(
            (items, i) =>
              items.length > 0 && (
                <section key={i} className="space-y-3">
                  {i === 1 && (
                    <div className="flex items-baseline gap-3">
                      <h2 className="text-sm font-semibold">{t.screen.panel.tools}</h2>
                      <p className="text-xs text-faint">{t.screen.panel.sectionHint}</p>
                    </div>
                  )}
                  <UtilityGrid items={items} onOpen={openUtility} />
                </section>
              ),
          )}
        </div>
      ) : category || search.trim() ? (
        <UtilityGrid items={filtered} onOpen={openUtility} />
      ) : (
        // Everything, by category.
        <div className="space-y-7">
          {categories.map((c) => (
            <section key={c} className="space-y-3">
              <div className="flex items-baseline gap-3">
                <h2 className="text-sm font-semibold">{m.categories[c]}</h2>
              </div>
              <UtilityGrid items={filtered.filter((u) => u.meta.category === c)} onOpen={openUtility} />
            </section>
          ))}
        </div>
      )}
    </Screen>
  );
}

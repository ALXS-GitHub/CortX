/**
 * Info: the guide to CortX and what changed in each version. Both are
 * Markdown shipped with the app (`src/content/`), cut at their `## `
 * headings (`markdownSections.ts`): the guide gets a table of contents and a
 * search, the changelog a card per version, the installed one marked.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { BookOpen, History, Search } from 'lucide-react';
import { MessageResponse } from '@/components/ai-elements/message';
import { Screen } from '@/components/layout/Screen';
import { Input } from '@/components/ui/input';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { searchSections, splitSections } from '@/lib/markdownSections';
import { cn } from '@/lib/utils';
import changelogMd from '@/content/changelog.md?raw';
import guideMd from '@/content/guide.md?raw';

const GUIDE = splitSections(guideMd);
const CHANGELOG = splitSections(changelogMd);

function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);
  return version;
}

function Guide() {
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<string | null>(GUIDE.sections[0]?.id ?? null);
  const shown = useMemo(() => searchSections(GUIDE.sections, query), [query]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // The section in view lights up in the table of contents.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const top = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
        if (top) setCurrent(top.target.id.replace(/^guide-/, ''));
      },
      { root, rootMargin: '0px 0px -70% 0px' }
    );
    for (const el of root.querySelectorAll('[data-guide-section]')) observer.observe(el);
    return () => observer.disconnect();
  }, [shown]);

  const go = (id: string) => {
    setCurrent(id);
    scrollRef.current?.querySelector(`#guide-${id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <div className="flex min-h-0 flex-1 gap-6">
      <nav className="hidden w-56 shrink-0 flex-col gap-2 overflow-y-auto pb-6 md:flex">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the guide" className="h-8 pl-8 text-xs" />
        </div>
        <ul className="space-y-0.5">
          {shown.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => go(s.id)}
                className={cn(
                  'w-full truncate rounded-sm px-2 py-1 text-left text-sm transition-colors',
                  current === s.id ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                )}
              >
                {s.title}
              </button>
            </li>
          ))}
          {shown.length === 0 && <li className="px-2 py-1 text-xs text-faint">Nothing matches.</li>}
        </ul>
      </nav>
      <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-16">
        <div className="mx-auto max-w-3xl space-y-10">
          {!query && GUIDE.intro && (
            <div className="text-sm leading-relaxed">
              <MessageResponse>{GUIDE.intro}</MessageResponse>
            </div>
          )}
          {shown.map((s) => (
            <section key={s.id} id={`guide-${s.id}`} data-guide-section className="scroll-mt-4 space-y-3">
              <h2 className="font-display text-xl font-semibold tracking-tight text-foreground">{s.title}</h2>
              <div className="text-sm leading-relaxed">
                <MessageResponse>{s.body}</MessageResponse>
              </div>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

function Changelog({ installed }: { installed: string | null }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto pb-16">
      <div className="mx-auto max-w-3xl space-y-4">
        {CHANGELOG.sections.map((s) => {
          const [version, date] = s.title.split(/\s+[—–-]\s+/);
          const isInstalled = !!installed && version.replace(/^v/, '') === installed;
          return (
            <article key={s.id} className={cn('rounded-lg border bg-card p-5', isInstalled ? 'border-primary/50' : 'border-border')}>
              <header className="mb-3 flex items-baseline gap-3">
                <h2 className="font-display text-lg font-semibold tracking-tight text-foreground">{version}</h2>
                {date && <span className="text-xs text-faint">{date}</span>}
                {isInstalled && <span className="ml-auto rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-medium text-primary">Installed</span>}
              </header>
              <div className="text-sm leading-relaxed">
                <MessageResponse>{s.body}</MessageResponse>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}

export function InfoView() {
  const version = useAppVersion();
  return (
    <Screen title="Info" subtitle={version ? `CortX ${version}` : 'CortX'} fill>
      <Tabs defaultValue="guide" className="flex min-h-0 flex-1 flex-col gap-4">
        <TabsList>
          <TabsTrigger value="guide">
            <BookOpen className="size-3.5" />
            Guide
          </TabsTrigger>
          <TabsTrigger value="changelog">
            <History className="size-3.5" />
            Changelog
          </TabsTrigger>
        </TabsList>
        <TabsContent value="guide" className="flex min-h-0 flex-1">
          <Guide />
        </TabsContent>
        <TabsContent value="changelog" className="flex min-h-0 flex-1">
          <Changelog installed={version} />
        </TabsContent>
      </Tabs>
    </Screen>
  );
}

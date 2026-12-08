/**
 * Info: the guide to CortX and what changed in each version. Both are
 * Markdown shipped with the app (`src/content/`), cut at their `## `
 * headings (`markdownSections.ts`).
 *
 * - The guide reads like documentation: a table of contents on the left
 *   (with a search, and the `### ` parts of the section you are in), the text
 *   at a reading width on the right, each pane scrolling on its own.
 * - The changelog is a timeline: the version and its date in a column on
 *   the left, what changed on the right, the installed version marked.
 *
 * Both come in English and in French (`*.fr.md`); the app's language picks.
 *
 * Typography in `styles/info-view.css`.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { getVersion } from '@tauri-apps/api/app';
import { BookOpen, History, Search, X } from 'lucide-react';
import { MessageResponse } from '@/components/ai-elements/message';
import { Screen } from '@/components/layout/Screen';
import { Segmented } from '@/components/ui/Segmented';
import { searchSections, slug, splitSections, type MarkdownSection } from '@/lib/markdownSections';
import { cn } from '@/lib/utils';
import { useLocale, useT, type Locale } from '@/i18n';
import changelogMd from '@/content/changelog.md?raw';
import changelogFrMd from '@/content/changelog.fr.md?raw';
import guideMd from '@/content/guide.md?raw';
import guideFrMd from '@/content/guide.fr.md?raw';
import '@/styles/info-view.css';

const GUIDES: Record<Locale, ReturnType<typeof splitSections>> = {
  en: splitSections(guideMd),
  fr: splitSections(guideFrMd),
};
const CHANGELOGS: Record<Locale, ReturnType<typeof splitSections>> = {
  en: splitSections(changelogMd),
  fr: splitSections(changelogFrMd),
};

/** The `### ` headings of a section, for the table of contents. */
function subHeadings(s: MarkdownSection): { id: string; title: string }[] {
  const out: { id: string; title: string }[] = [];
  let fence = false;
  for (const line of s.body.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && /^###\s+(.+?)\s*#*\s*$/.exec(line);
    if (m) out.push({ id: `${s.id}--${slug(m[1])}`, title: m[1] });
  }
  return out;
}

function useAppVersion(): string | null {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    getVersion()
      .then(setVersion)
      .catch(() => setVersion(null));
  }, []);
  return version;
}

function Guide({ locale }: { locale: Locale }) {
  const t = useT();
  const GUIDE = GUIDES[locale];
  const [query, setQuery] = useState('');
  const [current, setCurrent] = useState<string | null>(GUIDE.sections[0]?.id ?? null);
  const [currentSub, setCurrentSub] = useState<string | null>(null);
  const shown = useMemo(() => searchSections(GUIDE.sections, query), [GUIDE, query]);
  const subs = useMemo(() => new Map(GUIDE.sections.map((s) => [s.id, subHeadings(s)])), [GUIDE]);
  const scrollRef = useRef<HTMLDivElement>(null);

  // Streamdown's headings have no ids: the `### ` ones get theirs, so the
  // table of contents can lead to them.
  useLayoutEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    for (const sec of root.querySelectorAll<HTMLElement>('[data-guide-section]')) {
      const id = sec.dataset.guideSection!;
      for (const h of sec.querySelectorAll<HTMLElement>('[data-streamdown="heading-3"]')) {
        h.id = `guide-${id}--${slug(h.textContent ?? '')}`;
        h.dataset.guideSub = '';
      }
    }
  }, [shown]);

  // What is in view lights up in the table of contents.
  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const onScroll = () => {
      // A heading in the top third of the pane is the one being read.
      const top = root.getBoundingClientRect().top + Math.min(160, root.clientHeight / 3);
      let sec: string | null = null;
      let sub: string | null = null;
      for (const el of root.querySelectorAll<HTMLElement>('[data-guide-section], [data-guide-sub]')) {
        if (el.getBoundingClientRect().top > top) break;
        if (el.dataset.guideSection) {
          sec = el.dataset.guideSection;
          sub = null;
        } else sub = el.id.replace(/^guide-/, '');
      }
      // At the very end, the last section is the one being read.
      if (root.scrollTop + root.clientHeight >= root.scrollHeight - 4) {
        const last = root.querySelectorAll<HTMLElement>('[data-guide-section]');
        const lastId = last[last.length - 1]?.dataset.guideSection;
        if (lastId && lastId !== sec) {
          sec = lastId;
          sub = null;
        }
      }
      setCurrent(sec ?? shown[0]?.id ?? null);
      setCurrentSub(sub);
    };
    onScroll();
    root.addEventListener('scroll', onScroll, { passive: true });
    return () => root.removeEventListener('scroll', onScroll);
  }, [shown]);

  const go = (id: string) => {
    scrollRef.current?.querySelector(`#guide-${CSS.escape(id)}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  return (
    <div className="flex h-full min-h-0">
      <nav className="hidden w-64 shrink-0 flex-col border-r border-border md:flex">
        <div className="shrink-0 p-3 pb-2">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-faint" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
              placeholder={t.main.info.searchGuide}
              className="h-8 w-full rounded-sm border border-border bg-transparent pr-7 pl-8 text-[13px] outline-none placeholder:text-faint focus:border-ring"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-1.5 grid size-5 -translate-y-1/2 place-items-center rounded-sm text-faint hover:text-foreground"
                aria-label={t.main.info.clearSearch}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
          {query && (
            <p className="mt-2 px-1 text-[11px] text-faint">
              {shown.length === 0 ? t.main.info.nothingMatches : t.main.info.sectionsMention(shown.length, query)}
            </p>
          )}
        </div>
        <ul className="min-h-0 flex-1 overflow-y-auto px-3 pb-6">
          {shown.map((s) => {
            const active = current === s.id;
            const parts = active && !query ? (subs.get(s.id) ?? []) : [];
            return (
              <li key={s.id}>
                <button
                  type="button"
                  onClick={() => go(s.id)}
                  className={cn(
                    'w-full truncate rounded-sm px-2 py-1.5 text-left text-[13px] transition-colors',
                    active ? 'bg-accent font-medium text-foreground' : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
                  )}
                >
                  {s.title}
                </button>
                {parts.length > 0 && (
                  <ul className="my-1 ml-3 border-l border-border">
                    {parts.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => go(p.id)}
                          className={cn(
                            '-ml-px w-full truncate border-l py-1 pr-2 pl-3 text-left text-xs transition-colors',
                            currentSub === p.id
                              ? 'border-primary text-foreground'
                              : 'border-transparent text-muted-foreground hover:text-foreground'
                          )}
                        >
                          {p.title}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </nav>
      <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <article className="info-prose mx-auto max-w-[46rem] px-8 pt-8 pb-24">
          {!query && GUIDE.intro.trim() && (
            <div className="info-lead">
              <MessageResponse>{GUIDE.intro}</MessageResponse>
            </div>
          )}
          {shown.map((s) => (
            <section key={s.id} id={`guide-${s.id}`} data-guide-section={s.id} className="info-section">
              <h2 className="info-h2">{s.title}</h2>
              <MessageResponse>{s.body}</MessageResponse>
            </section>
          ))}
          {shown.length === 0 && <p className="text-sm text-muted-foreground">{t.main.info.nothingInGuide(query)}</p>}
        </article>
      </div>
    </div>
  );
}

function Changelog({ installed, locale }: { installed: string | null; locale: Locale }) {
  const t = useT();
  const CHANGELOG = CHANGELOGS[locale];
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto max-w-[52rem] px-8 pt-8 pb-24">
        <ol className="info-timeline">
          {CHANGELOG.sections.map((s) => {
            const [version, date] = s.title.split(/\s+[—–-]\s+/);
            const isInstalled = !!installed && version.replace(/^v/, '') === installed;
            return (
              <li key={s.id} className="info-release" data-installed={isInstalled || undefined}>
                <header className="info-release-head">
                  <span className="info-release-dot" aria-hidden />
                  <h2 className="font-display text-[17px] font-semibold tracking-tight text-foreground">{version}</h2>
                  {date && <time className="text-xs text-faint">{date}</time>}
                  {isInstalled && (
                    <span className="mt-1 w-fit rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-medium text-primary">{t.main.info.installed}</span>
                  )}
                </header>
                <div className="info-prose info-release-body min-w-0">
                  <MessageResponse>{s.body}</MessageResponse>
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}

type Page = 'guide' | 'changelog';

export function InfoView() {
  const t = useT();
  const locale = useLocale();
  const version = useAppVersion();
  const [page, setPage] = useState<Page>('guide');
  return (
    <Screen
      title={t.main.info.title}
      subtitle={version ? `CortX ${version}` : 'CortX'}
      actions={
        <Segmented<Page>
          value={page}
          onChange={setPage}
          options={[
            { value: 'guide', label: t.main.info.guide, icon: BookOpen },
            { value: 'changelog', label: t.main.info.changelog, icon: History },
          ]}
        />
      }
      fill
    >
      {page === 'guide' ? <Guide key={locale} locale={locale} /> : <Changelog installed={version} locale={locale} />}
    </Screen>
  );
}

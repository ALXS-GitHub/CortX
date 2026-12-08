/**
 * Claude in Chrome in the conversation (`browserSteps.ts`): one line for
 * the browser's work of an answer — "Used Claude in Chrome · 23 actions ·
 * 2 min 42 s" — the site and its latest screenshots on a card under it,
 * and, opened, every call as a row (a batch as "Batch · 3 actions"), the
 * words the agent wrote between them, each row's screenshot at its end.
 */
import { useState, type ComponentType, type ReactNode } from 'react';
import {
  AppWindow,
  Camera,
  ChevronRight,
  Chrome,
  Code,
  FileText,
  Globe,
  Hourglass,
  Keyboard,
  Layers,
  MousePointerClick,
  ScanSearch,
  ScrollText,
  X,
  ZoomIn,
} from 'lucide-react';
import { Shimmer } from '@/components/ai-elements/shimmer';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import type { AgentImage } from '@/types';
import { dataUrl, useLightbox } from './agentImageStore';
import { ThumbnailStrip, Thumbnails } from './AgentImages';
import { actionCount, actionLabel, batchActions, browserLabel, browserTool, formatSpan, sitesOf, type BrowserAction } from './browserSteps';
import type { Block, BrowserItem, Step } from './conversationModel';

type BrowserBlock = Extract<Block, { kind: 'browser' }>;

const OUTPUT_LIMIT = 4000;

const ICONS: Record<string, ComponentType<{ className?: string }>> = {
  camera: Camera,
  zoom: ZoomIn,
  keyboard: Keyboard,
  scroll: ScrollText,
  wait: Hourglass,
  click: MousePointerClick,
  batch: Layers,
  globe: Globe,
  search: ScanSearch,
  text: FileText,
  code: Code,
  tab: AppWindow,
};

function iconKey(tool: string, input: Record<string, unknown>): string {
  switch (tool) {
    case 'computer': {
      const a = input.action;
      if (a === 'screenshot') return 'camera';
      if (a === 'zoom') return 'zoom';
      if (a === 'type' || a === 'key') return 'keyboard';
      if (a === 'scroll' || a === 'scroll_to') return 'scroll';
      if (a === 'wait') return 'wait';
      return 'click';
    }
    case 'browser_batch':
      return 'batch';
    case 'find':
    case 'read_page':
      return 'search';
    case 'get_page_text':
      return 'text';
    case 'javascript_tool':
      return 'code';
    case 'tabs_context_mcp':
    case 'tabs_create_mcp':
    case 'tabs_close_mcp':
      return 'tab';
    default:
      return 'globe';
  }
}

/** The icon of an action (a fixed set of icons, picked by the action). */
function ActionIcon({ tool, input, className }: { tool: string; input: Record<string, unknown>; className?: string }) {
  const Icon = ICONS[iconKey(tool, input)];
  return <Icon className={className} />;
}

function viewerImages(images: readonly AgentImage[], alt: string) {
  return images.map((img, i) => ({ src: dataUrl(img), alt: images.length > 1 ? `${alt} · ${i + 1}` : alt }));
}

export function BrowserGroup({
  block,
  live,
  renderText,
  renderThinking,
}: {
  block: BrowserBlock;
  live: boolean;
  renderText: (text: string) => ReactNode;
  renderThinking: (text: string) => ReactNode;
}) {
  const t = useT();
  const b = t.agent.browser;
  const [open, setOpen] = useState(false);
  const openViewer = useLightbox((s) => s.open);
  const steps = block.items.filter((i): i is Extract<BrowserItem, { kind: 'step' }> => i.kind === 'step').map((i) => i.step);
  const actions = steps.reduce((n, s) => n + actionCount(s.call.name, s.call.input), 0);
  const running = live ? (steps.find((s) => !s.result) ?? null) : null;
  const failed = steps.filter((s) => s.result?.isError).length;
  const span = Date.parse(block.endedAt) - Date.parse(block.startedAt);
  const sites = sitesOf(steps.map((s) => ({ name: s.call.name, input: s.call.input, output: s.result?.output ?? null })));
  const site = sites[sites.length - 1] ?? null;
  // What it saw, latest last: screenshots and zooms come back as images.
  const shots = steps.flatMap((s) => viewerImages(s.result?.images ?? [], browserLabel(s.call.name, s.call.input, true, t.agent).verb));
  const latest = shots.length > 0 ? shots.length - 1 : -1;
  const doing = running ? browserLabel(running.call.name, running.call.input, false, t.agent) : null;

  return (
    <div className="text-sm">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="inline-flex max-w-full items-center gap-1.5 rounded-md py-0.5 text-left text-muted-foreground hover:text-foreground"
      >
        <Chrome className={cn('size-3.5 shrink-0', running && 'text-primary')} />
        {running ? <Shimmer as="span">{b.using}</Shimmer> : <span className="shrink-0">{b.used}</span>}
        <span className="truncate text-faint">
          · {b.actionCount(actions)}
          {!running && span >= 1000 ? ` · ${formatSpan(span)}` : ''}
        </span>
        {failed > 0 && <span className="shrink-0 text-xs text-st-blocked">· {t.agent.turns.failed(failed)}</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
      </button>
      {doing && (
        <p className="ml-5 truncate text-xs text-faint" title={`${doing.verb} ${doing.target}`}>
          ↳ {doing.verb} {doing.target}
        </p>
      )}

      {!open && (site || latest >= 0) && (
        // The site and what it last saw, as the Claude desktop app shows it.
        <div className="av-card mt-2 flex max-w-xl items-stretch gap-3 overflow-hidden rounded-lg border border-border bg-card/70 p-2">
          {latest >= 0 && (
            <button
              type="button"
              onClick={() => openViewer(shots, latest)}
              className="shrink-0 overflow-hidden rounded-md border border-border bg-surface-muted hover:border-border-strong"
              title={b.latestShot}
            >
              <img src={shots[latest].src} alt={shots[latest].alt} className="block h-24 w-40 object-cover object-top" draggable={false} />
            </button>
          )}
          <div className="flex min-w-0 flex-col justify-center gap-1.5 py-1 pr-1">
            {site && (
              <span className="flex min-w-0 items-center gap-1.5 text-sm text-foreground">
                <Globe className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate" title={sites.join(', ')}>
                  {site}
                </span>
                {sites.length > 1 && <span className="shrink-0 text-xs text-faint">+{sites.length - 1}</span>}
              </span>
            )}
            <span className="text-xs text-muted-foreground">{b.onYourComputer}</span>
            {shots.length > 1 && <ThumbnailStrip images={shots} max={3} />}
          </div>
        </div>
      )}

      {open && (
        <div className="mt-1.5 divide-y divide-border/70 overflow-hidden rounded-lg border border-border bg-card/50">
          {block.items.map((item) =>
            item.kind === 'step' ? (
              <BrowserRow key={item.key} step={item.step} live={live} />
            ) : item.kind === 'text' ? (
              <div key={item.key} className="agent-prose px-3 py-2 text-sm text-muted-foreground">
                {renderText(item.text)}
              </div>
            ) : (
              <div key={item.key} className="px-3 py-1.5">
                {renderThinking(item.text)}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
}

/** One browser call: its words, its screenshot at the end; opened, what it did and saw. */
function BrowserRow({ step, live }: { step: Step; live: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const tool = browserTool(step.call.name) ?? step.call.name;
  const input = (step.call.input && typeof step.call.input === 'object' ? step.call.input : {}) as Record<string, unknown>;
  const done = !!step.result;
  const label = browserLabel(step.call.name, step.call.input, done || !live, t.agent);
  const error = step.result?.isError ?? false;
  const images = viewerImages(step.result?.images ?? [], label.verb);
  return (
    <div>
      <div className="flex min-w-0 items-center gap-3 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          className="group/row flex min-w-0 flex-1 items-center gap-2 text-left text-muted-foreground hover:text-foreground"
        >
          <ActionIcon tool={tool} input={input} className={cn('size-3.5 shrink-0', error && 'text-st-blocked', !done && live && 'text-primary')} />
          <span className="shrink-0">{!done && live ? <Shimmer as="span">{label.verb}</Shimmer> : label.verb}</span>
          {label.target && (
            <span className="min-w-0 truncate text-foreground/90" title={label.target}>
              {label.target}
            </span>
          )}
          {error && <X className="size-3.5 shrink-0 text-st-blocked" />}
          <ChevronRight className={cn('size-3.5 shrink-0 opacity-0 transition-all group-hover/row:opacity-100', open && 'rotate-90 opacity-100')} />
        </button>
        <ThumbnailStrip images={images} max={2} />
      </div>
      {open && <BrowserDetail tool={tool} input={input} step={step} images={images} />}
    </div>
  );
}

function BrowserDetail({
  tool,
  input,
  step,
  images,
}: {
  tool: string;
  input: Record<string, unknown>;
  step: Step;
  images: { src: string; alt: string }[];
}) {
  const t = useT();
  const [all, setAll] = useState(false);
  const actions = batchActions(tool, input);
  const output = step.result?.output ?? '';
  // The images are shown as images; their placeholders in the text are not.
  const text = output.replace(/\[image\]\s*/g, '').trim();
  const shown = all || text.length <= OUTPUT_LIMIT ? text : text.slice(0, OUTPUT_LIMIT);
  const detail = what(tool, input);
  return (
    <div className="space-y-2 border-t border-border/50 bg-background/30 px-3 py-2">
      {actions.length > 0 && (
        <ol className="space-y-0.5">
          {actions.map((a, i) => (
            <BatchAction key={i} action={a} />
          ))}
        </ol>
      )}
      {detail && (
        <pre className="av-code max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/40 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">
          {detail}
        </pre>
      )}
      {images.length > 0 && <Thumbnails images={images} />}
      {shown && (
        <div>
          <pre
            className={cn(
              'max-h-60 overflow-auto whitespace-pre-wrap break-words rounded-md px-2.5 py-1.5 font-mono text-xs',
              step.result?.isError ? 'bg-destructive/10 text-destructive' : 'bg-muted/40 text-foreground/90'
            )}
          >
            {shown}
          </pre>
          {shown.length < text.length && (
            <button type="button" onClick={() => setAll(true)} className="mt-1 text-xs text-primary hover:underline">
              {t.agent.turns.showAllChars(text.length.toLocaleString())}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function BatchAction({ action }: { action: BrowserAction }) {
  const t = useT();
  const label = actionLabel(action.name, action.input, true, t.agent);
  return (
    <li className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
      <ActionIcon tool={action.name} input={action.input} className="size-3 shrink-0" />
      <span className="shrink-0">{label.verb}</span>
      {label.target && <span className="min-w-0 truncate text-foreground/80">{label.target}</span>}
    </li>
  );
}

/** What a call was given that its words do not show: the address, the script, the text. */
function what(tool: string, input: Record<string, unknown>): string | null {
  const s = (k: string) => (typeof input[k] === 'string' ? (input[k] as string) : null);
  switch (tool) {
    case 'navigate':
      return s('url');
    case 'javascript_tool':
      return s('text');
    case 'computer':
      return input.action === 'type' ? s('text') : null;
    case 'form_input':
      return input.value !== undefined ? String(input.value) : null;
    default:
      return null;
  }
}

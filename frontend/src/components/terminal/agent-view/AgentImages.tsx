import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, Maximize, Minus, Plus, TextQuote, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';
import { AgentCwdContext, QuoteImageContext, imageFileUrl, useImageRefresh, useLightbox, type ViewerImage } from './agentImageStore';
import { imagePathsIn } from './imagePaths';

/**
 * Images in the agent view (ticket CORT-62), the way the Claude desktop app
 * shows them: small in the conversation, opened full size in a viewer on a
 * click — zoom with the wheel or the buttons, drag to move, ← → between the
 * images of the same message.
 */

/** A row of thumbnails; a click opens the viewer on that image. */
export function Thumbnails({ images, className, badges }: { images: ViewerImage[]; className?: string; badges?: (string | undefined)[] }) {
  const t = useT();
  const open = useLightbox((s) => s.open);
  const quote = useContext(QuoteImageContext);
  if (images.length === 0) return null;
  return (
    <div className={cn('flex flex-wrap gap-2', className)}>
      {images.map((img, i) => (
        <div key={i} className="group/thumb relative">
        <button
          type="button"
          onClick={() => open(images, i, quote)}
          className="relative block overflow-hidden rounded-md border border-border bg-surface-muted transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-accent-text/60 focus-visible:outline-none"
          title={img.alt || t.agent.images.open}
        >
          <img src={img.src} alt={img.alt ?? ''} className="block max-h-40 max-w-[16rem] object-contain" loading="lazy" draggable={false} />
          {badges?.[i] && (
            <span className="absolute top-1.5 left-1.5 rounded-xs bg-popover/90 px-1 font-mono text-[10px] text-primary shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-text)_45%,transparent)]">
              {badges[i]}
            </span>
          )}
          <span className="absolute right-1.5 bottom-1.5 grid size-6 place-items-center rounded-sm bg-popover text-foreground opacity-0 transition-opacity group-hover/thumb:opacity-100">
            <Maximize className="size-3.5" />
          </span>
        </button>
        {quote && (
          // "Reply" on the image: quoted in your message, sent with it.
          <button
            type="button"
            onClick={() => quote(img)}
            title={t.agent.view.quote.imageTitle}
            aria-label={t.agent.view.quote.imageTitle}
            className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-sm bg-popover text-foreground opacity-0 transition-opacity group-hover/thumb:opacity-100 hover:bg-accent focus-visible:opacity-100"
          >
            <TextQuote className="size-3.5" />
          </button>
        )}
        </div>
      ))}
    </div>
  );
}

/**
 * A row of tiny thumbnails, at the end of a folded line of steps (as the
 * Claude desktop app shows the images its tools read): a click opens one,
 * the others with it in the viewer.
 */
export function ThumbnailStrip({ images, max = 4, className }: { images: ViewerImage[]; max?: number; className?: string }) {
  const t = useT();
  const open = useLightbox((s) => s.open);
  const quote = useContext(QuoteImageContext);
  if (images.length === 0) return null;
  const shown = images.slice(0, max);
  const more = images.length - shown.length;
  return (
    <div className={cn('flex shrink-0 items-center gap-1', className)}>
      {shown.map((img, i) => (
        <button
          key={i}
          type="button"
          onClick={() => open(images, i, quote)}
          className="overflow-hidden rounded-sm border border-border bg-surface-muted transition-colors hover:border-border-strong focus-visible:ring-2 focus-visible:ring-accent-text/60 focus-visible:outline-none"
          title={img.alt || t.agent.images.open}
        >
          <img src={img.src} alt={img.alt ?? ''} className="block h-7 w-10 object-cover" loading="lazy" draggable={false} />
        </button>
      ))}
      {more > 0 && (
        <button
          type="button"
          onClick={() => open(images, max, quote)}
          className="grid h-7 min-w-7 place-items-center rounded-sm border border-border px-1 text-[11px] text-muted-foreground hover:bg-accent hover:text-foreground"
          title={t.agent.images.more(more)}
        >
          +{more}
        </button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Local images in the agent's markdown (`![](./shot.png)`, an absolute path)
// ---------------------------------------------------------------------------


function isRemote(src: string): boolean {
  return /^(https?:|data:|blob:|asset:)/i.test(src);
}

function resolvePath(src: string, cwd: string): string {
  const path = decodeURI(src.replace(/^file:\/\//i, ''));
  if (/^([a-zA-Z]:[\\/]|[\\/])/.test(path) || !cwd) return path;
  const sep = cwd.includes('\\') ? '\\' : '/';
  return `${cwd.replace(/[\\/]+$/, '')}${sep}${path.replace(/^\.[\\/]/, '')}`;
}

const localUrl = imageFileUrl;

/** The `img` of the agent's markdown: a thumbnail, local files read from disk. */
export function MarkdownImage({ src, alt }: { src?: string | Blob; alt?: string }) {
  const t = useT();
  const cwd = useContext(AgentCwdContext);
  const raw = typeof src === 'string' ? src : '';
  const [url, setUrl] = useState<string | null>(() => (raw && isRemote(raw) ? raw : null));
  const [failed, setFailed] = useState(false);
  const tick = useImageRefresh((s) => s.tick);
  useEffect(() => {
    if (!raw || isRemote(raw)) return;
    let alive = true;
    localUrl(resolvePath(raw, cwd))
      .then((u) => alive && setUrl(u))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [raw, cwd, tick]);
  if (failed || !raw) {
    return (
      <span className="inline-flex items-center gap-1 rounded-md bg-muted/60 px-1.5 py-0.5 font-mono text-xs text-muted-foreground">
        <ImageOff className="size-3" />
        {alt || raw || t.agent.images.image}
      </span>
    );
  }
  if (!url) return <span className="inline-block h-24 w-36 animate-pulse rounded-md bg-surface-muted" />;
  return <Thumbnails images={[{ src: url, alt }]} className="my-2" />;
}

/**
 * A pasted image, larger, over its pill in the composer's text while the
 * pointer is on it (placed above the pill, in the window).
 */
export function MarkerPreview({ attachment, rect }: { attachment: { path: string } | undefined; rect: DOMRect }) {
  const [url, setUrl] = useState<string | null>(null);
  const path = attachment?.path;
  useEffect(() => {
    if (!path) return;
    let alive = true;
    imageFileUrl(path)
      .then((u) => alive && setUrl(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [path]);
  if (!path || !url) return null;
  return createPortal(
    <div
      className="pointer-events-none fixed z-[150] -translate-y-full rounded-md border border-border bg-popover p-1 shadow-pop"
      style={{ left: rect.left, top: rect.top - 6 }}
    >
      <img src={url} alt="" className="block max-h-56 max-w-72 rounded-[3px] object-contain" />
    </div>,
    document.body
  );
}

/**
 * A pasted image's marker in a sent prompt (`[Image #2]`), where it was
 * pasted: a pill as in the composer, the picture while the pointer is on it,
 * the viewer on a click.
 */
export function ImageMarkerPill({ label, src, onOpen }: { label: string; src: string; onOpen: () => void }) {
  const t = useT();
  const [rect, setRect] = useState<DOMRect | null>(null);
  return (
    <>
      <button
        type="button"
        onClick={onOpen}
        onMouseEnter={(e) => setRect(e.currentTarget.getBoundingClientRect())}
        onMouseLeave={() => setRect(null)}
        className="rounded-xs bg-accent-text/15 px-1 font-mono text-[0.9em] text-primary shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--accent-text)_45%,transparent)] transition-colors hover:bg-accent-text/25"
        title={t.agent.images.open}
      >
        {label}
      </button>
      {rect &&
        createPortal(
          <div
            className="pointer-events-none fixed z-[150] -translate-y-full rounded-md border border-border bg-popover p-1 shadow-pop"
            style={{ left: rect.left, top: rect.top - 6 }}
          >
            <img src={src} alt="" className="block max-h-56 max-w-72 rounded-[3px] object-contain" />
          </div>,
          document.body,
        )}
    </>
  );
}

/**
 * An image attached to the composer, as a chip: a small thumbnail and its
 * name; the picture larger while the pointer is on it, the viewer on a
 * click — as the conversation's images.
 */
export function ImageChip({ path, label, onRemove }: { path: string; label: string; onRemove: () => void }) {
  const t = useT();
  const [url, setUrl] = useState<string | null>(null);
  const tick = useImageRefresh((s) => s.tick);
  useEffect(() => {
    let alive = true;
    localUrl(path)
      .then((u) => alive && setUrl(u))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [path, tick]);
  const openViewer = useLightbox((s) => s.open);
  return (
    <span className="group/chip relative inline-flex max-w-[16rem] items-center gap-1 rounded-md border border-border bg-muted/60 py-0.5 pr-0.5 pl-0.5 text-xs text-muted-foreground">
      <button
        type="button"
        onClick={() => url && openViewer([{ src: url, alt: label }], 0)}
        className="inline-flex min-w-0 items-center gap-1.5 rounded-[3px] pr-1 hover:text-foreground"
        title={t.agent.images.clickToOpen(label)}
      >
        {url ? (
          <img src={url} alt="" className="size-5 shrink-0 rounded-[3px] object-cover" />
        ) : (
          <span className="size-5 shrink-0 animate-pulse rounded-[3px] bg-surface-muted" />
        )}
        <span className="truncate">{label}</span>
      </button>
      <button
        type="button"
        aria-label={t.agent.composer.remove(label)}
        onClick={onRemove}
        className="grid size-4 place-items-center rounded-[3px] hover:bg-accent hover:text-foreground"
      >
        <X className="size-3" />
      </button>
      {url && (
        <span className="pointer-events-none absolute bottom-full left-0 z-30 mb-1.5 hidden rounded-md border border-border bg-popover p-1 shadow-pop group-hover/chip:block">
          <img src={url} alt={label} className="block max-h-56 max-w-72 rounded-[3px] object-contain" />
        </span>
      )}
    </span>
  );
}

/**
 * The images a message names by their path (CORT-66), as thumbnails under
 * it. A path that is not there, or not readable, shows nothing: the text
 * already says it.
 */
export function PathImages({ text, className }: { text: string; className?: string }) {
  const cwd = useContext(AgentCwdContext);
  const paths = useMemo(() => imagePathsIn(text), [text]);
  const key = `${cwd}\n${paths.join('\n')}`;
  // Tagged with the paths they were read for: a stale list never shows.
  const [loaded, setLoaded] = useState<{ key: string; images: ViewerImage[] }>({ key: '', images: [] });
  const tick = useImageRefresh((s) => s.tick);
  useEffect(() => {
    if (paths.length === 0) return;
    let alive = true;
    void Promise.all(
      paths.map((p) =>
        localUrl(resolvePath(p, cwd))
          .then((src): ViewerImage | null => ({ src, alt: p }))
          .catch(() => null)
      )
    ).then((found) => {
      if (alive) setLoaded({ key, images: found.filter((x): x is ViewerImage => x !== null) });
    });
    return () => {
      alive = false;
    };
  }, [key, paths, cwd, tick]);
  return <Thumbnails images={loaded.key === key ? loaded.images : []} className={className} />;
}

// ---------------------------------------------------------------------------
// The viewer
// ---------------------------------------------------------------------------

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 8;

/** Mounted once per view; draws over everything while an image is open. */
export function ImageLightbox() {
  const { images, index, onQuote, close, step } = useLightbox();
  const image = images[index];
  if (!image) return null;
  // Keyed by the image: a new one starts fitted, not at the last one's zoom.
  return createPortal(
    <Stage
      key={`${index}:${image.src.length}`}
      image={image}
      index={index}
      count={images.length}
      close={close}
      step={step}
      onQuote={onQuote}
    />,
    document.body
  );
}

/** What a click in the viewer does, by where it lands. */
type Zone = 'image' | 'prev' | 'next' | 'close';

function Stage({
  image,
  index,
  count,
  close,
  step,
  onQuote,
}: {
  image: ViewerImage;
  index: number;
  count: number;
  close: () => void;
  step: (delta: number) => void;
  onQuote: ((image: ViewerImage) => void) | null;
}) {
  const t = useT();
  const v = t.agent.images.viewer;
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const drag = useRef<{ x: number; y: number; ox: number; oy: number } | null>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const [zone, setZone] = useState<Zone>('close');
  /**
   * What a click there does. On the image: zoom. Beside it, in the outer
   * fifth of the stage on a side that has another image: go to it. Anywhere
   * else: close.
   */
  const zoneAt = (e: React.MouseEvent<HTMLElement>): Zone => {
    const r = imgRef.current?.getBoundingClientRect();
    if (r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return 'image';
    const stage = e.currentTarget.getBoundingClientRect();
    const edge = Math.max(96, stage.width / 5);
    if (index > 0 && e.clientX < stage.left + edge) return 'prev';
    if (index < count - 1 && e.clientX > stage.right - edge) return 'next';
    return 'close';
  };
  const reset = () => {
    setZoom(1);
    setOffset({ x: 0, y: 0 });
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') step(1);
      else if (e.key === 'ArrowLeft') step(-1);
      else if (e.key === '+' || e.key === '=') setZoom((z) => Math.min(MAX_ZOOM, z * 1.25));
      else if (e.key === '-') setZoom((z) => Math.max(MIN_ZOOM, z / 1.25));
      else if (e.key === '0') {
        setZoom(1);
        setOffset({ x: 0, y: 0 });
      } else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [close, step]);

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-black/80 backdrop-blur-sm animate-in fade-in-0"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div
        className="flex h-12 shrink-0 items-center gap-1 px-3 text-white/80"
        onMouseDown={(e) => {
          // The bar, its buttons apart, is "beside the image" too.
          if (!(e.target as HTMLElement).closest('button')) close();
        }}
      >
        <span className="min-w-0 flex-1 truncate text-xs">
          {image.alt}
          {count > 1 && (
            <span className="ml-2 text-white/50">
              {index + 1} / {count}
            </span>
          )}
        </span>
        {onQuote && (
          <button
            type="button"
            onClick={() => {
              onQuote(image);
              close();
            }}
            className="mr-1 flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium hover:bg-white/10"
            title={t.agent.view.quote.imageTitle}
          >
            <TextQuote className="size-4" />
            {t.agent.view.quote.label}
          </button>
        )}
        <ViewerButton label={v.zoomOut} onClick={() => setZoom((z) => Math.max(MIN_ZOOM, z / 1.25))}>
          <Minus className="size-4" />
        </ViewerButton>
        <button type="button" onClick={reset} className="h-8 min-w-14 rounded-md px-2 font-mono text-xs hover:bg-white/10" title={v.fit}>
          {Math.round(zoom * 100)}%
        </button>
        <ViewerButton label={v.zoomIn} onClick={() => setZoom((z) => Math.min(MAX_ZOOM, z * 1.25))}>
          <Plus className="size-4" />
        </ViewerButton>
        <ViewerButton label={v.close} onClick={close}>
          <X className="size-4" />
        </ViewerButton>
      </div>
      <div
        className={cn(
          'relative min-h-0 flex-1 overflow-hidden',
          zone === 'image' ? (zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in') : zone === 'close' ? 'cursor-default' : 'cursor-pointer'
        )}
        onWheel={(e) => {
          const factor = e.deltaY < 0 ? 1.12 : 1 / 1.12;
          setZoom((z) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z * factor)));
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          if (e.target !== e.currentTarget && (e.target as HTMLElement).tagName !== 'IMG') return;
          drag.current = { x: e.clientX, y: e.clientY, ox: offset.x, oy: offset.y };
        }}
        onMouseMove={(e) => {
          const d = drag.current;
          if (!d) {
            setZone(zoneAt(e));
            return;
          }
          // Beside the image too: once zoomed in, it can be dragged from anywhere.
          if (zoom > 1) setOffset({ x: d.ox + e.clientX - d.x, y: d.oy + e.clientY - d.y });
        }}
        onMouseUp={(e) => {
          const d = drag.current;
          drag.current = null;
          if (!d || Math.abs(e.clientX - d.x) >= 3 || Math.abs(e.clientY - d.y) >= 3) return;
          // A click without a drag. On the image: between fit and 2×. Beside
          // it: towards a side that has an image, that image; anywhere else,
          // the viewer closes (as the Claude app's does).
          const at = zoneAt(e);
          if (at === 'image') {
            if (zoom === 1) setZoom(2);
            else reset();
          } else if (at === 'prev') step(-1);
          else if (at === 'next') step(1);
          else close();
        }}
        onMouseLeave={() => {
          drag.current = null;
        }}
      >
        <img
          ref={imgRef}
          src={image.src}
          alt={image.alt ?? ''}
          draggable={false}
          className="absolute top-1/2 left-1/2 max-h-[calc(100%-2rem)] max-w-[calc(100%-2rem)] select-none object-contain shadow-2xl transition-transform duration-75"
          style={{ transform: `translate(calc(-50% + ${offset.x}px), calc(-50% + ${offset.y}px)) scale(${zoom})` }}
        />
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={() => step(-1)}
              className={cn(
                'absolute top-1/2 left-3 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white/90 transition-colors hover:bg-black/70',
                zone === 'prev' && 'bg-black/70 text-white'
              )}
              aria-label={v.previous}
            >
              <ChevronLeft className="size-5" />
            </button>
            <button
              type="button"
              onClick={() => step(1)}
              className={cn(
                'absolute top-1/2 right-3 grid size-10 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white/90 transition-colors hover:bg-black/70',
                zone === 'next' && 'bg-black/70 text-white'
              )}
              aria-label={v.next}
            >
              <ChevronRight className="size-5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
}

function ViewerButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} title={label} aria-label={label} className="grid size-8 place-items-center rounded-md hover:bg-white/10">
      {children}
    </button>
  );
}

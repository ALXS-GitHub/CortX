/**
 * The icon of a project, script, tool or app.
 *
 * The item's `icon` is an emoji, or `image:<file>` for a picture CortX copied
 * into its data folder (`cortx_core::icons`), read back once as a `data:` URL
 * and cached for the session. No icon: nothing is drawn, the item looks as it
 * always did.
 *
 * `IconField` is the forms' picker: an image file, a picture pasted or dropped
 * on it, an emoji, or (for a project) a logo found in its folder.
 */
import { useEffect, useEffectEvent, useRef, useState, type ClipboardEvent } from 'react';
import { ImagePlus, Trash2 } from 'lucide-react';
import { open } from '@tauri-apps/plugin-dialog';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { toast } from 'sonner';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { iconCandidates, importIcon, importIconData, readIcon } from '@/lib/tauri';
import { cn } from '@/lib/utils';
import { useT } from '@/i18n';

const IMAGE_PREFIX = 'image:';
const IMAGE_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'ico', 'bmp', 'avif'];

function isImageIcon(icon: string | undefined | null): icon is string {
  return !!icon && icon.startsWith(IMAGE_PREFIX);
}

/** Pictures read this session, by icon (a picture's file never changes: a new one gets a new name). */
const urls = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

function loadIcon(icon: string): Promise<string | null> {
  const known = pending.get(icon);
  if (known) return known;
  const p = readIcon(icon)
    .then((url) => url)
    .catch(() => null)
    .then((url) => {
      urls.set(icon, url);
      return url;
    });
  pending.set(icon, p);
  return p;
}

/** The picture of an `image:` icon (`null` until read, or when it cannot be). */
function useIconUrl(icon: string | undefined): string | null {
  const image = isImageIcon(icon) ? icon : null;
  const [state, setState] = useState<{ icon: string; url: string | null } | null>(() =>
    image && urls.has(image) ? { icon: image, url: urls.get(image) ?? null } : null
  );
  useEffect(() => {
    if (!image || urls.has(image)) return;
    let alive = true;
    void loadIcon(image).then((url) => {
      if (alive) setState({ icon: image, url });
    });
    return () => {
      alive = false;
    };
  }, [image]);
  if (!image) return null;
  if (urls.has(image)) return urls.get(image) ?? null;
  return state?.icon === image ? state.url : null;
}

interface EntityIconProps {
  icon?: string | null;
  /** Width and height, in px. */
  size?: number;
  className?: string;
  /** Drawn when there is no icon (by default, nothing). */
  fallback?: React.ReactNode;
}

/** An item's icon: its picture, or its emoji on a soft tile. */
export function EntityIcon({ icon, size = 32, className, fallback = null }: EntityIconProps) {
  const url = useIconUrl(icon ?? undefined);
  const value = icon?.trim();
  if (!value) return <>{fallback}</>;
  const box = { width: size, height: size };
  const radius = Math.max(4, Math.round(size * 0.24));
  if (isImageIcon(value)) {
    return url ? (
      <img
        src={url}
        alt=""
        draggable={false}
        style={{ ...box, borderRadius: radius }}
        className={cn('shrink-0 object-cover shadow-[0_0_0_1px_var(--border)]', className)}
      />
    ) : (
      // Being read (or missing): a quiet tile of the same size, so nothing jumps.
      <span style={{ ...box, borderRadius: radius }} className={cn('shrink-0 bg-surface-muted', className)} aria-hidden />
    );
  }
  return (
    <span
      style={{ ...box, borderRadius: radius, fontSize: Math.round(size * 0.62), lineHeight: 1 }}
      className={cn('inline-grid shrink-0 select-none place-items-center bg-surface-muted', className)}
      aria-hidden
    >
      {value}
    </span>
  );
}

/** A handful of emoji to start from; any other can be typed or pasted. */
const EMOJI = [
  '🚀', '⚡', '🔥', '✨', '🎯', '🧪', '🛠️', '⚙️', '🔧', '🧰',
  '📦', '🗂️', '📁', '📝', '📚', '📊', '📈', '🧭', '🗺️', '🔍',
  '💻', '🖥️', '📱', '🌐', '☁️', '🗄️', '🔒', '🔑', '🤖', '🧠',
  '🎮', '🎨', '🎵', '🎬', '📷', '💬', '📧', '🛒', '💰', '🏠',
  '🌱', '🌙', '☀️', '⭐', '❤️', '🐍', '🦀', '🐳', '🐙', '🦊',
];

/** A file's contents as base64 (without the `data:` prefix). */
function fileBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsDataURL(file);
  });
}

interface IconFieldProps {
  value: string;
  onChange: (icon: string) => void;
  /** A project's folder: the logos found in it are offered. */
  folder?: string;
  size?: number;
  className?: string;
}

/**
 * The icon picker of a form: a square showing the icon (or a "+"), which
 * opens the choices. A picture is copied into CortX's data folder as soon as
 * it is chosen; one the form ends up not keeping is cleared at the next start.
 */
export function IconField({ value, onChange, folder, size = 40, className }: IconFieldProps) {
  const t = useT().common.icon;
  const [openPicker, setOpenPicker] = useState(false);
  const [emoji, setEmoji] = useState('');
  const [found, setFound] = useState<[string, string][] | null>(null);
  const [busy, setBusy] = useState(false);
  const [hovering, setHovering] = useState(false);
  const zoneRef = useRef<HTMLButtonElement>(null);

  const take = (work: Promise<string>) => {
    setBusy(true);
    return work
      .then((icon) => {
        onChange(icon);
        setOpenPicker(false);
      })
      .catch((error: unknown) => {
        toast.error(t.failed, { description: String(error) });
      })
      .then(() => setBusy(false));
  };

  // The project's own logos, looked up when the picker opens.
  useEffect(() => {
    if (!openPicker || !folder) return;
    let alive = true;
    iconCandidates(folder)
      .then((list) => alive && setFound(list))
      .catch(() => alive && setFound([]));
    return () => {
      alive = false;
    };
  }, [openPicker, folder]);

  // A picture dropped from the file manager on the square (Tauri hands the path).
  const onDropped = useEffectEvent((path: string) => void take(importIcon(path)));
  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let cancelled = false;
    const isOver = (position: { x: number; y: number }) => {
      const box = zoneRef.current?.getBoundingClientRect();
      if (!box || box.width === 0) return false;
      const ratio = window.devicePixelRatio || 1;
      const x = position.x / ratio;
      const y = position.y / ratio;
      return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
    };
    getCurrentWebview()
      .onDragDropEvent(({ payload }) => {
        if (payload.type === 'over') setHovering(isOver(payload.position));
        else if (payload.type === 'leave') setHovering(false);
        else if (payload.type === 'drop') {
          setHovering(false);
          const path = payload.paths.find((p) => IMAGE_EXTENSIONS.includes(p.split('.').pop()?.toLowerCase() ?? ''));
          if (isOver(payload.position) && path) onDropped(path);
        }
      })
      .then((fn) => (cancelled ? fn() : (unlisten = fn)))
      .catch(() => {});
    return () => {
      cancelled = true;
      unlisten?.();
    };
  }, []);

  const pickImage = async () => {
    const picked = await open({
      multiple: false,
      directory: false,
      title: t.pickTitle,
      defaultPath: folder,
      filters: [{ name: t.images, extensions: IMAGE_EXTENSIONS }],
    }).catch(() => null);
    if (typeof picked === 'string') await take(importIcon(picked));
  };

  const onPaste = (e: ClipboardEvent) => {
    const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
    if (!file) return;
    e.preventDefault();
    void take(fileBase64(file).then((data) => importIconData(data, file.type)));
  };

  const setText = (text: string) => {
    const glyph = text.trim();
    if (!glyph) return;
    onChange(glyph);
    setEmoji('');
    setOpenPicker(false);
  };

  return (
    <Popover open={openPicker} onOpenChange={setOpenPicker}>
      <PopoverTrigger asChild>
        <button
          ref={zoneRef}
          type="button"
          aria-label={value ? t.change : t.choose}
          title={value ? t.change : t.choose}
          onPaste={onPaste}
          style={{ width: size, height: size }}
          className={cn(
            'grid shrink-0 place-items-center rounded-[24%] border border-dashed border-border-strong text-faint outline-none transition-colors',
            'hover:border-primary hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50',
            value && 'border-transparent',
            hovering && 'border-primary bg-accent',
            className
          )}
        >
          {value ? <EntityIcon icon={value} size={size} /> : <ImagePlus className="size-4" />}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 gap-3" onPaste={onPaste}>
        {folder && found && found.length > 0 && (
          <div className="grid gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">{t.fromFolder}</span>
            <div className="flex flex-wrap gap-1.5">
              {found.map(([path, url]) => (
                <button
                  key={path}
                  type="button"
                  title={path}
                  disabled={busy}
                  onClick={() => void take(importIcon(path))}
                  className="grid size-10 place-items-center rounded-md border border-border bg-surface-muted p-1 transition-colors hover:border-primary"
                >
                  <img src={url} alt="" className="max-h-full max-w-full object-contain" />
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="grid gap-1.5">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => void pickImage()} className="justify-start">
            <ImagePlus className="size-3.5" />
            {t.image}
          </Button>
          <span className="text-[11px] text-faint">{t.pasteHint}</span>
        </div>
        <div className="grid gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">{t.emoji}</span>
          <Input
            value={emoji}
            onChange={(e) => setEmoji(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                setText(emoji);
              }
            }}
            placeholder={t.emojiPlaceholder}
            className="h-8 text-sm"
          />
          <div className="grid grid-cols-10 gap-0.5">
            {EMOJI.map((glyph) => (
              <button
                key={glyph}
                type="button"
                onClick={() => setText(glyph)}
                className="grid aspect-square place-items-center rounded-sm text-base transition-colors hover:bg-accent"
              >
                {glyph}
              </button>
            ))}
          </div>
        </div>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange('');
              setOpenPicker(false);
            }}
            className="justify-start text-muted-foreground"
          >
            <Trash2 className="size-3.5" />
            {t.remove}
          </Button>
        )}
      </PopoverContent>
    </Popover>
  );
}

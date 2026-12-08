/**
 * The theme studio: make a theme, or change one, without opening the yaml.
 *
 * ## Why it exists
 *
 * Editing a theme meant finding `data/terminal/themes`, opening a file, and
 * knowing that `details` is what lifts the surfaces and that `accent` is also
 * painted as text. Nobody knows the second one — the theme that shipped with
 * CortX did not, and neither did the app's own accent presets: both had a
 * colour sitting at 2.1:1 against its own background.
 *
 * So the studio is not a form over the yaml. It is the form **plus the
 * audit**: every colour is checked against the canvas it will land on, the
 * failures are named next to the field that caused them, and `details` is
 * derived from the background rather than asked for.
 *
 * ## One surface for "new" and "edit"
 *
 * They differ by what the form opens with and by nothing else, so they are
 * the same component and the same dialog — `studioKey` in the theme store is
 * the theme being edited, or null. It opens from the picker and hands the
 * picker back when it closes, so "choose a theme" stays the quick dialog it
 * was and "work on a theme" is the big surface.
 *
 * ## The five variants
 *
 * Warp offers a handful of readings of a dropped image rather than one, and
 * that is the right shape: a photograph does not have *a* theme in it. Here
 * they come from `terminalThemeGen`, which guarantees each is legible before
 * it is ever shown — see that file for the floors.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Film, Image as ImageIcon, Loader2, Palette, Trash2, Wand2, X } from 'lucide-react';
import { toast } from 'sonner';
import { open } from '@tauri-apps/plugin-dialog';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/Segmented';
import { ColorField } from '@/components/ui/ColorField';
import { getTerminalTheme, readTerminalThemeImage, themeVideoPath, youtubeThumbnail } from '@/lib/tauri';

/** A YouTube video link or bare id (checked again, strictly, when the theme is saved). */
const YOUTUBE_LINK = /^(?:[\w-]{11}|(?:https?:\/\/)?(?:www\.|m\.|music\.)?(?:youtube\.com\/(?:watch\?\S*v=|shorts\/|embed\/|live\/)|youtu\.be\/)[\w-]{11}\S*)$/;
import { parseHex, type Rgb } from '@/lib/color';
import { auditTheme, paletteFromColor, quantize, variants, VARIANTS, type AnsiSet, type Swatch } from '@/lib/terminalThemeGen';
import { useTerminalThemeStore } from '@/stores/terminalThemeStore';
import { cn } from '@/lib/utils';
import { msg, useT } from '@/i18n';
import type { TerminalThemeImageFit } from '@/types';
import { MaterialPicker } from '@/components/settings/MaterialPicker';
import { MATERIAL_KINDS, readMaterial, type MaterialKind } from '@/lib/materials';
import { SURFACES } from '../agent-view/surfaces';
import { TAB_SURFACES } from '../tabSurfaces';
import {
  applyGenerated,
  blankDraft,
  draftFromTheme,
  draftToTheme,
  captureVideoFrame,
  loadImage,
  resolvedDetails,
  wallpaperStyle,
  EXTRA_COLORS,
  type Draft,
  type DraftTerminal,
  type DraftWindow,
} from './themeDraft';

const ANSI_ORDER: Array<keyof AnsiSet> = ['black', 'red', 'green', 'yellow', 'blue', 'magenta', 'cyan', 'white'];

const imageFilter = () => ({ name: msg().terminal.theme.studio.imageFilter, extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] });

/** A labelled row of the form. */
function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium">{label}</div>
        {hint && <div className="text-xs leading-snug text-faint">{hint}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** A suggested window value: unset (the user's applies), or a value on a slider. */
function SuggestedNumber({
  label,
  unit,
  min,
  max,
  fallback,
  value,
  onChange,
}: {
  label: string;
  unit: string;
  min: number;
  max: number;
  fallback: number;
  value: number | null;
  onChange: (v: number | null) => void;
}) {
  const t = useT();
  return (
    <Row label={value === null ? label : `${label} — ${value} ${unit}`}>
      <div className="flex items-center gap-2">
        <input type="checkbox" checked={value !== null} onChange={(e) => onChange(e.target.checked ? fallback : null)} aria-label={t.terminal.theme.studio.suggestA(label)} />
        <input
          type="range"
          min={min}
          max={max}
          value={value ?? fallback}
          disabled={value === null}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-32 disabled:opacity-40"
          aria-label={label}
        />
      </div>
    </Row>
  );
}

/** A + that picks a colour with the system's picker and adds it once chosen (its `change`, not every colour crossed). */
function AddColor({ onAdd }: { onAdd: (hex: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const addRef = useRef(onAdd);
  useEffect(() => {
    addRef.current = onAdd;
  });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onChange = () => addRef.current(el.value.toLowerCase());
    el.addEventListener('change', onChange);
    return () => el.removeEventListener('change', onChange);
  }, []);
  const t = useT();
  return (
    <label
      className="grid size-5 cursor-pointer place-items-center rounded-full border border-dashed border-border-strong text-xs text-faint hover:text-foreground"
      title={t.terminal.theme.studio.addColour}
    >
      +
      <input ref={ref} type="color" className="sr-only" defaultValue="#0d9488" aria-label={t.terminal.theme.studio.addTabColour} />
    </label>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="rounded-md border border-border bg-card p-3">
      <h3 className="eyebrow mb-1.5">{title}</h3>
      {children}
    </section>
  );
}

/**
 * What the theme looks like: a canvas, its wallpaper, a prompt, a run of
 * output in the sixteen colours, and a tab row.
 *
 * The prompt line is the one that matters and it is deliberately the shape of
 * the bug that started this work — a tab title with a **running command
 * underneath in the accent**, which is where a near-black accent on a dark
 * canvas becomes visible as the mistake it is.
 */
function Preview({ draft }: { draft: Draft }) {
  const bg = draft.background;
  const fg = draft.foreground;
  const dim = (hex: string, pct: number) => `color-mix(in srgb, ${hex} ${pct}%, transparent)`;
  return (
    <div
      className="relative min-h-0 flex-1 overflow-hidden rounded-md border border-border-strong"
      style={{ background: bg, color: fg }}
    >
      {draft.image && <div className="absolute inset-0" style={wallpaperStyle(draft.image)} aria-hidden />}
      <div className="relative flex h-full flex-col">
        {/* A tab row, with the pane's running command under its name. */}
        <div className="flex items-end gap-1 px-2 pt-2" style={{ borderBottom: `1px solid ${dim(fg, 12)}` }}>
          {['pwsh · game', 'pwsh · api'].map((name, i) => (
            <div
              key={name}
              className="min-w-0 rounded-t-[6px] px-2.5 py-1.5"
              style={{ background: i === 0 ? dim(fg, 10) : 'transparent' }}
            >
              <div className="truncate text-[11px]" style={{ color: i === 0 ? fg : dim(fg, 65) }}>
                {name}
              </div>
              <div className="truncate font-mono text-[10px]" style={{ color: draft.accent }}>
                {i === 0 ? 'rojo serve' : 'idle'}
              </div>
            </div>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-hidden p-3 font-mono text-[11.5px] leading-relaxed">
          <div>
            <span style={{ color: draft.normal.green }}>alexis</span>
            <span style={{ color: dim(fg, 55) }}>@</span>
            <span style={{ color: draft.normal.blue }}>cortx</span>
            <span style={{ color: dim(fg, 55) }}> ~/Perso/CortX </span>
            <span style={{ color: draft.accent }}>git:(</span>
            <span style={{ color: draft.normal.magenta }}>main</span>
            <span style={{ color: draft.accent }}>)</span>
          </div>
          <div>
            <span style={{ color: draft.accent }}>❯ </span>
            <span>npm run build</span>
            <span
              className="ml-1 rounded-[3px] px-1"
              style={{ background: draft.selection || dim(fg, 25), color: fg }}
            >
              selected
            </span>
          </div>
          <div style={{ color: draft.normal.black }}>vite v7.1.0 building for production…</div>
          <div>
            <span style={{ color: draft.normal.green }}>✓</span> 318 modules transformed
          </div>
          <div style={{ color: draft.normal.yellow }}>warning: chunk larger than 500 kB</div>
          <div style={{ color: draft.normal.red }}>error: 1 problem</div>
          <div style={{ color: draft.normal.cyan }}>dist/index.html 0.62 kB</div>
          <div className="mt-1 flex gap-1">
            {ANSI_ORDER.map((k) => (
              <span key={k} className="size-3 rounded-[3px]" style={{ background: draft.normal[k] }} />
            ))}
            {ANSI_ORDER.map((k) => (
              <span key={`b${k}`} className="size-3 rounded-[3px]" style={{ background: draft.bright[k] }} />
            ))}
          </div>
          <div className="mt-1">
            <span style={{ color: draft.accent }}>❯ </span>
            <span
              className="inline-block h-[1.1em] w-[0.55em] align-text-bottom"
              style={{ background: draft.cursor || fg }}
            />
          </div>
        </div>
      </div>
    </div>
  );
}

export function ThemeStudio() {
  const t = useT();
  const ts = t.terminal.theme.studio;
  const open_ = useTerminalThemeStore((s) => s.studioOpen);
  const editingKey = useTerminalThemeStore((s) => s.studioKey);
  const closeStudio = useTerminalThemeStore((s) => s.closeStudio);
  const saveTheme = useTerminalThemeStore((s) => s.save);
  const removeTheme = useTerminalThemeStore((s) => s.remove);

  const [draft, setDraft] = useState<Draft>(blankDraft);
  // For callbacks that read the draft as it is now.
  const draftRef = useRef(draft);
  useEffect(() => {
    draftRef.current = draft;
  });
  const [palette, setPalette] = useState<Swatch[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  // Blob URLs made for a wallpaper preview; revoked when the dialog closes so
  // a session of trying pictures does not leak them all.
  const blobs = useRef<string[]>([]);

  const patch = useCallback((p: Partial<Draft>) => setDraft((d) => ({ ...d, ...p })), []);

  // Fill the form when the dialog opens. A `key` of null is "new", which is
  // the blank draft; anything else is read back from disk rather than from
  // the summary list, because the list carries no ANSI colours.
  //
  // `copy:<key>` is how the picker asks for "duplicate and edit": a bundled
  // theme is compiled into the binary and materialised into the folder, so
  // saving over it would be undone the next time the list is built. The copy
  // opens with no key, which makes Save write a new file.
  useEffect(() => {
    if (!open_) return;
    setPalette(null);
    if (!editingKey) {
      setDraft(blankDraft());
      return;
    }
    const copy = editingKey.startsWith('copy:');
    const key = copy ? editingKey.slice(5) : editingKey;
    let alive = true;
    setLoading(true);
    void (async () => {
      try {
        const theme = await getTerminalTheme(key);
        if (!alive || !theme) return;
        const url = theme.background_image ? await readTerminalThemeImage(key) : null;
        if (!alive) return;
        setDraft(draftFromTheme(theme, url, copy));
      } catch (err) {
        toast.error(msg().terminal.theme.studio.openFailed, { description: String(err) });
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open_, editingKey]);

  useEffect(() => {
    if (open_) return;
    for (const url of blobs.current) URL.revokeObjectURL(url);
    blobs.current = [];
  }, [open_]);

  const warnings = useMemo(
    () =>
      auditTheme({
        background: draft.background,
        foreground: draft.foreground,
        accent: draft.accent,
        details: resolvedDetails(draft),
        normal: draft.normal,
        bright: draft.bright,
      }),
    [draft]
  );

  const generated = useMemo(() => (palette ? variants(palette) : null), [palette]);

  const swatches = useMemo(() => {
    const out = [draft.background, draft.foreground, draft.accent, ...ANSI_ORDER.map((k) => draft.normal[k])];
    return [...new Set(out.filter((c) => parseHex(c)))];
  }, [draft]);

  /** A picture as the wallpaper (and the palette's source). */
  const adoptPicture = useCallback(async (picked: string) => {
      const img = await loadImage(picked);
      blobs.current.push(img.url);
      setPalette(quantize(img.pixels, 12, 1));
      setDraft((d) => ({
        ...d,
        image: {
          path: img.path,
          url: img.url,
          opacity: d.image?.opacity ?? 30,
          blur: d.image?.blur ?? 0,
          fit: d.image?.fit ?? 'cover',
          dim: d.image?.dim ?? null,
          scale: d.image?.scale ?? null,
          area: d.image?.area ?? null,
        },
      }));
  }, []);

  const chooseImage = useCallback(async () => {
    const picked = await open({ multiple: false, filters: [imageFilter()] });
    if (typeof picked !== 'string') return;
    setBusy(true);
    try {
      await adoptPicture(picked);
    } catch (err) {
      toast.error(msg().terminal.theme.studio.readImageFailed, { description: String(err) });
    } finally {
      setBusy(false);
    }
  }, [adoptPicture]);

  /** A video file: its path as the theme writes it, a frame as its poster when it has no picture. */
  const chooseVideo = useCallback(async () => {
    const picked = await open({ multiple: false, filters: [{ name: 'Video', extensions: ['mp4', 'webm', 'mov', 'm4v', 'ogv'] }] });
    if (typeof picked !== 'string') return;
    setBusy(true);
    try {
      const path = await themeVideoPath(picked);
      setDraft((d) => ({ ...d, video: { path } }));
      if (!draftRef.current.image) {
        const poster = await captureVideoFrame(picked);
        if (poster) await adoptPicture(poster);
      }
    } catch (err) {
      toast.error(msg().terminal.theme.studio.readImageFailed, { description: String(err) });
    } finally {
      setBusy(false);
    }
  }, [adoptPicture]);

  /** A YouTube link: the video, and its thumbnail as the picture (poster and preview). */
  const [youtube, setYoutube] = useState('');
  const applyYoutube = useCallback(async () => {
    const link = youtube.trim();
    if (!YOUTUBE_LINK.test(link)) {
      toast.error(msg().terminal.theme.studio.notYoutube);
      return;
    }
    setBusy(true);
    try {
      setDraft((d) => ({ ...d, video: { youtube: link } }));
      setYoutube('');
      const thumb = await youtubeThumbnail(link);
      await adoptPicture(thumb);
    } catch (err) {
      toast.error(msg().terminal.theme.studio.thumbnailFailed, { description: String(err) });
    } finally {
      setBusy(false);
    }
  }, [youtube, adoptPicture]);

  const fromColour = useCallback(() => {
    const seed: Rgb | null = parseHex(draft.background);
    setPalette(paletteFromColor(seed ?? { r: 13, g: 148, b: 136, a: 1 }));
  }, [draft.background]);

  const onSave = useCallback(async () => {
    if (!draft.name.trim()) {
      toast.error(msg().terminal.theme.studio.needsName);
      return;
    }
    setBusy(true);
    const saved = await saveTheme(draftToTheme(draft));
    setBusy(false);
    if (!saved) return;
    toast.success(msg().terminal.launch.saved(saved.name));
    closeStudio(true);
  }, [draft, saveTheme, closeStudio]);

  const onDelete = useCallback(async () => {
    if (!draft.key) return;
    setBusy(true);
    const done = await removeTheme(draft.key);
    setBusy(false);
    if (done) closeStudio(true);
  }, [draft.key, removeTheme, closeStudio]);

  const setAnsi = (set: 'normal' | 'bright', name: keyof AnsiSet, hex: string) =>
    setDraft((d) => ({ ...d, [set]: { ...d[set], [name]: hex } }));

  const warningFor = (field: string) => warnings.find((w) => w.field === field);

  return (
    <Dialog open={open_} onOpenChange={(v) => !v && closeStudio(true)}>
      <DialogContent
        className="top-[4%] flex h-[92vh] max-h-[92vh] w-[96vw] translate-y-0 flex-col gap-0 overflow-hidden p-0 sm:max-w-[1240px]"
        showCloseButton={false}
      >
        <div className="flex items-center gap-3 border-b border-border px-5 py-3">
          <Palette className="size-4 shrink-0 text-faint" />
          <div className="min-w-0 shrink-0">
            <DialogTitle className="whitespace-nowrap text-sm">
              {draft.key ? ts.editTitle : ts.newTitle}
            </DialogTitle>
            <DialogDescription className="whitespace-nowrap text-xs">
              {ts.savedTo}
            </DialogDescription>
          </div>
          <Input
            value={draft.name}
            onChange={(e) => patch({ name: e.target.value })}
            placeholder={ts.themeName}
            aria-label={ts.themeName}
            className="ml-2 h-8 w-56"
          />
          <div className="ml-auto flex items-center gap-1.5">
            {draft.key && (
              <Button variant="ghost" size="xs" onClick={() => void onDelete()} disabled={busy}>
                <Trash2 />
                {t.common.delete}
              </Button>
            )}
            <Button variant="outline" size="xs" onClick={() => closeStudio(true)} disabled={busy}>
              {t.common.cancel}
            </Button>
            <Button size="xs" onClick={() => void onSave()} disabled={busy || loading}>
              {busy && <Loader2 className="animate-spin" />}
              {t.common.save}
            </Button>
            <button
              type="button"
              onClick={() => closeStudio(true)}
              aria-label={t.common.close}
              className="ml-1 grid size-6 place-items-center rounded-[6px] text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-hidden p-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          {/* ---- the form ---- */}
          <div className="flex min-h-0 flex-col gap-3 overflow-y-auto pr-1">
            <Group title={ts.startFrom}>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="xs" onClick={() => void chooseImage()} disabled={busy}>
                  <ImageIcon />
                  {ts.anImage}
                </Button>
                <Button variant="outline" size="xs" onClick={fromColour} disabled={busy}>
                  <Wand2 />
                  {ts.backgroundColour}
                </Button>
                <span className="text-xs text-faint">
                  {ts.readingsHint}
                </span>
              </div>
              {generated && (
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {generated.map((g, i) => {
                    const meta = VARIANTS[i];
                    const chosen =
                      g.background === draft.background && g.accent === draft.accent && g.foreground === draft.foreground;
                    return (
                      <button
                        key={g.kind}
                        type="button"
                        onClick={() => setDraft((d) => applyGenerated(d, g))}
                        title={meta.hint}
                        className={cn(
                          'overflow-hidden rounded-sm border text-left transition-colors',
                          chosen ? 'border-primary' : 'border-border hover:border-border-strong'
                        )}
                      >
                        <span className="block h-12 p-1.5" style={{ background: g.background }}>
                          <span className="block h-1.5 w-8 rounded-full" style={{ background: g.foreground }} />
                          <span className="mt-1 block h-1.5 w-5 rounded-full" style={{ background: g.accent }} />
                          <span className="mt-1.5 flex gap-0.5">
                            {ANSI_ORDER.slice(1, 7).map((k) => (
                              <span key={k} className="size-1.5 rounded-[2px]" style={{ background: g.normal[k] }} />
                            ))}
                          </span>
                        </span>
                        <span className="block px-1.5 py-1 text-xs">{meta.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </Group>

            <Group title={ts.coreColours}>
              <Row label={ts.background} hint={ts.backgroundHint}>
                <ColorField value={draft.background} onChange={(v) => patch({ background: v })} swatches={swatches} className="w-40" aria-label={ts.background} />
              </Row>
              <Row label={ts.text} hint={warningFor('foreground')?.message}>
                <ColorField value={draft.foreground} onChange={(v) => patch({ foreground: v })} swatches={swatches} className="w-40" aria-label={ts.textColour} />
              </Row>
              <Row
                label={ts.accent}
                hint={warningFor('accent')?.message ?? ts.accentHint}
              >
                <ColorField value={draft.accent} onChange={(v) => patch({ accent: v })} swatches={swatches} className="w-40" aria-label={ts.accent} />
              </Row>
              <Row label={ts.cursor} hint={ts.cursorHint}>
                <ColorField value={draft.cursor} onChange={(v) => patch({ cursor: v })} swatches={swatches} clearable placeholder={ts.cursorPlaceholder} className="w-40" aria-label={ts.cursor} />
              </Row>
              <Row label={ts.selection} hint={ts.selectionHint}>
                <ColorField value={draft.selection} onChange={(v) => patch({ selection: v })} swatches={swatches} allowAlpha clearable placeholder={ts.selectionPlaceholder} className="w-40" aria-label={ts.selection} />
              </Row>
            </Group>

            <Group title={ts.moreColours}>
              <p className="mb-2 text-xs leading-snug text-faint">
                {ts.moreColoursHint}
              </p>
              {EXTRA_COLORS.map((c) => (
                <Row key={c.key} label={ts.extraColors[c.key]}>
                  <ColorField
                    value={draft.extra[c.key]}
                    onChange={(v) => patch({ extra: { ...draft.extra, [c.key]: v } })}
                    swatches={swatches}
                    allowAlpha={c.alpha}
                    clearable
                    placeholder={ts.automatic}
                    className="w-40"
                    aria-label={ts.extraColors[c.key]}
                  />
                </Row>
              ))}
            </Group>

            <Group title={ts.windowSuggested}>
              <p className="mb-2 text-xs leading-snug text-faint">
                {ts.windowHint}
              </p>
              <SuggestedNumber
                label={ts.windowOpacity}
                unit="%"
                min={20}
                max={100}
                fallback={92}
                value={draft.window.opacity}
                onChange={(v) => patch({ window: { ...draft.window, opacity: v } })}
              />
              <Row label={ts.backdropEffect}>
                <select
                  value={draft.window.effect ?? ''}
                  onChange={(e) => patch({ window: { ...draft.window, effect: (e.target.value || null) as DraftWindow['effect'] } })}
                  className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                  aria-label={ts.suggestedBackdropEffect}
                >
                  <option value="">{ts.notSet}</option>
                  <option value="none">{t.common.none}</option>
                  <option value="acrylic">{ts.acrylic}</option>
                  <option value="mica">{ts.mica}</option>
                  <option value="vibrancy">{ts.vibrancy}</option>
                </select>
              </Row>
              <SuggestedNumber
                label={ts.chromeOpacity}
                unit="%"
                min={0}
                max={100}
                fallback={72}
                value={draft.window.chromeOpacity}
                onChange={(v) => patch({ window: { ...draft.window, chromeOpacity: v } })}
              />
              <SuggestedNumber
                label={ts.chromeBlur}
                unit="px"
                min={0}
                max={60}
                fallback={20}
                value={draft.window.chromeBlur}
                onChange={(v) => patch({ window: { ...draft.window, chromeBlur: v } })}
              />
              <Row label={ts.chromeMaterial} hint={ts.chromeMaterialHint}>
                <select
                  value={draft.window.chromeMaterial ?? ''}
                  onChange={(e) =>
                    patch({ window: { ...draft.window, chromeMaterial: (e.target.value || null) as DraftWindow['chromeMaterial'] } })
                  }
                  className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                  aria-label={ts.suggestedChromeMaterial}
                >
                  <option value="">{ts.notSet}</option>
                  {MATERIAL_KINDS.filter((k) => k.kind !== 'theme').map((k) => (
                    <option key={k.kind} value={k.kind}>
                      {k.label}
                    </option>
                  ))}
                </select>
              </Row>
            </Group>

            <Group title={ts.terminalSuggested}>
              <p className="mb-2 text-xs leading-snug text-faint">{ts.terminalHint}</p>
              <Row label={ts.cursorStyle}>
                <select
                  value={draft.terminal.cursorStyle ?? ''}
                  onChange={(e) =>
                    patch({ terminal: { ...draft.terminal, cursorStyle: (e.target.value || null) as DraftTerminal['cursorStyle'] } })
                  }
                  className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                  aria-label={ts.cursorStyle}
                >
                  <option value="">{ts.notSet}</option>
                  {(['bar', 'block', 'underline'] as const).map((k) => (
                    <option key={k} value={k}>
                      {ts.cursorStyles[k]}
                    </option>
                  ))}
                </select>
              </Row>
              <Row label={ts.cursorBlink}>
                <select
                  value={draft.terminal.cursorBlink === null ? '' : draft.terminal.cursorBlink ? 'on' : 'off'}
                  onChange={(e) =>
                    patch({ terminal: { ...draft.terminal, cursorBlink: e.target.value === '' ? null : e.target.value === 'on' } })
                  }
                  className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                  aria-label={ts.cursorBlink}
                >
                  <option value="">{ts.notSet}</option>
                  <option value="on">{ts.blinkOn}</option>
                  <option value="off">{ts.blinkOff}</option>
                </select>
              </Row>
              <Row label={ts.cursorInactive}>
                <select
                  value={draft.terminal.cursorInactiveStyle ?? ''}
                  onChange={(e) =>
                    patch({
                      terminal: { ...draft.terminal, cursorInactiveStyle: (e.target.value || null) as DraftTerminal['cursorInactiveStyle'] },
                    })
                  }
                  className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                  aria-label={ts.cursorInactive}
                >
                  <option value="">{ts.notSet}</option>
                  {(['outline', 'none', 'bar', 'block', 'underline'] as const).map((k) => (
                    <option key={k} value={k}>
                      {ts.inactiveStyles[k]}
                    </option>
                  ))}
                </select>
              </Row>
              <SuggestedNumber
                label={ts.padding}
                unit="px"
                min={0}
                max={48}
                fallback={8}
                value={draft.terminal.padding}
                onChange={(v) => patch({ terminal: { ...draft.terminal, padding: v } })}
              />
            </Group>

            <Group title={ts.tabsSuggested}>
              <p className="mb-2 text-xs leading-snug text-faint">
                {ts.tabsHint}
              </p>
              {TAB_SURFACES.map((sf) => {
                const sug = draft.tabs[sf.id] ?? null;
                const m = sug
                  ? readMaterial(
                      { kind: sug.material, color: sug.color ?? null, opacity: sug.opacity ?? undefined, blur: sug.blur ?? undefined },
                      { opacity: sf.defaultOpacity }
                    )
                  : null;
                const set = (next: ReturnType<typeof readMaterial> | null) =>
                  patch({
                    tabs: {
                      ...draft.tabs,
                      [sf.id]: next ? { material: next.kind, color: next.color, opacity: next.opacity, blur: next.blur } : null,
                    },
                  });
                return (
                  <div key={sf.id} className="border-t border-border/50 first-of-type:border-t-0">
                    <Row label={sf.label} hint={sf.hint}>
                      <select
                        value={m?.kind ?? ''}
                        onChange={(e) =>
                          set(e.target.value ? readMaterial({ ...(m ?? {}), kind: e.target.value as MaterialKind }, { opacity: sf.defaultOpacity }) : null)
                        }
                        className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                        aria-label={ts.suggestedMaterialFor(sf.label)}
                      >
                        <option value="">{ts.notSet}</option>
                        {MATERIAL_KINDS.map((k) => (
                          <option key={k.kind} value={k.kind}>
                            {k.label}
                          </option>
                        ))}
                      </select>
                    </Row>
                    {m && m.kind !== 'theme' && (
                      <div className="pb-2 pl-2">
                        <MaterialPicker label={sf.label} value={m} onChange={set} hideKinds />
                      </div>
                    )}
                  </div>
                );
              })}
              <Row label={ts.tabColours} hint={ts.tabColoursHint}>
                <div className="flex max-w-56 flex-wrap items-center justify-end gap-1">
                  {(draft.tabs.palette ?? []).map((c, i) => (
                    <button
                      key={`${c}-${i}`}
                      type="button"
                      onClick={() => patch({ tabs: { ...draft.tabs, palette: (draft.tabs.palette ?? []).filter((_, j) => j !== i) } })}
                      className="size-5 rounded-full border border-border"
                      style={{ backgroundColor: c }}
                      title={ts.clickToRemove(c)}
                      aria-label={ts.removeColour(c)}
                    />
                  ))}
                  <AddColor onAdd={(hex) => patch({ tabs: { ...draft.tabs, palette: [...(draft.tabs.palette ?? []), hex] } })} />
                </div>
              </Row>
            </Group>

            <Group title={ts.agentViewSuggested}>
              <p className="mb-2 text-xs leading-snug text-faint">
                {ts.agentViewHint}
              </p>
              {SURFACES.map((sf) => {
                const sug = draft.agentView[sf.id] ?? null;
                const m = sug
                  ? readMaterial(
                      { kind: sug.material, color: sug.color ?? null, opacity: sug.opacity ?? undefined, blur: sug.blur ?? undefined },
                      { opacity: sf.defaultOpacity }
                    )
                  : null;
                const set = (next: ReturnType<typeof readMaterial> | null) =>
                  patch({
                    agentView: {
                      ...draft.agentView,
                      [sf.id]: next
                        ? { material: next.kind, color: next.color, opacity: next.opacity, blur: next.blur }
                        : null,
                    },
                  });
                return (
                  <div key={sf.id} className="border-t border-border/50 first-of-type:border-t-0">
                    <Row label={sf.label} hint={sf.hint}>
                      <select
                        value={m?.kind ?? ''}
                        onChange={(e) =>
                          set(e.target.value ? readMaterial({ ...(m ?? {}), kind: e.target.value as MaterialKind }, { opacity: sf.defaultOpacity }) : null)
                        }
                        className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                        aria-label={ts.suggestedMaterialFor(sf.label)}
                      >
                        <option value="">{ts.notSet}</option>
                        {MATERIAL_KINDS.map((k) => (
                          <option key={k.kind} value={k.kind}>
                            {k.label}
                          </option>
                        ))}
                      </select>
                    </Row>
                    {m && m.kind !== 'theme' && (
                      <div className="pb-2 pl-2">
                        <MaterialPicker label={sf.label} value={m} onChange={set} hideKinds />
                      </div>
                    )}
                  </div>
                );
              })}
            </Group>

            <Group title={ts.lightOrDark}>
              <p className="mb-2 text-xs leading-snug text-faint">
                {ts.lightOrDarkHint.before}
                <em>{ts.lightOrDarkHint.not}</em>
                {ts.lightOrDarkHint.after}
              </p>
              <div className="flex items-center gap-2">
                <Segmented
                  size="sm"
                  value={draft.detailsAuto ? 'auto' : draft.details}
                  onChange={(v) =>
                    v === 'auto'
                      ? patch({ detailsAuto: true })
                      : patch({ detailsAuto: false, details: v as 'darker' | 'lighter' })
                  }
                  options={[
                    { value: 'auto', label: ts.fromBackground },
                    { value: 'darker', label: ts.dark },
                    { value: 'lighter', label: ts.light },
                  ]}
                />
                <span className="text-xs text-faint">
                  {draft.detailsAuto ? ts.derived(ts.details[resolvedDetails(draft)]) : ts.setByHand}
                </span>
              </div>
            </Group>

            <Group title={ts.wallpaper}>
              {draft.image ? (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="size-10 shrink-0 rounded-sm border border-border bg-cover bg-center"
                      style={{ backgroundImage: `url("${draft.image.url}")` }}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint">{draft.image.path}</span>
                    <Button variant="ghost" size="xs" onClick={() => patch({ image: null })}>
                      {t.common.remove}
                    </Button>
                  </div>
                  <Row label={ts.opacityValue(draft.image.opacity)}>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={draft.image.opacity}
                      onChange={(e) => patch({ image: { ...draft.image!, opacity: Number(e.target.value) } })}
                      className="w-40"
                      aria-label={ts.wallpaperOpacity}
                    />
                  </Row>
                  <Row label={ts.blurValue(draft.image.blur)}>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={draft.image.blur}
                      onChange={(e) => patch({ image: { ...draft.image!, blur: Number(e.target.value) } })}
                      className="w-40"
                      aria-label={ts.wallpaperBlur}
                    />
                  </Row>
                  <Row label={ts.fit}>
                    <select
                      value={draft.image.fit}
                      onChange={(e) => patch({ image: { ...draft.image!, fit: e.target.value as TerminalThemeImageFit } })}
                      className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                      aria-label={ts.wallpaperFit}
                    >
                      <option value="cover">{ts.fits.cover}</option>
                      <option value="contain">{ts.fits.contain}</option>
                      <option value="stretch">{ts.fits.stretch}</option>
                      <option value="fit-width">{ts.fits.fitWidth}</option>
                      <option value="fit-height">{ts.fits.fitHeight}</option>
                      <option value="tile">{ts.fits.tile}</option>
                      <option value="center">{ts.fits.center}</option>
                    </select>
                  </Row>
                  <SuggestedNumber
                    label={ts.dimming}
                    unit="%"
                    min={0}
                    max={90}
                    fallback={20}
                    value={draft.image.dim}
                    onChange={(v) => patch({ image: { ...draft.image!, dim: v } })}
                  />
                  <SuggestedNumber
                    label={ts.imageSize}
                    unit="%"
                    min={5}
                    max={400}
                    fallback={100}
                    value={draft.image.scale}
                    onChange={(v) => patch({ image: { ...draft.image!, scale: v } })}
                  />
                  <Row label={ts.area}>
                    <select
                      value={draft.image.area ?? ''}
                      onChange={(e) => patch({ image: { ...draft.image!, area: (e.target.value || null) as 'window' | 'content' | null } })}
                      className="h-7 w-40 rounded-sm border border-border bg-background/60 px-2 text-xs text-foreground"
                      aria-label={ts.area}
                    >
                      <option value="">{ts.notSet}</option>
                      <option value="window">{ts.areas.window}</option>
                      <option value="content">{ts.areas.content}</option>
                    </select>
                  </Row>
                </div>
              ) : (
                <Button variant="outline" size="xs" onClick={() => void chooseImage()} disabled={busy}>
                  <ImageIcon />
                  {ts.choosePicture}
                </Button>
              )}
              <div className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-3">
                <span className="eyebrow">{ts.video}</span>
                <p className="text-xs leading-snug text-faint">{ts.videoHint}</p>
                {draft.video && (draft.video.path || draft.video.youtube) ? (
                  <div className="flex items-center gap-2">
                    <Film className="size-4 shrink-0 text-faint" />
                    <span className="min-w-0 flex-1 truncate font-mono text-xs text-faint">
                      {draft.video.youtube ? ts.videoYoutube(draft.video.youtube) : ts.videoFile(draft.video.path ?? '')}
                    </span>
                    <Button variant="ghost" size="xs" onClick={() => patch({ video: null })} title={ts.removeVideo}>
                      {t.common.remove}
                    </Button>
                  </div>
                ) : null}
                <div className="flex flex-wrap items-center gap-2">
                  <Button variant="outline" size="xs" onClick={() => void chooseVideo()} disabled={busy}>
                    <Film />
                    {ts.chooseVideo}
                  </Button>
                  <Input
                    value={youtube}
                    onChange={(e) => setYoutube(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void applyYoutube();
                    }}
                    placeholder={ts.youtubePlaceholder}
                    aria-label={ts.youtubeLink}
                    className="h-7 min-w-0 flex-1 text-xs"
                  />
                  <Button variant="outline" size="xs" onClick={() => void applyYoutube()} disabled={busy || !youtube.trim()}>
                    {ts.useYoutube}
                  </Button>
                </div>
              </div>
            </Group>

            <Group title={ts.terminalColours}>
              <div className="grid grid-cols-[auto_1fr_1fr] items-center gap-x-3 gap-y-1">
                <span />
                <span className="eyebrow">{ts.normal}</span>
                <span className="eyebrow">{ts.bright}</span>
                {ANSI_ORDER.map((name) => (
                  <div key={name} className="contents">
                    <span className="text-xs capitalize text-muted-foreground">{ts.ansi[name]}</span>
                    {(['normal', 'bright'] as const).map((set) => {
                      const w = warningFor(`${set}.${name}`);
                      return (
                        <div key={set} className="flex items-center gap-1">
                          <ColorField
                            value={draft[set][name]}
                            onChange={(v) => setAnsi(set, name, v)}
                            swatches={swatches}
                            className="w-full"
                            aria-label={ts.ansiLabel(set === 'normal' ? ts.normal : ts.bright, ts.ansi[name])}
                          />
                          {w && <AlertTriangle className="size-3 shrink-0 text-warning" aria-label={w.message} />}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </Group>
          </div>

          {/* ---- the preview and what is wrong with it ---- */}
          <div className="flex min-h-0 flex-col gap-3">
            <Preview draft={draft} />
            <div className="max-h-[30%] shrink-0 overflow-y-auto rounded-md border border-border bg-card p-3">
              <h3 className="eyebrow mb-1.5">{ts.legibility}</h3>
              {warnings.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {ts.allClear}
                </p>
              ) : (
                <ul className="flex flex-col gap-1">
                  {warnings.map((w) => (
                    <li key={w.field} className="flex items-start gap-1.5 text-xs leading-snug">
                      <AlertTriangle
                        className={cn('mt-0.5 size-3 shrink-0', w.severity === 'error' ? 'text-destructive' : 'text-warning')}
                      />
                      <span>
                        <span className="font-mono text-xs">{w.field}</span> — {w.message}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-xs text-faint">
                {ts.contrastRule}
                {draft.image && ts.wallpaperMargin}
              </p>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

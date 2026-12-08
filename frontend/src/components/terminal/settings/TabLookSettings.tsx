/**
 * Settings > Tabs > Tab look: what the current tab and the others are made of
 * (`tabSurfaces.ts` over `lib/materials.ts`), and the colours a tab can take.
 * The theme can suggest both (`cortx.tabs`); "Theme's suggestions" applies
 * them and locks what they set, "My settings" uses yours — as for the window
 * and the agent view.
 */
import { useEffect, useRef, useState } from 'react';
import { Plus, X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { MaterialPicker, MaterialPreview } from '@/components/settings/MaterialPicker';
import { Interleave, SectionNote } from '@/components/settings/SettingsPrimitives';
import { msg, useT } from '@/i18n';
import { describeMaterial, readMaterial, type Material } from '@/lib/materials';
import { TAB_COLORS } from '@/lib/theme';
import { useCurrentTerminalTheme } from '@/stores/terminalThemeStore';
import type { TerminalConfig } from '@/types';
import { effectiveSurface, followsThemeSurfaces, surfaceMaterial, surfacePatch, suggestedMaterial } from '../agent-view/surfaces';
import { TAB_SURFACES, TABS_LOOK_KEY, tabPalette } from '../tabSurfaces';
import { Group, MarkedLabel, ResetSetting, SettingField } from './controls';
import { LookChoice } from './LookChoice';
import { lookChanges } from './lookChanges';
import type { TerminalSettingKey } from './terminalDefaults';
import { useTerminalSettings } from './useTerminalSettings';
import { saveThemeSuggestions } from './themeSuggestions';
import type { TabSurfaceId } from '../tabSurfaces';

function words(m: Material): string {
  if (m.kind === 'theme') return msg().settings.terminal.tabLook.default;
  const w = describeMaterial(m);
  return m.color && m.kind !== 'clear' ? `${w}, ${m.color}` : w;
}

/** A + that adds a colour picked with the system's picker (on its `change`). */
function AddColor({ onAdd }: { onAdd: (hex: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const tl = useT().settings.terminal.tabLook;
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
  return (
    <label
      className="grid size-5 cursor-pointer place-items-center rounded-full border border-dashed border-border-strong text-faint hover:text-foreground"
      title={tl.addColour}
    >
      <Plus className="size-3" />
      <input ref={ref} type="color" className="sr-only" defaultValue="#0d9488" aria-label={tl.addTabColour} />
    </label>
  );
}

interface TabsDraft {
  key: string;
  surfaces: Record<TabSurfaceId, Material>;
  palette: string[];
}

export function TabLookSettings() {
  const { terminal, patch } = useTerminalSettings();
  const tl = useT().settings.terminal.tabLook;
  const off = !terminal;
  const cfg = terminal as unknown as Record<string, unknown> | null;
  const theme = useCurrentTerminalTheme();
  const suggestions = theme?.cortx?.tabs ?? null;
  const follows = followsThemeSurfaces(cfg, TABS_LOOK_KEY);
  const themePalette = suggestions?.palette ?? null;
  const { colors, fromTheme, custom } = tabPalette(cfg, themePalette, TAB_COLORS);
  const suggested = TAB_SURFACES.filter((s) => suggestedMaterial(suggestions, s));
  const themeName = theme?.name ?? tl.thisTheme;
  const suggestsAnything = suggested.length > 0 || (themePalette?.length ?? 0) > 0;

  // Editing the theme's tab suggestions (from "Theme's suggestions" only):
  // a draft, written into the theme's file on Save.
  const [draft, setDraft] = useState<TabsDraft | null>(null);
  const editing = follows && !!draft && draft.key === theme?.key;

  const asLook = (toTheme: boolean) => ({ ...cfg, [TABS_LOOK_KEY]: toTheme ? 'theme' : 'settings' });
  const removeCustom = (c: string) => patch({ tabCustomColors: custom.filter((x) => x !== c) });

  return (
    <Group group="tabLook">
      <SettingField
        k="themeTabsLook"
        label={tl.label}
        hint={
          suggestsAnything
            ? `${tl.suggests(
                themeName,
                [
                  suggested.length > 0 ? tl.suggestsLook(suggested.map((s) => s.label.toLowerCase()).join(tl.and)) : null,
                  themePalette?.length ? tl.suggestsColours(themePalette.length) : null,
                ]
                  .filter(Boolean)
                  .join(tl.and)
              )} ${follows ? tl.applied : tl.notApplied}`
            : tl.suggestsNothing(themeName)
        }
      >
        <LookChoice
          what={tl.whatTabs}
          follows={follows}
          disabled={off}
          onFollow={(v) => patch({ themeTabsLook: v ? 'theme' : 'settings' })}
          switchChanges={(toTheme) =>
            lookChanges([
              ...TAB_SURFACES.map((s) => ({
                label: s.label,
                from: words(effectiveSurface(cfg, s, suggestions, TABS_LOOK_KEY).material),
                to: words(effectiveSurface(asLook(toTheme), s, suggestions, TABS_LOOK_KEY).material),
              })),
              {
                label: tl.tabColours,
                from: tabPalette(cfg, themePalette, TAB_COLORS).fromTheme ? tl.themes : tl.cortx,
                to: tabPalette(asLook(toTheme), themePalette, TAB_COLORS).fromTheme ? tl.themes : tl.cortx,
              },
            ])
          }
          adopt={
            suggested.length > 0 && !follows
              ? {
                  changes: () =>
                    lookChanges(
                      suggested.map((s) => ({
                        label: s.label,
                        from: words(surfaceMaterial(cfg, s)),
                        to: words(suggestedMaterial(suggestions, s)!),
                      }))
                    ),
                  run: () => {
                    const undo = Object.fromEntries(
                      TAB_SURFACES.flatMap((s) => [s.materialKey, s.colorKey, s.opacityKey, s.blurKey]).map((k) => [k, cfg?.[k] ?? undefined])
                    ) as Partial<TerminalConfig>;
                    const change: Record<string, unknown> = {};
                    for (const s of suggested) Object.assign(change, surfacePatch(s, suggestedMaterial(suggestions, s)!));
                    patch(change as Partial<TerminalConfig>);
                    toast.success(tl.adopted, {
                      action: { label: tl.undo, onClick: () => patch(undo) },
                    });
                  },
                }
              : null
          }
          suggestions={
            theme
              ? {
                  theme: theme.name,
                  editing,
                  start: () =>
                    setDraft({
                      key: theme.key,
                      surfaces: Object.fromEntries(
                        TAB_SURFACES.map((sf) => [sf.id, suggestedMaterial(suggestions, sf) ?? readMaterial({ kind: 'theme' }, { opacity: sf.defaultOpacity })])
                      ) as Record<TabSurfaceId, Material>,
                      palette: [...(themePalette ?? [])],
                    }),
                  cancel: () => setDraft(null),
                  changes: () =>
                    draft
                      ? lookChanges([
                          ...TAB_SURFACES.map((sf) => {
                            const sug = suggestedMaterial(suggestions, sf);
                            const next = draft.surfaces[sf.id];
                            return {
                              label: sf.label,
                              from: sug && sug.kind !== 'theme' ? words(sug) : tl.notSuggested,
                              to: next.kind === 'theme' ? tl.notSuggested : words(next),
                            };
                          }),
                          {
                            label: tl.tabColours,
                            from: themePalette?.length ? themePalette.join(' ') : tl.cortx,
                            to: draft.palette.length ? draft.palette.join(' ') : tl.cortx,
                          },
                        ])
                      : [],
                  save: async () => {
                    if (!draft) return;
                    const d = draft;
                    const surface = (m: Material) =>
                      m.kind === 'theme' ? null : { material: m.kind, color: m.color, opacity: m.opacity, blur: m.blur };
                    await saveThemeSuggestions(theme.key, (t) => ({
                      ...t,
                      cortx: {
                        ...(t.cortx ?? {}),
                        tabs: { current: surface(d.surfaces.current), other: surface(d.surfaces.other), palette: d.palette },
                      },
                    }));
                    setDraft(null);
                  },
                }
              : null
          }
        />
      </SettingField>

      <div className="grid gap-3 px-1 py-2 lg:grid-cols-2">
        {TAB_SURFACES.map((s) => {
          const applied = effectiveSurface(cfg, s, suggestions, TABS_LOOK_KEY);
          const material = editing && draft ? draft.surfaces[s.id] : applied.material;
          const from = editing ? 'editing' : applied.from;
          const keys = [s.materialKey, s.colorKey, s.opacityKey, s.blurKey] as TerminalSettingKey[];
          return (
            <div key={s.id} className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="mb-2.5 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-medium">
                    {from === 'editing' ? (
                      <>
                        <span className="whitespace-nowrap">{s.label}</span>
                        <span className="shrink-0 rounded-full bg-st-progress/15 px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-st-progress">
                          {tl.editing}
                        </span>
                      </>
                    ) : from === 'theme' ? (
                      <>
                        <span className="whitespace-nowrap">{s.label}</span>
                        <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-accent-text">
                          {tl.fromTheme}
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="whitespace-nowrap">
                          <MarkedLabel k={keys}>{s.label}</MarkedLabel>
                        </span>
                        <ResetSetting k={keys} />
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{s.hint}</p>
                  <p className="mt-1 text-[11px] text-faint">
                    {material.kind === 'theme' ? tl.cortxDefault(s.themeLook) : words(material)}
                  </p>
                </div>
                <MaterialPreview material={material} base={s.token} />
              </div>
              <MaterialPicker
                label={s.label}
                value={material}
                onChange={(m) =>
                  editing
                    ? setDraft((d) => (d ? { ...d, surfaces: { ...d.surfaces, [s.id]: m } } : d))
                    : patch(surfacePatch(s, m) as Partial<TerminalConfig>)
                }
                disabled={off || from === 'theme'}
              />
            </div>
          );
        })}
      </div>

      <SettingField
        k="tabCustomColors"
        label={tl.tabColours}
        wide
        hint={tl.paletteHint(fromTheme ? tl.themePalette(themeName) : tl.cortxPalette)}
      >
        {editing && draft ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-xs text-st-progress">{tl.editingPalette}</span>
            {draft.palette.map((c, i) => (
              <button
                key={`${c}-${i}`}
                type="button"
                onClick={() => setDraft((d) => (d ? { ...d, palette: d.palette.filter((_, j) => j !== i) } : d))}
                className="size-5 rounded-full border border-border"
                style={{ backgroundColor: c }}
                title={tl.clickToRemove(c)}
                aria-label={tl.remove(c)}
              />
            ))}
            <AddColor onAdd={(hex) => setDraft((d) => (d ? { ...d, palette: [...d.palette, hex] } : d))} />
            {draft.palette.length === 0 && <span className="text-xs text-faint">{tl.emptyPalette}</span>}
          </div>
        ) : (
        <div className="flex flex-wrap items-center gap-1.5">
          {colors.map((c) => {
            const mine = custom.includes(c.value);
            return (
              <span key={c.value} className="group/sw relative">
                <span
                  className="block size-5 rounded-full border border-border"
                  style={{ backgroundColor: c.value }}
                  title={mine ? tl.yours(c.value) : c.name}
                />
                {mine && (
                  <button
                    type="button"
                    onClick={() => removeCustom(c.value)}
                    className="absolute -top-1 -right-1 hidden size-3.5 place-items-center rounded-full bg-popover text-foreground shadow-sm group-hover/sw:grid"
                    title={tl.removeColour}
                    aria-label={tl.remove(c.value)}
                  >
                    <X className="size-2.5" />
                  </button>
                )}
              </span>
            );
          })}
          {custom.length > 0 && (
            <Button variant="ghost" size="xs" onClick={() => patch({ tabCustomColors: [] })} disabled={off}>
              {tl.removeYours}
            </Button>
          )}
        </div>
        )}
      </SettingField>
      <SectionNote>
        <Interleave parts={tl.note} nodes={[<code key="a">cortx.tabs.palette</code>]} />
      </SectionNote>
    </Group>
  );
}

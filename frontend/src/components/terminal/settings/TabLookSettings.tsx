/**
 * Settings > Tabs > Tab look: what the current tab and the others are made of
 * (`tabSurfaces.ts` over `lib/materials.ts`), and the colours a tab can take.
 * The theme can suggest both (`cortx.tabs`); "Theme's suggestions" applies
 * them and locks what they set, "My settings" uses yours — as for the window
 * and the agent view.
 */
import { X } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { MaterialPicker, MaterialPreview } from '@/components/settings/MaterialPicker';
import { SectionNote } from '@/components/settings/SettingsPrimitives';
import { describeMaterial, type Material } from '@/lib/materials';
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

function words(m: Material): string {
  if (m.kind === 'theme') return 'Default';
  const w = describeMaterial(m);
  return m.color && m.kind !== 'clear' ? `${w}, ${m.color}` : w;
}

export function TabLookSettings() {
  const { terminal, patch } = useTerminalSettings();
  const off = !terminal;
  const cfg = terminal as unknown as Record<string, unknown> | null;
  const theme = useCurrentTerminalTheme();
  const suggestions = theme?.cortx?.tabs ?? null;
  const follows = followsThemeSurfaces(cfg, TABS_LOOK_KEY);
  const themePalette = suggestions?.palette ?? null;
  const { colors, fromTheme, custom } = tabPalette(cfg, themePalette, TAB_COLORS);
  const suggested = TAB_SURFACES.filter((s) => suggestedMaterial(suggestions, s));
  const themeName = theme?.name ?? 'This theme';
  const suggestsAnything = suggested.length > 0 || (themePalette?.length ?? 0) > 0;

  const asLook = (toTheme: boolean) => ({ ...cfg, [TABS_LOOK_KEY]: toTheme ? 'theme' : 'settings' });
  const removeCustom = (c: string) => patch({ tabCustomColors: custom.filter((x) => x !== c) });

  return (
    <Group group="tabLook">
      <SettingField
        k="themeTabsLook"
        label="Tabs look"
        hint={
          suggestsAnything
            ? `${themeName} suggests ${[
                suggested.length > 0 ? `a look for ${suggested.map((s) => s.label.toLowerCase()).join(' and ')}` : null,
                themePalette?.length ? `${themePalette.length} tab colours` : null,
              ]
                .filter(Boolean)
                .join(' and ')}. ${follows ? 'Applied, and locked below; choose My settings to set them yourself.' : 'Not applied: your settings below.'}`
            : `${themeName} suggests nothing for the tabs: your settings apply.`
        }
      >
        <LookChoice
          what="the tabs"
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
                label: 'Tab colours',
                from: tabPalette(cfg, themePalette, TAB_COLORS).fromTheme ? "The theme's" : "CortX's",
                to: tabPalette(asLook(toTheme), themePalette, TAB_COLORS).fromTheme ? "The theme's" : "CortX's",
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
                    toast.success("The theme's tab suggestions copied into your settings", {
                      action: { label: 'Undo', onClick: () => patch(undo) },
                    });
                  },
                }
              : null
          }
        />
      </SettingField>

      <div className="grid gap-3 px-1 py-2 lg:grid-cols-2">
        {TAB_SURFACES.map((s) => {
          const { material, from } = effectiveSurface(cfg, s, suggestions, TABS_LOOK_KEY);
          const keys = [s.materialKey, s.colorKey, s.opacityKey, s.blurKey] as TerminalSettingKey[];
          return (
            <div key={s.id} className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="mb-2.5 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-medium">
                    {from === 'theme' ? (
                      <>
                        <span className="whitespace-nowrap">{s.label}</span>
                        <span className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-accent-text">
                          from the theme · locked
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
                    {material.kind === 'theme' ? `CortX's default: ${s.themeLook}.` : words(material)}
                  </p>
                </div>
                <MaterialPreview material={material} base={s.token} />
              </div>
              <MaterialPicker
                label={s.label}
                value={material}
                onChange={(m) => patch(surfacePatch(s, m) as Partial<TerminalConfig>)}
                disabled={off || from === 'theme'}
              />
            </div>
          );
        })}
      </div>

      <SettingField
        k="tabCustomColors"
        label="Tab colours"
        wide
        hint={`What a tab's menu offers (right-click a tab › Colour): ${
          fromTheme ? `${themeName}'s palette` : "CortX's palette"
        }, then the colours you added there with +.`}
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {colors.map((c) => {
            const mine = custom.includes(c.value);
            return (
              <span key={c.value} className="group/sw relative">
                <span
                  className="block size-5 rounded-full border border-border"
                  style={{ backgroundColor: c.value }}
                  title={mine ? `${c.value} (yours)` : c.name}
                />
                {mine && (
                  <button
                    type="button"
                    onClick={() => removeCustom(c.value)}
                    className="absolute -top-1 -right-1 hidden size-3.5 place-items-center rounded-full bg-popover text-foreground shadow-sm group-hover/sw:grid"
                    title="Remove this colour"
                    aria-label={`Remove ${c.value}`}
                  >
                    <X className="size-2.5" />
                  </button>
                )}
              </span>
            );
          })}
          {custom.length > 0 && (
            <Button variant="ghost" size="xs" onClick={() => patch({ tabCustomColors: [] })} disabled={off}>
              Remove yours
            </Button>
          )}
        </div>
      </SettingField>
      <SectionNote>
        A tab you coloured keeps its colour, whatever the materials. A theme sets its palette under{' '}
        <code>cortx.tabs.palette</code> (Theme Studio › Tabs).
      </SectionNote>
    </Group>
  );
}

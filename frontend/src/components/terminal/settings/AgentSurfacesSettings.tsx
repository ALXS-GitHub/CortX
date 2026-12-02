/**
 * Settings > Agents > Agent view surfaces: what each part of the conversation
 * is made of (`agent-view/surfaces.ts` over `lib/materials.ts`).
 *
 * First the choice between the theme's suggestions and your settings —
 * separate from the window's — with what the theme suggests in words; then
 * one card per surface: its name, what it is, a preview, where its look comes
 * from, and the material control.
 */
import { useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { MaterialPicker, MaterialPreview } from '@/components/settings/MaterialPicker';
import { SectionNote } from '@/components/settings/SettingsPrimitives';
import { describeMaterial, readMaterial, type Material } from '@/lib/materials';
import { useCurrentTerminalTheme } from '@/stores/terminalThemeStore';
import type { TerminalConfig } from '@/types';
import {
  adoptSurfaces,
  effectiveSurface,
  followsThemeSurfaces,
  LEGACY_BLUR_KEY,
  materializeSurfaces,
  suggestedMaterial,
  surfaceMaterial,
  surfacePatch,
  SURFACES,
  type SurfaceDef,
  type SurfaceId,
} from '../agent-view/surfaces';
import { Group, MarkedLabel, ResetSetting, SettingField } from './controls';
import type { TerminalSettingKey } from './terminalDefaults';
import { useTerminalSettings } from './useTerminalSettings';
import { LookChoice } from './LookChoice';
import { lookChanges } from './lookChanges';
import { saveThemeSuggestions } from './themeSuggestions';

/** About how each surface looks as the theme draws it, for its preview. */
const THEME_LOOK: Record<string, Material> = {
  bubble: readMaterial({ kind: 'solid' }),
  code: readMaterial({ kind: 'solid' }),
  table: readMaterial({ kind: 'solid' }),
  card: readMaterial({ kind: 'tint', opacity: 75 }),
  composer: readMaterial({ kind: 'solid' }),
  panel: readMaterial({ kind: 'blur', opacity: 40, blur: 4 }),
};

/** A material in a word or three, its colour included ("Blurred, 70 %, 12 px, #1d1f24"). */
function surfaceWords(m: Material): string {
  const words = describeMaterial(m);
  return m.color && m.kind !== 'theme' && m.kind !== 'clear' ? `${words}, ${m.color}` : words;
}

function keysOf(s: SurfaceDef): TerminalSettingKey[] {
  return [s.materialKey, s.colorKey, s.opacityKey, s.blurKey] as TerminalSettingKey[];
}

export function AgentSurfacesSettings() {
  const { terminal, patch } = useTerminalSettings();
  const off = !terminal;
  const cfg = terminal as unknown as Record<string, unknown> | null;
  const theme = useCurrentTerminalTheme();
  const suggestions = theme?.cortx?.agentView ?? null;
  const follows = followsThemeSurfaces(cfg);
  const suggested = SURFACES.flatMap((s) => {
    const m = suggestedMaterial(suggestions, s);
    return m ? [{ s, m }] : [];
  });
  const themeName = theme?.name ?? 'This theme';
  // Editing the theme's suggestions (from "Theme's suggestions" only): a
  // draft for every surface, written into the theme's file on Save.
  const [draft, setDraft] = useState<{ key: string; surfaces: Record<SurfaceId, Material> } | null>(null);
  const editing = follows && !!draft && draft.key === theme?.key;

  /**
   * A surface you change. Only ever one of yours: a surface the theme styles
   * is locked while its suggestions apply (nothing switches, nothing of
   * yours is overwritten behind your back).
   */
  const setSurface = (s: SurfaceDef, m: Material) => {
    patch({ ...materializeSurfaces(cfg), ...surfacePatch(s, m) } as Partial<TerminalConfig>);
  };

  /** Every surface's settings as they are, to undo a bulk change. */
  const snapshot = (): Partial<TerminalConfig> =>
    Object.fromEntries(
      [LEGACY_BLUR_KEY, 'themeAgentViewLook', ...SURFACES.flatMap((s) => keysOf(s))].map((k) => [k, cfg?.[k] ?? undefined])
    ) as Partial<TerminalConfig>;
  const withUndo = (change: Partial<TerminalConfig>, message: string) => {
    const undo = snapshot();
    patch(change);
    toast.success(message, { action: { label: 'Undo', onClick: () => patch(undo) } });
  };
  /** Every surface back to CortX's default look (the theme's colours, nothing set). */
  const resetAll = () =>
    withUndo(
      Object.fromEntries([LEGACY_BLUR_KEY, ...SURFACES.flatMap((s) => keysOf(s))].map((k) => [k, undefined])) as Partial<TerminalConfig>,
      'Agent view surfaces back to the default look'
    );
  const anyOwn = SURFACES.some((s) => surfaceMaterial(cfg, s).kind !== 'theme');

  return (
    <Group group="agentViewColors">
      <SettingField
        k="themeAgentViewLook"
        label="Agent view look"
        hint={
          suggested.length > 0 ? (
            <>
              {themeName} suggests a look for{' '}
              {suggested.length === SURFACES.length ? 'every surface' : suggested.map(({ s }) => s.label.toLowerCase()).join(', ')}.{' '}
              {follows
                ? 'Applied, and locked while they are: those cards say “from the theme”. To change one, choose My settings — your own values are kept there.'
                : 'Not applied: your settings below. Use the theme\'s values copies them into yours.'}
            </>
          ) : (
            `${themeName} suggests nothing for the agent view: your settings apply. Separate from the window look.`
          )
        }
      >
        <LookChoice
          what="the agent view"
          follows={follows}
          disabled={off}
          onFollow={(v) => patch({ themeAgentViewLook: v ? 'theme' : 'settings' })}
          switchChanges={(toTheme) =>
            lookChanges(
              SURFACES.map((s) => ({
                label: s.label,
                from: surfaceWords(effectiveSurface(cfg, s, suggestions).material),
                to: surfaceWords(effectiveSurface({ ...cfg, themeAgentViewLook: toTheme ? 'theme' : 'settings' }, s, suggestions).material),
              }))
            )
          }
          adopt={
            suggested.length > 0 && !follows
              ? {
                  changes: () =>
                    lookChanges(
                      suggested.map(({ s, m }) => ({ label: s.label, from: surfaceWords(surfaceMaterial(cfg, s)), to: surfaceWords(m) }))
                    ),
                  run: () =>
                    withUndo(
                      adoptSurfaces({ ...cfg, themeAgentViewLook: 'theme' }, suggestions) as Partial<TerminalConfig>,
                      "The theme's suggestions copied into your settings"
                    ),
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
                        SURFACES.map((s) => [s.id, suggestedMaterial(suggestions, s) ?? readMaterial({ kind: 'theme' }, { opacity: s.defaultOpacity })])
                      ) as Record<SurfaceId, Material>,
                    }),
                  cancel: () => setDraft(null),
                  changes: () =>
                    draft
                      ? lookChanges(
                          SURFACES.map((s) => {
                            const sug = suggestedMaterial(suggestions, s);
                            const next = draft.surfaces[s.id];
                            return {
                              label: s.label,
                              from: sug && sug.kind !== 'theme' ? surfaceWords(sug) : 'Not suggested',
                              to: next.kind === 'theme' ? 'Not suggested' : surfaceWords(next),
                            };
                          })
                        )
                      : [],
                  save: async () => {
                    if (!draft) return;
                    const d = draft;
                    await saveThemeSuggestions(theme.key, (t) => {
                      const agentView = Object.fromEntries(
                        SURFACES.flatMap((s) => {
                          const m = d.surfaces[s.id];
                          return m.kind === 'theme' ? [] : [[s.id, { material: m.kind, color: m.color, opacity: m.opacity, blur: m.blur }]];
                        })
                      );
                      return { ...t, cortx: { ...(t.cortx ?? {}), agentView: Object.keys(agentView).length > 0 ? agentView : null } };
                    });
                    setDraft(null);
                  },
                }
              : null
          }
          extra={
            anyOwn && !follows ? (
              <Button variant="ghost" size="xs" onClick={resetAll} title="Every surface back to CortX's default look (undo in the toast)">
                All to default
              </Button>
            ) : null
          }
        />
      </SettingField>

      <div className="grid gap-3 px-1 py-2 lg:grid-cols-2">
        {SURFACES.map((s) => {
          const applied = effectiveSurface(cfg, s, suggestions);
          // Editing the theme's suggestions: every card shows and edits the draft.
          const material = editing && draft ? draft.surfaces[s.id] : applied.material;
          const from = editing ? 'editing' : applied.from;
          return (
            <div key={s.id} className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="mb-2.5 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-medium">
                    {/* Applied from the theme, your own values for it are not
                        used: their marker and reset would point at nothing
                        you can see, so the badge stands alone. */}
                    {from === 'editing' ? (
                      <>
                        <span className="whitespace-nowrap">{s.label}</span>
                        <span className="shrink-0 rounded-full bg-st-progress/15 px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-st-progress">
                          theme's suggestion · editing
                        </span>
                      </>
                    ) : from === 'theme' ? (
                      <>
                        <span className="whitespace-nowrap">{s.label}</span>
                        <span
                          className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-accent-text"
                          title="Suggested by the theme, and locked while Agent view look follows it. Choose My settings to set it yourself."
                        >
                          from the theme · locked
                        </span>
                      </>
                    ) : (
                      <>
                        <span className="whitespace-nowrap">
                          <MarkedLabel k={keysOf(s)}>{s.label}</MarkedLabel>
                        </span>
                        <ResetSetting k={keysOf(s)} />
                      </>
                    )}
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{s.hint}</p>
                  <p className="mt-1 text-[11px] text-faint">
                    {material.kind === 'theme' ? `CortX's default: ${s.themeLook}, in the theme's colours.` : describeMaterial(material)}
                  </p>
                </div>
                <MaterialPreview material={material} base={s.token} themeLook={THEME_LOOK[s.id]} />
              </div>
              <MaterialPicker
                label={s.label}
                value={material}
                onChange={(m) =>
                  editing ? setDraft((d) => (d ? { ...d, surfaces: { ...d.surfaces, [s.id]: m } } : d)) : setSurface(s, m)
                }
                disabled={off || from === 'theme'}
              />
            </div>
          );
        })}
      </div>

      <SectionNote>
        <strong>Tinted, Blurred, Frosted</strong> differ only where something is behind the surface — a wallpaper, a see-through window
        (Settings › Terminal › Window opacity), the conversation scrolling under the composer. Over a plain background a blur has nothing to
        blur: Blurred and Frosted then look like Tinted. Opacity always shows: it is how much of what is behind comes through.
      </SectionNote>
    </Group>
  );
}

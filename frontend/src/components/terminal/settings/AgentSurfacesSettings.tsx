/**
 * Settings > Agents > Agent view surfaces: what each part of the conversation
 * is made of (`agent-view/surfaces.ts` over `lib/materials.ts`).
 *
 * First the choice between the theme's suggestions and your settings —
 * separate from the window's — with what the theme suggests in words; then
 * one card per surface: its name, what it is, a preview, where its look comes
 * from, and the material control.
 */
import { Button } from '@/components/ui/button';
import { Segmented } from '@/components/ui/Segmented';
import { MaterialPicker, MaterialPreview } from '@/components/settings/MaterialPicker';
import { SectionNote } from '@/components/settings/SettingsPrimitives';
import { describeMaterial, readMaterial, type Material } from '@/lib/materials';
import { cn } from '@/lib/utils';
import { useCurrentTerminalTheme } from '@/stores/terminalThemeStore';
import type { TerminalConfig } from '@/types';
import {
  adoptSurfaces,
  effectiveSurface,
  followsThemeSurfaces,
  materializeSurfaces,
  suggestedMaterial,
  surfacePatch,
  SURFACES,
  type SurfaceDef,
} from '../agent-view/surfaces';
import { Group, MarkedLabel, ResetSetting, SettingField } from './controls';
import type { TerminalSettingKey } from './terminalDefaults';
import { useTerminalSettings } from './useTerminalSettings';

/** About how each surface looks as the theme draws it, for its preview. */
const THEME_LOOK: Record<string, Material> = {
  bubble: readMaterial({ kind: 'solid' }),
  code: readMaterial({ kind: 'solid' }),
  table: readMaterial({ kind: 'solid' }),
  card: readMaterial({ kind: 'tint', opacity: 75 }),
  composer: readMaterial({ kind: 'solid' }),
  panel: readMaterial({ kind: 'blur', opacity: 40, blur: 4 }),
};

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

  /**
   * A surface you change: yours from then on. While the theme's suggestions
   * applied to it, the others it suggested are kept, now as your settings.
   */
  const setSurface = (s: SurfaceDef, m: Material) => {
    const fromTheme = effectiveSurface(cfg, s, suggestions).from === 'theme';
    const base = fromTheme ? adoptSurfaces(cfg, suggestions) : materializeSurfaces(cfg);
    patch({ ...base, ...surfacePatch(s, m) } as Partial<TerminalConfig>);
  };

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
                ? 'Applied: those cards say “from the theme”. Change one and it becomes yours, the others kept.'
                : 'Not applied: your settings below.'}
            </>
          ) : (
            `${themeName} suggests nothing for the agent view: your settings apply. Separate from the window look.`
          )
        }
      >
        <div className={cn('flex flex-wrap items-center gap-2', off && 'pointer-events-none opacity-50')}>
          <Segmented<'theme' | 'settings'>
            size="sm"
            value={follows ? 'theme' : 'settings'}
            onChange={(v) => patch({ themeAgentViewLook: v })}
            options={[
              { value: 'theme', label: "Theme's suggestions" },
              { value: 'settings', label: 'My settings' },
            ]}
          />
          {suggested.length > 0 && !follows && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => patch(adoptSurfaces({ ...cfg, themeAgentViewLook: 'theme' }, suggestions) as Partial<TerminalConfig>)}
              title="Copy the theme's suggestions into your settings"
            >
              Use the theme's values
            </Button>
          )}
        </div>
      </SettingField>

      <div className="grid gap-3 px-1 py-2 lg:grid-cols-2">
        {SURFACES.map((s) => {
          const { material, from } = effectiveSurface(cfg, s, suggestions);
          return (
            <div key={s.id} className="rounded-lg border border-border bg-surface-subtle p-3">
              <div className="mb-2.5 flex items-start gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm font-medium">
                    {/* Applied from the theme, your own values for it are not
                        used: their marker and reset would point at nothing
                        you can see, so the badge stands alone. */}
                    {from === 'theme' ? (
                      <>
                        <span className="whitespace-nowrap">{s.label}</span>
                        <span
                          className="shrink-0 rounded-full bg-accent-soft px-1.5 py-px text-[10px] font-medium whitespace-nowrap text-accent-text"
                          title="The theme suggests this look and Agent view look follows the theme. Change it to make it yours."
                        >
                          from the theme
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
                    {material.kind === 'theme' ? `As the theme draws it: ${s.themeLook}.` : describeMaterial(material)}
                  </p>
                </div>
                <MaterialPreview material={material} base={s.token} themeLook={THEME_LOOK[s.id]} />
              </div>
              <MaterialPicker label={s.label} value={material} onChange={(m) => setSurface(s, m)} disabled={off} />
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

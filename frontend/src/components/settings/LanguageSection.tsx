/**
 * The app's language: the system's (French when the system is French, else
 * English), or one chosen. Written at once to `settings.language`; the app
 * store switches the locale as soon as it changes, so the page you are on
 * redraws in the new language. The CLI and the TUI stay in English.
 *
 * The language names are written in their own language ("English",
 * "Français"), whatever the current one is.
 */
import { Segmented } from '@/components/ui/Segmented';
import { useAppStore } from '@/stores/appStore';
import { LOCALES, resolveLocale, useT, type LanguageSetting } from '@/i18n';
import { Section, SettingRow } from './SettingsPrimitives';

export function LanguageSection({ id, title }: { id?: string; title?: string }) {
  const t = useT();
  const settings = useAppStore((s) => s.settings);
  const updateSettings = useAppStore((s) => s.updateSettings);
  const value: LanguageSetting = settings?.language ?? 'system';
  const systemName = LOCALES.find((l) => l.id === resolveLocale('system'))?.name ?? '';
  return (
    <Section id={id} title={title ?? t.settings.language.title}>
      <SettingRow label={t.settings.language.label} hint={t.settings.language.hint}>
        <Segmented<LanguageSetting>
          size="sm"
          value={value}
          onChange={(language) => {
            if (settings) void updateSettings({ ...settings, language });
          }}
          options={[
            { value: 'system', label: t.settings.language.system, title: t.settings.language.systemTitle(systemName) },
            ...LOCALES.map((l) => ({ value: l.id, label: l.name })),
          ]}
        />
      </SettingRow>
    </Section>
  );
}

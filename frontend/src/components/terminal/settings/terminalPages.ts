/**
 * The terminal settings as pages and cards (ticket #64).
 *
 * `terminalDefaults.ts` says which group every setting belongs to and which
 * page every group sits on; this file gives them their titles, descriptions
 * and search words, and turns them into the `SettingsPageDef`s both settings
 * surfaces navigate: the main window's Settings screen (where they sit under
 * "Terminal", plus Notifications and Agents) and the Terminal window's panel
 * (the same pages, nothing else).
 *
 * The search words of a card are its title, the labels of every setting in it
 * (from the messages, so a renamed setting is found under its new name with
 * nothing to update here) and the extra words of its group. The texts live in
 * the `settings` messages (`i18n/<lang>/settings.ts`), so every page is built
 * from them: the titles and the search follow the language.
 */
import { SquareTerminal } from 'lucide-react';
import type { SettingsNavParent, SettingsPageDef, SettingsSectionDef } from '@/components/settings/settingsNav';
import type { Messages } from '@/i18n';
import { CARD_GROUPS, GROUP_KEYS, type CardId, type GroupId } from './terminalDefaults';

export interface TerminalGroupMeta {
  title: string;
  description?: string;
  /** Extra search words, on top of the title and the settings' labels. */
  keywords?: string;
}

/** A group's title, description and search words, in the current language. */
export function terminalGroup(t: Messages, group: GroupId): TerminalGroupMeta {
  return t.settings.terminal.groups[group];
}

/** The search side of a group. */
function groupSection(t: Messages, group: GroupId): SettingsSectionDef {
  const meta = terminalGroup(t, group);
  const labels = GROUP_KEYS[group].map((k) => t.settings.terminal.labels[k]).join(' ');
  return { id: group, title: meta.title, keywords: `${meta.description ?? ''} ${labels} ${meta.keywords ?? ''}` };
}

/** A page made of terminal groups only. */
function groupsPage(
  t: Messages,
  card: CardId,
  id: string,
  text: { title: string; description: string },
  parent?: SettingsNavParent
): SettingsPageDef {
  return { id, ...text, parent, sections: CARD_GROUPS[card].map((g) => groupSection(t, g)) };
}

export function terminalParent(t: Messages): SettingsNavParent {
  return { id: 'terminal', title: t.settings.terminal.pages.parent, icon: SquareTerminal };
}

/** Page ids of the terminal pages, by the card id their "N changed" counts. */
export const TERMINAL_PAGE_CARD: Record<string, CardId> = {
  'terminal-shell': 'shell',
  'terminal-text': 'text',
  'terminal-theme': 'theme',
  'terminal-blocks': 'blocks',
  'terminal-input': 'input',
  'terminal-keyboard': 'keyboard',
  'terminal-tabs': 'tabs',
  'terminal-history': 'history',
  'terminal-shortcuts': 'shortcuts',
  'terminal-external': 'external',
  notifications: 'notifications',
  agents: 'agents',
};

/** The pages under "Terminal", in list order. */
export function terminalSubPages(
  t: Messages,
  opts: { externalTerminal?: boolean; launchConfigs?: boolean } = {}
): SettingsPageDef[] {
  const P = terminalParent(t);
  const tp = t.settings.terminal.pages;
  const pages: SettingsPageDef[] = [
    groupsPage(t, 'shell', 'terminal-shell', tp.shell, P),
    groupsPage(t, 'text', 'terminal-text', tp.text, P),
    groupsPage(t, 'theme', 'terminal-theme', tp.theme, P),
    groupsPage(t, 'blocks', 'terminal-blocks', tp.blocks, P),
    groupsPage(t, 'input', 'terminal-input', tp.input, P),
    groupsPage(t, 'keyboard', 'terminal-keyboard', tp.keyboard, P),
    groupsPage(t, 'tabs', 'terminal-tabs', tp.tabs, P),
    groupsPage(t, 'history', 'terminal-history', tp.history, P),
    groupsPage(t, 'shortcuts', 'terminal-shortcuts', tp.shortcuts, P),
  ];
  if (opts.externalTerminal !== false) {
    pages.push(groupsPage(t, 'external', 'terminal-external', tp.external, P));
  }
  if (opts.launchConfigs !== false) {
    pages.push({
      id: 'terminal-launch',
      title: tp.launch.title,
      description: tp.launch.description,
      parent: P,
      sections: [{ id: 'launch', title: tp.launch.title, keywords: tp.launch.keywords }],
    });
  }
  return pages;
}

/** The Notifications page (every notification, commands and agents). */
export function notificationsPage(t: Messages, icon?: SettingsPageDef['icon']): SettingsPageDef {
  return {
    ...groupsPage(t, 'notifications', 'notifications', t.settings.terminal.pages.notifications),
    icon,
  };
}

/** The terminal half of the Agents page: everything but the sources. */
export function agentTerminalSections(t: Messages): SettingsSectionDef[] {
  return CARD_GROUPS.agents.map((g) => groupSection(t, g));
}

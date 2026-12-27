import {
  AppWindow,
  ArrowRight,
  Bot,
  Code,
  ExternalLink,
  FileCode,
  FolderKanban,
  FolderOpen,
  Info,
  Play,
  ScrollText,
  Settings as SettingsIcon,
  Square,
  SquareTerminal,
  Terminal,
  Wand2,
  ScreenShare,
  Wrench,
} from 'lucide-react';
import { createElement, type ReactNode } from 'react';

import { STATE_LABEL, folderName, sortSessions } from '@/components/agents/agentUtils';
import { UTILITIES, sectionOf } from '@/components/utilities/registry';
import { useUtilitySelection } from '@/components/utilities/selection';
import { openScreenToolFromPalette } from '@/lib/screenTools';
import { openAppUrl, openInExplorer, openInVscode, openToolUrl, resumeAgentSession } from '@/lib/tauri';
import type { useAppStore } from '@/stores/appStore';
import type { Messages } from '@/i18n';

import { SHORTCUTS } from './shortcuts';
import type { CommandEntity, EntityAction } from './types';
import { EntityIcon } from '@/components/ui/EntityIcon';

type Store = ReturnType<typeof useAppStore.getState>;

const iconSize = 'size-4';

/**
 * Favorites first. cmdk ranks by match score and breaks ties in render order,
 * so emitting starred entities earlier makes them win an equal-quality match.
 */
function favoritesFirst<T extends { favorite: boolean }>(items: T[]): T[] {
  return items.slice().sort((a, b) => (a.favorite === b.favorite ? 0 : a.favorite ? -1 : 1));
}

/** English keywords, plus the current language's when it has its own. */
export function kw(base: string, extra: string): string {
  return extra ? `${base} ${extra}` : base;
}

/**
 * Build the list of entities surfaced by the command palette from the current
 * store snapshot. Each entity has a default action plus optional ones bound
 * to specific shortcuts. `t`: the messages of the current language.
 */
export function buildEntities(store: Store, t: Messages): CommandEntity[] {
  const entities: CommandEntity[] = [];
  const tp = t.main.palette;

  // -- Navigation ----------------------------------------------------------
  const navItems: { view: Parameters<Store['setCurrentView']>[0]; label: string; icon: typeof FolderKanban }[] = [
    { view: 'dashboard', label: tp.nav.projects, icon: FolderKanban },
    { view: 'scripts', label: tp.nav.scripts, icon: FileCode },
    { view: 'tools', label: tp.nav.tools, icon: Wrench },
    { view: 'utilities', label: tp.nav.utilities, icon: Wand2 },
    { view: 'screen', label: tp.nav.screen, icon: ScreenShare },
    { view: 'agents', label: tp.nav.agents, icon: Bot },
    { view: 'aliases', label: tp.nav.aliases, icon: SquareTerminal },
    { view: 'apps', label: tp.nav.apps, icon: AppWindow },
    { view: 'settings', label: tp.nav.settings, icon: SettingsIcon },
    { view: 'info', label: tp.nav.info, icon: Info },
  ];
  for (const { view, label, icon } of navItems) {
    entities.push({
      id: `nav:${view}`,
      category: 'Navigation',
      label,
      icon: createElement(icon, { className: iconSize }),
      keywords: kw(`view tab navigate ${view}`, tp.keywords.nav),
      actions: [
        {
          id: 'go',
          label,
          shortcut: SHORTCUTS.primary,
          run: () => {
            store.setCurrentView(view);
            if (view === 'dashboard') store.selectProject(null);
          },
        },
      ],
    });
  }

  // -- Apps ----------------------------------------------------------------
  for (const app of favoritesFirst(store.apps)) {
    const actions: EntityAction[] = [
      {
        id: 'launch',
        label: tp.actions.launch,
        icon: createElement(Play, { className: iconSize }),
        shortcut: SHORTCUTS.primary,
        run: () => store.launchApp(app.id),
      },
      {
        id: 'open-in-cortx',
        label: tp.actions.openInCortx,
        icon: createElement(ArrowRight, { className: iconSize }),
        shortcut: SHORTCUTS.openInCortx,
        run: () => store.selectApp(app.id),
      },
    ];
    if (app.configPaths && app.configPaths.length > 0) {
      const cfg = app.configPaths[0].path;
      actions.push({
        id: 'open-config',
        label: tp.actions.openConfig,
        icon: createElement(FolderOpen, { className: iconSize }),
        shortcut: SHORTCUTS.openConfig,
        run: () => openInExplorer(cfg),
      });
    }
    if (app.homepage) {
      const url = app.homepage;
      actions.push({
        id: 'open-homepage',
        label: tp.actions.openHomepage,
        icon: createElement(ExternalLink, { className: iconSize }),
        shortcut: SHORTCUTS.openHomepage,
        run: () => openAppUrl(url),
      });
    }
    entities.push({
      id: `app:${app.id}`,
      category: 'Apps',
      label: app.name,
      subtitle: tp.app,
      icon: createElement(EntityIcon, { icon: app.icon, size: 16, fallback: createElement(AppWindow, { className: iconSize }) }),
      keywords: kw(`app launch ${app.tags.join(' ')} ${actionLabels(actions)}`, tp.keywords.app),
      actions,
    });
  }

  // -- Services (one entity per service) -----------------------------------
  for (const project of favoritesFirst(store.projects)) {
    for (const service of project.services) {
      const runtime = store.serviceRuntimes.get(service.id);
      const isRunning = runtime?.status === 'running' || runtime?.status === 'starting';

      const primary: EntityAction = isRunning
        ? {
            id: 'stop',
            label: t.common.stop,
            icon: createElement(Square, { className: iconSize }),
            shortcut: SHORTCUTS.primary,
            run: () => store.stopService(service.id),
          }
        : {
            id: 'start',
            label: t.common.start,
            icon: createElement(Play, { className: iconSize }),
            shortcut: SHORTCUTS.primary,
            run: () => store.startService(service.id),
          };

      const actions: EntityAction[] = [
        primary,
        {
          id: 'open-project',
          label: tp.actions.openProject,
          icon: createElement(ArrowRight, { className: iconSize }),
          shortcut: SHORTCUTS.openInCortx,
          run: () => store.selectProject(project.id),
        },
      ];

      entities.push({
        id: `svc:${service.id}`,
        category: 'Services',
        label: service.name,
        subtitle: `${project.name}${isRunning ? tp.runningSuffix : ''}`,
        icon: createElement(Terminal, { className: iconSize }),
        keywords: kw(`service ${project.name} ${service.command} ${actionLabels(actions)}`, tp.keywords.service),
        actions,
      });
    }
  }

  // -- Scripts (global only) -----------------------------------------------
  for (const script of favoritesFirst(store.globalScripts)) {
    const hasParams = script.parameters.length > 0;
    const actions: EntityAction[] = [
      {
        id: 'run',
        label: hasParams ? tp.actions.runDefaults : t.common.run,
        icon: createElement(Play, { className: iconSize }),
        shortcut: SHORTCUTS.primary,
        run: () => store.runGlobalScript(script.id),
      },
      {
        id: 'open-in-cortx',
        label: tp.actions.openInCortx,
        icon: createElement(ArrowRight, { className: iconSize }),
        shortcut: SHORTCUTS.openInCortx,
        run: () => store.selectGlobalScript(script.id),
      },
    ];
    entities.push({
      id: `script:${script.id}`,
      category: 'Scripts',
      label: script.name,
      subtitle: tp.globalScript,
      icon: createElement(EntityIcon, { icon: script.icon, size: 16, fallback: createElement(ScrollText, { className: iconSize }) }),
      keywords: kw(`script run ${script.tags.join(' ')} ${script.command} ${actionLabels(actions)}`, tp.keywords.script),
      actions,
    });
  }

  // -- Projects ------------------------------------------------------------
  for (const project of favoritesFirst(store.projects)) {
    const services = project.services;
    const actions: EntityAction[] = [
      {
        id: 'start-all',
        label: services.length > 0 ? tp.actions.startAllCount(services.length) : tp.actions.startAll,
        icon: createElement(Play, { className: iconSize }),
        shortcut: SHORTCUTS.primary,
        run: () => {
          for (const svc of services) {
            const rt = store.serviceRuntimes.get(svc.id);
            const running = rt?.status === 'running' || rt?.status === 'starting';
            if (!running) {
              void store.startService(svc.id);
            }
          }
        },
      },
      {
        id: 'open-in-cortx',
        label: tp.actions.openInCortx,
        icon: createElement(ArrowRight, { className: iconSize }),
        shortcut: SHORTCUTS.openInCortx,
        run: () => store.selectProject(project.id),
      },
      {
        id: 'open-folder',
        label: tp.actions.openFolder,
        icon: createElement(FolderOpen, { className: iconSize }),
        shortcut: SHORTCUTS.openFolder,
        run: () => openInExplorer(project.rootPath),
      },
      {
        id: 'open-vscode',
        label: tp.actions.openVscode,
        icon: createElement(Code, { className: iconSize }),
        shortcut: SHORTCUTS.openVSCode,
        run: () => openInVscode(project.rootPath),
      },
    ];
    entities.push({
      id: `project:${project.id}`,
      category: 'Projects',
      label: project.name,
      subtitle: project.rootPath,
      icon: createElement(EntityIcon, { icon: project.icon, size: 16, fallback: createElement(FolderKanban, { className: iconSize }) }),
      keywords: kw(`project ${project.tags.join(' ')} ${actionLabels(actions)}`, tp.keywords.project),
      actions,
    });
  }

  // -- Tools ---------------------------------------------------------------
  for (const tool of favoritesFirst(store.tools)) {
    const actions: EntityAction[] = [
      {
        id: 'open-in-cortx',
        label: tp.actions.openInCortx,
        icon: createElement(ArrowRight, { className: iconSize }),
        shortcut: SHORTCUTS.primary,
        run: () => store.selectTool(tool.id),
      },
    ];
    if (tool.installLocation) {
      const loc = tool.installLocation;
      actions.push({
        id: 'open-install',
        label: tp.actions.openInstall,
        icon: createElement(FolderOpen, { className: iconSize }),
        shortcut: SHORTCUTS.openInstall,
        run: () => openInExplorer(loc),
      });
    }
    if (tool.configPaths && tool.configPaths.length > 0) {
      const cfg = tool.configPaths[0].path;
      actions.push({
        id: 'open-config',
        label: tp.actions.openConfig,
        icon: createElement(FolderOpen, { className: iconSize }),
        shortcut: SHORTCUTS.openConfig,
        run: () => openInExplorer(cfg),
      });
    }
    if (tool.homepage) {
      const url = tool.homepage;
      actions.push({
        id: 'open-homepage',
        label: tp.actions.openHomepage,
        icon: createElement(ExternalLink, { className: iconSize }),
        shortcut: SHORTCUTS.openHomepage,
        run: () => openToolUrl(url),
      });
    }
    entities.push({
      id: `tool:${tool.id}`,
      category: 'Tools',
      label: tool.name,
      subtitle: tool.description ?? tp.tool,
      icon: createElement(EntityIcon, { icon: tool.icon, size: 16, fallback: createElement(Wrench, { className: iconSize }) }),
      keywords: kw(`tool ${tool.tags.join(' ')} ${actionLabels(actions)}`, tp.keywords.tool),
      actions,
    });
  }

  // -- Shell Config (aliases) ----------------------------------------------
  for (const alias of favoritesFirst(store.aliases)) {
    entities.push({
      id: `alias:${alias.id}`,
      category: 'Shell Config',
      label: alias.name,
      subtitle: alias.description ?? alias.command,
      icon: createElement(SquareTerminal, { className: iconSize }),
      keywords: kw(`alias shell config ${alias.tags.join(' ')} ${alias.command}`, tp.keywords.alias),
      actions: [
        {
          id: 'open-in-cortx',
          label: tp.actions.openInCortx,
          icon: createElement(ArrowRight, { className: iconSize }),
          shortcut: SHORTCUTS.primary,
          run: () => store.selectAlias(alias.id),
        },
      ],
    });
  }

  // -- Utilities -----------------------------------------------------------
  // Static, so no store read: the registry is built at module load.
  for (const { meta } of UTILITIES) {
    entities.push({
      id: `utility:${meta.id}`,
      category: 'Utilities',
      label: meta.name,
      subtitle: meta.description,
      icon: createElement(meta.icon, { className: iconSize }),
      keywords: kw(`utility tool ${meta.category} ${(meta.keywords ?? []).join(' ')}`, tp.keywords.utility),
      actions: [
        // A screen tool opens over the screen at once; its page comes second.
        ...(meta.screenTool
          ? [
              {
                id: 'launch',
                label: t.screen.panel.open,
                icon: createElement(Play, { className: iconSize }),
                shortcut: SHORTCUTS.primary,
                run: () => {
                  // Waits for the palette to go (and CortX, when it was only
                  // up for it): the overlay must not capture them.
                  void openScreenToolFromPalette(meta.screenTool!).catch(() => {});
                },
              },
            ]
          : []),
        {
          id: 'open',
          label: t.common.open,
          icon: createElement(ArrowRight, { className: iconSize }),
          shortcut: meta.screenTool ? SHORTCUTS.openInCortx : SHORTCUTS.primary,
          run: () => {
            useUtilitySelection.getState().openUtility(meta.id);
            store.setCurrentView(sectionOf(meta));
          },
        },
      ],
    });
  }

  // -- Agents (beta) -------------------------------------------------------
  // Only sessions already in the store: the list is fetched lazily by the
  // Agents view, so this is empty until it has been opened once.
  for (const session of sortSessions(store.agentSessions)) {
    const project = store.projects.find((p) => p.id === session.projectId);
    const actions: EntityAction[] = [
      {
        id: 'open-in-cortx',
        label: tp.actions.openInCortx,
        icon: createElement(ArrowRight, { className: iconSize }),
        shortcut: SHORTCUTS.primary,
        run: () => {
          store.selectAgentSession(session.id);
          store.setCurrentView('agents');
        },
      },
      {
        id: 'resume',
        label: tp.actions.resume,
        icon: createElement(Play, { className: iconSize }),
        shortcut: SHORTCUTS.openInCortx,
        run: () => resumeAgentSession(session.id, false),
      },
      {
        id: 'open-folder',
        label: tp.actions.openFolder,
        icon: createElement(FolderOpen, { className: iconSize }),
        shortcut: SHORTCUTS.openFolder,
        run: () => openInExplorer(session.cwd),
      },
    ];
    entities.push({
      id: `agent:${session.id}`,
      category: 'Agents',
      label: session.title,
      subtitle: `${project?.name ?? folderName(session.cwd)}${session.gitBranch ? ` · ${session.gitBranch}` : ''} · ${STATE_LABEL[session.state]}`,
      icon: createElement(Bot, { className: iconSize }),
      keywords: kw(`agent session ${session.provider} ${session.state} ${session.ticketRefs.join(' ')} ${session.annotations.tags.join(' ')} ${session.cwd} ${actionLabels(actions)}`, tp.keywords.agent),
      actions,
    });
  }

  return entities;
}

function actionLabels(actions: EntityAction[]): string {
  return actions.map((a) => a.label).join(' ');
}

// Silence unused-icon imports while the action surface settles.
void (null as unknown as ReactNode);

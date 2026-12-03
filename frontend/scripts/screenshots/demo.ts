/* eslint-disable @typescript-eslint/no-explicit-any -- demo fixtures, loosely typed on purpose */
/**
 * CortX in a browser, for the README screenshots: the real frontend over a
 * mocked Tauri (`@tauri-apps/api/mocks`) that serves made-up data
 * (`fixtures.ts`) and the real backend's defaults and themes
 * (`fixtures.generated.json`, from `cargo run --example demo_fixtures`).
 *
 * The page takes its scene from the URL:
 *   ?window=main|terminal   which window to render
 *   &mode=light|dark        the app's colour mode
 *   &theme=<key>            the terminal theme (both slots)
 *   &scene=<name>           what to open (see `scenes.ts`)
 */
import { mockIPC, mockWindows } from '@tauri-apps/api/mocks';
import generated from './fixtures.generated.json';
import { AGENT_SESSIONS, ALIASES, APPS, GLOBAL_SCRIPTS, PROJECTS, STATUSES, TAGS, TOOLS } from './fixtures';
import { handleScene, SCENE } from './scenes';

const params = new URLSearchParams(location.search);
const label = params.get('window') ?? 'main';
const mode = (params.get('mode') ?? 'dark') as 'light' | 'dark';
const themeKey = params.get('theme') ?? 'halcyon-dark';

mockWindows(label);

const settings = structuredClone(generated.settings) as Record<string, any>;
settings.appearance.theme = mode;
Object.assign(settings.terminal, {
  themeDark: themeKey,
  themeLight: themeKey,
  // Warp-style blocks: continuous, full width.
  blockLayout: 'blocks',
  // Headless Chromium at a device scale of 2 draws the canvas renderer's
  // text at twice its size; the DOM renderer is right at any scale.
  renderer: 'dom',
  ...JSON.parse(params.get('terminal') ?? '{}'),
});

const THEMES = generated.themes as Record<string, any>;
const wallpaper = (key: string) => {
  const img = THEMES[key]?.background_image;
  return img ? new URL(`./themes/${img.path}`, import.meta.url).href : null;
};

const empty = (cmd: string) => /^(get_all_|list_|get_running|get_.*_history|get_.*s$)/.test(cmd);

const unknown = new Set<string>();
mockIPC(
  (cmd, args: any) => {
    const scene = handleScene(cmd, args);
    if (scene !== undefined) return scene;
    switch (cmd) {
      case 'plugin:app|version':
        return '1.0.14';
      case 'plugin:app|name':
        return 'CortX';
      case 'plugin:window|is_maximized':
      case 'plugin:window|is_fullscreen':
        return false;
      case 'plugin:window|is_focused':
      case 'plugin:window|is_visible':
        return true;
      case 'plugin:window|scale_factor':
        return window.devicePixelRatio;
      case 'plugin:path|resolve_directory':
        return '/Users/demo';
      case 'plugin:os|platform':
        return 'macos';
      case 'get_settings':
        return settings;
      case 'terminal_default_settings':
        return generated.terminalDefaults;
      case 'list_agent_sessions':
        return AGENT_SESSIONS;
      case 'get_agents_health':
        return { providers: [], indexing: false };
      case 'get_shim_status':
        return { dir: '/Users/demo/.cortx/bin', onPath: true, count: 4, names: [] };
      case 'plugin:updater|check':
        return null;
      case 'get_all_projects':
        return PROJECTS;
      case 'get_all_global_scripts':
        return GLOBAL_SCRIPTS;
      case 'get_all_tag_definitions':
        return TAGS;
      case 'get_all_status_definitions':
        return STATUSES;
      case 'get_all_tools':
        return TOOLS;
      case 'get_all_apps':
        return APPS;
      case 'get_all_aliases':
        return ALIASES;
      case 'get_scripts_config':
        return settings.scriptsConfig;
      case 'list_terminal_themes':
        return generated.themeList;
      case 'get_terminal_theme':
        return THEMES[args.name] ?? null;
      case 'read_terminal_theme_image':
      case 'read_terminal_theme_thumbnail':
        return wallpaper(args.name);
      case 'get_terminal_states':
        return [];
      case 'get_terminal_layout':
        return { revision: 1, layout: null };
    }
    if (!unknown.has(cmd)) {
      unknown.add(cmd);
      console.log('demo: unmocked', cmd, JSON.stringify(args ?? {}).slice(0, 200));
    }
    return empty(cmd) ? [] : null;
  },
  { shouldMockEvents: true }
);

await import('../../src/main.tsx');

// The main window opens on the page each scene shows.
if (label === 'main' && SCENE !== 'projects') {
  const { useAppStore } = await import('../../src/stores/appStore');
  const open = () => {
    const s = useAppStore.getState();
    if (SCENE === 'project') {
      const lumen = s.projects.find((p) => p.name === 'Lumen');
      if (!lumen) return setTimeout(open, 200);
      s.selectProject(lumen.id);
    } else s.setCurrentView(SCENE as never);
  };
  setTimeout(open, 600);
}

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

/** The demo's one picture icon: a sun over a horizon, for the made-up photo journal. */
const DEMO_ICON = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbbf24"/><stop offset="1" stop-color="#f43f5e"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="34" r="12" fill="#fff7ed"/><rect y="40" width="64" height="24" fill="#7c3aed" opacity=".85"/></svg>'
)}`;

/** Local dictation's catalog, as the app reports it (Settings > Agents > Voice). */
const MB = 1_048_576;
const VOICE_CATALOG = {
  platform: 'windows-x86_64',
  models: [
    { id: 'parakeet-v3', name: 'Parakeet V3', engine: 'parakeet', realtime: false, description: "NVIDIA's Parakeet TDT 0.6B v3. Fast, with punctuation; can stumble on a single word.", languages: ['fr', 'en', 'de', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'da', 'fi', 'cs', 'sk', 'sl', 'hr', 'hu', 'ro', 'bg', 'el', 'et', 'lv', 'lt', 'mt', 'ru', 'uk'], quantization: 'int8', ramMb: 700, wer: 10.7, speed: 118, recommended: true, source: 'builtin', supported: true, unsupportedReason: null, installed: true, diskBytes: 640 * MB, downloadBytes: 640 * MB, component: 'onnxruntime-1.24.4' },
    { id: 'whisper-large-v3-turbo', name: 'Whisper Large v3 Turbo', engine: 'whisper', realtime: false, description: "OpenAI's Whisper, the turbo large model. The best punctuation, and your vocabulary as a hint; much faster with a GPU.", languages: ['multilingual'], quantization: null, ramMb: 1700, wer: 10.9, speed: 9, recommended: true, source: 'builtin', supported: true, unsupportedReason: null, installed: false, diskBytes: 0, downloadBytes: 1549 * MB, component: null },
    { id: 'whisper-large-v3-turbo-q5', name: 'Whisper Large v3 Turbo (compact)', engine: 'whisper', realtime: false, description: 'The same model, quantized to a third of its size, at a small cost in accuracy.', languages: ['multilingual'], quantization: 'q5_0', ramMb: 600, wer: null, speed: null, recommended: false, source: 'builtin', supported: true, unsupportedReason: null, installed: false, diskBytes: 0, downloadBytes: 547 * MB, component: null },
    { id: 'nemotron-3.5-streaming-int8', name: 'Nemotron 3.5 Streaming (compact)', engine: 'nemotron', realtime: true, description: "NVIDIA's Nemotron 3.5 ASR streaming 0.6B, quantized. Realtime, with punctuation; the language is set from yours.", languages: ['fr', 'en', 'de', 'es', 'it', 'nl', 'pt', 'pl', 'sv', 'da', 'fi', 'cs', 'sk', 'sl', 'hr', 'hu', 'ro', 'bg', 'el', 'et', 'lv', 'lt', 'mt', 'ru', 'uk', 'ar', 'he', 'hi', 'ja', 'ko', 'no', 'th', 'tr', 'vi', 'zh'], quantization: 'int8', ramMb: 700, wer: null, speed: null, recommended: false, source: 'builtin', supported: true, unsupportedReason: null, installed: false, diskBytes: 0, downloadBytes: 650 * MB, component: 'onnxruntime-1.24.4' },
    { id: 'whisper-small', name: 'Whisper Small', engine: 'whisper', realtime: false, description: 'A middle ground in size and accuracy.', languages: ['multilingual'], quantization: null, ramMb: 850, wer: 15.6, speed: 30, recommended: false, source: 'builtin', supported: true, unsupportedReason: null, installed: false, diskBytes: 0, downloadBytes: 465 * MB, component: null },
  ],
  components: [{ id: 'onnxruntime-1.24.4', name: 'ONNX Runtime 1.24.4', description: "Microsoft's runtime for the ONNX models (Parakeet, Nemotron). On Windows with DirectML (any DirectX 12 GPU), on macOS with Core ML.", installed: true, diskBytes: 34 * MB, downloadBytes: 34 * MB }],
  totalBytes: 674 * MB,
  catalogPath: '/Users/demo/.cortx/voice/models.yaml',
  modelsDir: '/Users/demo/.local/share/CortX/voice/models',
  warnings: [],
  gpuOnnx: 'DirectML',
  gpuWhisper: 'Vulkan',
};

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
      case 'voice_local_catalog':
        return VOICE_CATALOG;
      case 'voice_local_status':
        return { loaded: [{ id: 'parakeet-v3', device: 'GPU (DirectML)', ramMb: 256 }, { id: 'nemotron-3.5-streaming-int8', device: 'GPU (AMD Radeon RX 9070 XT, Vulkan0)', ramMb: 99 }], recording: false };
      case 'voice_local_mark':
        return ((window as any).__demoVoiceGen = ((window as any).__demoVoiceGen ?? 0) + 1);
      // A theme's video wallpaper (set by a script).
      case 'theme_video_source':
        return (window as any).__demoVideoSource ?? null;
      case 'voice_local_downloads':
        return [];
      // A dictation: what the "microphone" writes out when it stops (set by a script).
      case 'voice_local_stop':
        return (window as any).__demoVoiceFinal ?? '';
      // Claude tidying a dictation up (set by a script), a moment later.
      case 'voice_cleanup':
        return new Promise((resolve) => setTimeout(() => resolve((window as any).__demoCleanup ?? args.text), 500));
      // The Run dialog (`cortx_core::run_prep`), roughly.
      case 'global_script_run_choices':
      case 'global_script_default_choices': {
        const script: any = GLOBAL_SCRIPTS.find((g: any) => g.id === args.scriptId);
        const values: Record<string, string> = {};
        const enabled: Record<string, boolean> = {};
        for (const p of script?.parameters ?? []) {
          values[p.name] = p.defaultValue ?? (p.paramType === 'bool' ? 'false' : '');
          enabled[p.name] = p.required || !!p.defaultValue;
        }
        return { values, enabled, extraArgs: '', workingDir: { kind: 'script' } };
      }
      case 'preview_global_script_run': {
        const script: any = GLOBAL_SCRIPTS.find((g: any) => g.id === args.scriptId);
        const c = args.choices;
        const missing = (script?.parameters ?? []).filter((p: any) => p.required && !String(c.values[p.name] ?? '').trim());
        if (missing.length) throw `${missing[0].name} is required`;
        const words = String(script?.command ?? '').replace('{{SCRIPT_FILE}}', script?.scriptPath ?? '').split(/\s+/).filter(Boolean);
        for (const p of script?.parameters ?? []) {
          if (!(p.required || c.enabled[p.name])) continue;
          const v = c.values[p.name];
          if (p.paramType === 'bool') {
            if (v === 'true') words.push(p.longFlag || p.shortFlag);
          } else if (v) words.push(p.longFlag || p.shortFlag, v);
        }
        if (c.extraArgs.trim()) words.push(...c.extraArgs.trim().split(/\s+/));
        const dir = c.workingDir.kind === 'path' ? c.workingDir.path : c.workingDir.kind === 'here' ? args.here ?? '/Users/demo' : script?.workingDir ?? '/Users/demo';
        return { program: words[0], args: words.slice(1).filter(Boolean), workingDir: dir };
      }
      case 'voice_cleanup_defaults':
        return { instructions: 'You tidy up dictated text before it is sent as a prompt to a coding agent…', model: 'haiku' };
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
      // Item icons: the one demo picture, drawn here (the emoji need nothing).
      case 'read_icon':
        return DEMO_ICON;
      case 'import_icon':
      case 'import_icon_data':
        return 'image:lumen.svg';
      case 'icon_candidates':
        return [[`/Users/demo/dev/lumen/public/logo.svg`, DEMO_ICON]];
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
      case 'agent_project_files': {
        // The workspace's Files tab: a fictional project.
        const files = [
          '.gitignore', 'README.md', 'package.json', 'tsconfig.json', 'vite.config.ts',
          'docs/architecture.md', 'docs/roadmap.md',
          'src/main.tsx', 'src/App.tsx', 'src/routes/index.tsx', 'src/routes/settings.tsx',
          'src/components/Header.tsx', 'src/components/Sidebar.tsx', 'src/components/StarMap.tsx',
          'src/lib/api.ts', 'src/lib/format.ts', 'src/lib/orbit.ts', 'src/styles/app.css',
          'tests/orbit.test.ts', 'tests/format.test.ts',
        ];
        return { root: String(args.cwd ?? '/Users/demo/dev/lumen'), files, truncated: false, git: true };
      }
      case 'agent_claude_cli': {
        // `/login`, `/status`: a fictional account.
        const a = ((args as { args?: string[] })?.args ?? []).join(' ');
        if (a === 'auth status --json') return { stdout: JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty' }), stderr: '', code: 0, timedOut: false };
        if (a === 'auth status --text') return { stdout: 'Login method: Claude Max account\nOrganization: Lumen Studio\nEmail: demo@lumen.example', stderr: '', code: 0, timedOut: false };
        return { stdout: '', stderr: '', code: 0, timedOut: false };
      }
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

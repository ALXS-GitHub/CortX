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
import benchScores from '../../../tools/voice-bench/scores.json';
import { AGENT_SESSIONS, ALIASES, APPS, GLOBAL_SCRIPTS, PROJECTS, STATUSES, TAGS, TOOLS } from './fixtures';
import { handleScene, SCENE } from './scenes';

/** The demo's one picture icon: a sun over a horizon, for the made-up photo journal. */
const DEMO_ICON = `data:image/svg+xml;utf8,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fbbf24"/><stop offset="1" stop-color="#f43f5e"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="34" r="12" fill="#fff7ed"/><rect y="40" width="64" height="24" fill="#7c3aed" opacity=".85"/></svg>'
)}`;

/** Local dictation's catalog, as the app reports it (Settings > Agents > Voice). */
const MB = 1_048_576;
// As the app's own catalog has them, with what the bench measured.
const bench = (offline: string | null, realtime: string | null = null, close = false) => {
  const of = (id: string | null) => (id ? ((benchScores.models as Record<string, unknown>)[id] ?? null) : null);
  return { offline: of(offline), realtime: of(realtime), close };
};
const voiceModel = (id: string, name: string, engine: string, mb: number, more: Record<string, unknown>) => ({
  id, name, engine, realtime: false, both: false, description: '', languages: ['multilingual'], quantization: 'Q8_0', ramMb: Math.round(mb * 1.1), wer: null, speed: null,
  recommended: false, recommendedFor: null, license: 'Apache-2.0', personal: false, vocabulary: false, bench: null, source: 'builtin', supported: true, unsupportedReason: null, installed: false,
  diskBytes: 0, downloadBytes: mb * 1e6, component: null, ...more,
});
const EUROPE = ['bg', 'cs', 'da', 'de', 'el', 'en', 'es', 'et', 'fi', 'fr', 'hr', 'hu', 'it', 'lt', 'lv', 'mt', 'nl', 'pl', 'pt', 'ro', 'ru', 'sk', 'sl', 'sv', 'uk'];
const VOICE_CATALOG = {
  platform: 'windows-x86_64',
  models: [
    voiceModel('parakeet-v3', 'Parakeet V3', 'parakeet', 671, { languages: EUROPE, license: 'CC-BY-4.0', bench: bench('parakeet-v3', null, true), installed: true, diskBytes: 671e6, component: 'onnxruntime-1.24.4' }),
    voiceModel('whisper-large-v3-turbo-q5', 'Whisper Large v3 Turbo (compact)', 'whisper', 574, { vocabulary: true, recommended: true, license: 'MIT', bench: bench('whisper-turbo-q5') }),
    voiceModel('whisper-large-v3-q5', 'Whisper Large v3 (compact)', 'gguf', 1161, { vocabulary: true, recommended: true, bench: bench('whisper-large-q5') }),
    voiceModel('whisper-small', 'Whisper Small', 'whisper', 488, { vocabulary: true, license: 'MIT', bench: bench('whisper-small', null, true) }),
    voiceModel('cohere-transcribe-2', 'Cohere Transcribe 2.0', 'gguf', 2352, { recommended: true, languages: ['ar', 'de', 'el', 'en', 'es', 'fr', 'it', 'ja', 'ko', 'nl', 'pl', 'pt', 'vi', 'zh'], bench: bench('cohere2') }),
    voiceModel('parakeet-ultra', 'Parakeet Ultra', 'gguf', 740, { languages: EUROPE, license: 'CC-BY-4.0', bench: bench('parakeet-ultra') }),
    voiceModel('fluid-speech-pro', 'Fluid Speech Pro', 'audiocpp', 918, { realtime: true, both: true, recommended: true, languages: EUROPE, license: 'CC-BY-4.0', bench: bench('fluid-pro', 'live-fluid-pro') }),
    voiceModel('confucius4-r2t2', 'Confucius4-R2T2', 'audiocpp', 2478, { realtime: true, both: true, recommended: true, recommendedFor: 'realtime', vocabulary: true, license: 'NetEase Youdao', languages: ['fr', 'en', 'zh', 'ja', 'ko', 'de', 'es', 'it', 'pt', 'ru'], bench: bench('r2t2', 'live-r2t2') }),
    voiceModel('kroko-fr', 'Kroko (French)', 'audiocpp', 156, { realtime: true, recommended: true, quantization: null, languages: ['fr'], license: 'CC-BY-SA', bench: bench(null, 'live-kroko') }),
    voiceModel('nemotron-3.5-streaming-int8', 'Nemotron 3.5 Streaming (compact)', 'nemotron', 681, { realtime: true, languages: [...EUROPE, 'ja', 'ko', 'zh'], license: 'OpenMDW-1.1', bench: bench(null, 'live-nemotron-streaming', true), component: 'onnxruntime-1.24.4' }),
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

settings.orchestrator = JSON.parse(params.get('orchestrator') ?? '{}');

const THEMES = generated.themes as Record<string, any>;
const wallpaper = (key: string) => {
  const img = THEMES[key]?.background_image;
  return img ? new URL(`./themes/${img.path}`, import.meta.url).href : null;
};

const empty = (cmd: string) => /^(get_all_|list_|get_running|get_.*_history|get_.*s$)/.test(cmd);

// The screen tools' window (`?window=screen-overlay&tool=draw|picker|ruler|capture`):
// a made-up desktop for the frozen tools, also painted under the pen.
function demoDesktop(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = innerWidth;
  c.height = innerHeight;
  const g = c.getContext('2d')!;
  const bg = g.createLinearGradient(0, 0, c.width, c.height);
  bg.addColorStop(0, '#1e3a5f');
  bg.addColorStop(1, '#3b1f4f');
  g.fillStyle = bg;
  g.fillRect(0, 0, c.width, c.height);
  const win = (x: number, y: number, w: number, h: number, title: string) => {
    g.fillStyle = '#f8fafc';
    g.fillRect(x, y, w, h);
    g.fillStyle = '#e2e8f0';
    g.fillRect(x, y, w, 36);
    g.fillStyle = '#0f172a';
    g.font = '600 14px system-ui';
    g.fillText(title, x + 16, y + 23);
  };
  win(120, 90, 760, 520, 'Quarterly plan — Northwind Studio');
  g.fillStyle = '#0f172a';
  g.font = '700 28px system-ui';
  g.fillText('Launch checklist', 160, 180);
  g.font = '16px system-ui';
  ['Design review on Tuesday', 'Beta build to testers', 'Write the release notes', 'Ship to the store'].forEach((line, i) => {
    g.fillStyle = ['#22c55e', '#22c55e', '#f59e0b', '#94a3b8'][i];
    g.fillRect(160, 220 + i * 44, 18, 18);
    g.fillStyle = '#334155';
    g.fillText(line, 192, 235 + i * 44);
  });
  ['#6366f1', '#ec4899', '#14b8a6', '#f97316'].forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(160 + i * 170, 420, 150, 140);
  });
  win(940, 160, 380, 300, 'Notes');
  g.fillStyle = '#475569';
  g.font = '15px system-ui';
  ['Call the printer about the posters', 'Logo: try the darker teal', 'Book the room for Friday'].forEach((line, i) =>
    g.fillText(line, 964, 230 + i * 34),
  );
  return c;
}

let desktop: HTMLCanvasElement | null = null;
const screenTool = params.get('tool') ?? 'draw';
if (label === 'screen-overlay') {
  (window as any).__demoDesktop = () => (desktop ??= demoDesktop()).toDataURL();
}

const unknown = new Set<string>();
mockIPC(
  (cmd, args: any) => {
    const scene = handleScene(cmd, args);
    if (scene !== undefined) return scene;
    switch (cmd) {
      case 'screen_tool_session':
        return { tool: screenTool, nonce: 1, x: 0, y: 0, width: innerWidth, height: innerHeight, scale: 1, frozen: params.get('live') !== '1', canLive: true, frameWidth: innerWidth, frameHeight: innerHeight, error: null };
      case 'screen_tool_sample': {
        desktop ??= demoDesktop();
        const w = Math.min(args.width, desktop.width - args.x);
        const h = Math.min(args.height, desktop.height - args.y);
        const pixels = desktop.getContext('2d')!.getImageData(args.x, args.y, w, h).data;
        const out = new Uint8Array(16 + pixels.length);
        [args.x, args.y, w, h].forEach((n, i) => new DataView(out.buffer).setUint32(i * 4, n, true));
        out.set(pixels, 16);
        return out.buffer;
      }
      case 'screen_tool_set_frozen':
        if (!args.frozen) return new ArrayBuffer(0);
      // falls through
      case 'screen_tool_frame':
      case 'screen_tool_capture_below': {
        desktop ??= demoDesktop();
        const pixels = desktop.getContext('2d')!.getImageData(0, 0, desktop.width, desktop.height).data;
        const out = new Uint8Array(8 + pixels.length);
        new DataView(out.buffer).setUint32(0, desktop.width, true);
        new DataView(out.buffer).setUint32(4, desktop.height, true);
        out.set(pixels, 8);
        return out.buffer;
      }
      case 'screen_tool_hotkeys':
        return ['draw', 'picker', 'ruler', 'capture', 'text', 'zoom'].map((tool) => ({ tool, combo: '', error: null }));
      case 'screen_tool_ocr':
        // What the fictional desktop's checklist says.
        return new Promise((r) =>
          setTimeout(() => r('Launch checklist\nDesign review on Tuesday\nBeta build to testers\nWrite the release notes\nShip to the store'), 500),
        );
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
      case 'orchestrator_overview':
        return {
          defaultInstructions: 'You are the orchestrator of CortX, the app this person runs their coding agents in.',
          fullInstructions: 'You are the orchestrator of CortX, the app this person runs their coding agents in.',
          sessions: PROJECTS.slice(0, 2).map((p, i) => ({
            projectId: p.id,
            project: p.name,
            sessions: [
              { id: `a${i}f3`, title: 'Favorites album', agent: 'claude', state: 'working', leafId: `leaf-a${i}` },
              ...(i === 0 ? [{ id: 'b1c9', title: 'Release', agent: 'codex', state: 'waiting', leafId: 'leaf-b' }] : []),
            ],
          })),
        };
      case 'ear_status':
        return { installed: true, downloadBytes: 0, quickWrite: true, wake: { recorded: true, usable: true }, send: { recorded: false, usable: false }, listening: true, error: null };
      case 'speech_models':
        return [
          {
            id: 'libra', name: 'Libra', maker: 'Libra-TTS', personal: false, recommended: true, bench: benchScores.models.libra, installed: true, installing: false, downloadBytes: 0,
            voices: [['nina', 'Nina', true], ['aliya', 'Aliya', true], ['sofia', 'Sofia', true], ['omar', 'Omar', false], ['sam', 'Sam', false]].map(([id, name, woman]) => ({ id, name, woman, language: null })),
            tones: ['clear', 'warm', 'cheerful', 'calm', 'serious', 'documentary', 'wry', 'tender', 'excited', 'dramatic', 'whispering', 'sad', 'frightened'],
          },
          {
            id: 'phonon', name: 'Phonon', maker: 'Gradium', personal: true, recommended: false, bench: benchScores.models.phonon, installed: false, installing: false, downloadBytes: 197000000,
            voices: [['helene', 'Hélène', true, 'fr'], ['arnaud', 'Arnaud', false, 'fr'], ['harper', 'Harper', true, 'en']].map(([id, name, woman, language]) => ({ id, name, woman, language })),
            tones: [],
          },
        ];
      case 'ear_shown':
        return JSON.parse(params.get('bubble') ?? 'null');
      case 'ear_is_speaking':
        return params.get('reading') === '1';
      case 'voice_held':
        return null;
      case 'cursor_status':
        return { supported: true, applied: true, hasBackup: true, folder: 'C:\\Users\\demo\\AppData\\Local\\CortX\\cursors' };
      case 'cursor_companion_config':
        return { enabled: true, bunny: true, coat: 0, bunnySize: 1, ribbon: true, sparks: false, waves: true, elastic: false, pauseFullscreen: true };
      case 'cursor_companion_configure':
        return null;
      case 'cursor_companion_usage':
        return { running: true, cpu: 0.3, memoryMb: 38 };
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

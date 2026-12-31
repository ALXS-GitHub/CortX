/* eslint-disable @typescript-eslint/no-explicit-any -- demo fixtures, loosely typed on purpose */
/**
 * The demo's live parts: terminals that print `ansi.ts`'s sessions, services
 * that start, and the Terminal window's tabs for each scene (`?scene=`).
 */
import { emit } from '@tauri-apps/api/event';
import { PROJECTS } from './fixtures';
import { LUMEN, ORBIT, OUTPUT, TIDEPOOL } from './ansi';
import { AGENTS_CONVERSATION, CONVERSATION, SESSIONS_CONVERSATION, SUBAGENT_CONVERSATION } from './conversation';

const params = new URLSearchParams(location.search);
const TALK = params.get('talk');
const conversation = TALK === 'sessions' ? SESSIONS_CONVERSATION : TALK === 'agents' ? AGENTS_CONVERSATION : CONVERSATION;
export const SCENE = params.get('scene') ?? 'projects';

const lumen = PROJECTS[0] as any;
const orbit = PROJECTS[1] as any;
const tidepool = PROJECTS[2] as any;
const serviceOutput: Record<string, string> = {
  [lumen.services[0].id]: OUTPUT.lumenWeb,
  [lumen.services[1].id]: OUTPUT.lumenApi,
  [lumen.services[2].id]: OUTPUT.lumenWorker,
  [lumen.services[3].id]: 'postgres  | database system is ready to accept connections\r\n',
};
const servicePorts: Record<string, number[]> = {
  [lumen.services[0].id]: [5173],
  [lumen.services[1].id]: [4100],
  [lumen.services[3].id]: [5432],
};
const shellOutput: Record<string, string> = {
  [LUMEN]: OUTPUT.lumenShell,
  [ORBIT]: OUTPUT.orbitShell,
  [TIDEPOOL]: OUTPUT.tidepoolShell,
};

/** Services already running when the scene opens. */
const RUNNING: string[] = ['projects', 'project', 'terminal', 'agent', 'themes'].includes(SCENE) ? lumen.services.slice(0, 3).map((s: any) => s.id) : [];

const encoder = new TextEncoder();
const shells = new Map<string, string>();
let shellCount = 0;

function leaf(id: string, cwd: string, extra: Record<string, unknown> = {}) {
  return { kind: 'leaf', id, terminalId: `shell:old-${id}`, cwd, cols: 120, rows: 32, ...extra };
}

/** The Terminal window's tabs. */
function layout() {
  const tabs = [
    {
      id: 'tab-lumen',
      workspaceId: `project:${lumen.id}`,
      title: null,
      color: null,
      pinned: false,
      order: 0,
      activeLeafId: 'l1',
      layout: {
        kind: 'split',
        id: 's1',
        direction: 'horizontal',
        sizes: [0.56, 0.44],
        children: [leaf('l1', LUMEN), { kind: 'leaf', id: 'l2', terminalId: `service:${lumen.services[1].id}` }],
      },
    },
    {
      id: 'tab-agent',
      workspaceId: `project:${lumen.id}`,
      title: 'Claude',
      color: null,
      pinned: false,
      order: 1,
      activeLeafId: 'l3',
      layout: leaf('l3', LUMEN, { view: 'agent', agentSession: 'demo-session-lumen' }),
    },
    { id: 'tab-orbit', workspaceId: `project:${orbit.id}`, title: null, color: '#f97316', pinned: false, order: 2, activeLeafId: 'l4', layout: leaf('l4', ORBIT) },
    { id: 'tab-tide', workspaceId: `project:${tidepool.id}`, title: null, color: null, pinned: false, order: 3, activeLeafId: 'l5', layout: leaf('l5', TIDEPOOL) },
  ];
  const active = SCENE === 'agent' ? 'tab-agent' : SCENE === 'orbit' ? 'tab-orbit' : SCENE === 'tidepool' ? 'tab-tide' : 'tab-lumen';
  return {
    revision: 1,
    layout: {
      version: 2,
      surfaces: {},
      window: { scope: 'global', activeTabId: active, tabs },
      windows: { terminal: { scope: 'global', activeTabId: active } },
      windowOpen: true,
      openWindows: ['terminal'],
    },
  };
}

function deliver(channel: any, text: string) {
  // The first message is the stored scrollback (replayed, its prompts not
  // read as commands): an empty one, then what the shell prints live.
  setTimeout(() => channel.onmessage?.(new ArrayBuffer(0)), 60);
  setTimeout(() => channel.onmessage?.(encoder.encode(text).buffer), 200);
}

const DEMO_FILE = `/** Where a star sits on the map, from its orbit. */
export interface Orbit {
  radius: number;
  period: number;
}

export function positionAt(orbit: Orbit, t: number): { x: number; y: number } {
  const angle = (2 * Math.PI * t) / orbit.period;
  return { x: orbit.radius * Math.cos(angle), y: orbit.radius * Math.sin(angle) };
}
`;

/**
 * A stand-in for Claude Code (`&talk=agents`): it takes the handshake and a
 * message to the sub-agent (`&old=1`: refuses it, as an older version does),
 * and answers a prompt after a moment.
 */
function agentGui(cmd: string, args: any): unknown {
  const say = (message: unknown, ms = 50) => setTimeout(() => void emit('agent-gui', { key: args.key, generation: 1, message }), ms);
  if (cmd === 'agent_gui_start') return { generation: 1, permissionMode: 'default' };
  const m = JSON.parse(args.line);
  if (m?.type === 'control_request') {
    const { subtype } = m.request;
    const refused = subtype === 'send_task_message' && params.get('old') === '1';
    const agents = ['Explore', 'general-purpose', 'reviewer'].map((name) => ({ name, description: name }));
    say({
      type: 'control_response',
      response: refused
        ? { subtype: 'error', request_id: m.request_id, error: 'Unsupported control request subtype: send_task_message' }
        : { subtype: 'success', request_id: m.request_id, response: subtype === 'initialize' ? { commands: [], models: [], agents } : {} },
    });
    if (subtype === 'initialize' && !args.key.includes('::'))
      say({ type: 'system', subtype: 'task_started', task_id: 'demoagent1', tool_use_id: 'a1', task_type: 'local_agent', description: 'Check the translations', subagent_type: 'general-purpose', is_backgrounded: true }, 80);
  } else if (m?.type === 'user') {
    say({ type: 'assistant', message: { id: 'd1', role: 'assistant', content: [{ type: 'text', text: 'Three pages link to the old album list: `docs/index.md`, `docs/albums.md` and `docs/sharing.md`.' }] }, uuid: 'd1' }, 900);
    say({ type: 'result', subtype: 'success', is_error: false, result: '' }, 1000);
  }
  return null;
}

export function handleScene(cmd: string, args: any): unknown {
  if (TALK === 'agents' && (cmd === 'agent_gui_start' || cmd === 'agent_gui_send')) return agentGui(cmd, args);
  switch (cmd) {
    case 'get_subagent_transcript':
      return SUBAGENT_CONVERSATION;
    case 'get_terminal_layout':
      return layout();
    case 'get_running_services':
      setTimeout(() => {
        for (const id of RUNNING) {
          void emit('service-status', { serviceId: id, status: 'running', pid: 4242 });
          if (servicePorts[id]) void emit('service-ports', { serviceId: id, ports: servicePorts[id] });
        }
      }, 50);
      return RUNNING;
    case 'start_integrated_service':
      setTimeout(() => {
        void emit('service-status', { serviceId: args.serviceId, status: 'running', pid: 4242 });
        if (servicePorts[args.serviceId]) void emit('service-ports', { serviceId: args.serviceId, ports: servicePorts[args.serviceId] });
      }, 30);
      return 4242;
    case 'list_shells':
      return [...shells].map(([id, cwd], i) => ({ id, pid: 5001 + i, cwd, projectId: null, program: '/bin/zsh', startedAt: new Date().toISOString() }));
    case 'spawn_shell': {
      const id = `shell-${++shellCount}`;
      const cwd = args.cwd ?? LUMEN;
      shells.set(id, cwd);
      return { id, pid: 5000 + shellCount, cwd, projectId: args.projectId ?? null, program: '/bin/zsh', startedAt: new Date().toISOString() };
    }
    case 'attach_terminal': {
      const id: string = args.terminalId;
      const text = id.startsWith('service:')
        ? serviceOutput[id.slice('service:'.length)]
        : shellOutput[shells.get(id.replace(/^shell:/, '')) ?? ''];
      if (text) deliver(args.onData, text);
      return 1;
    }
    case 'get_agent_transcript':
      return {
        sessionId: args.sessionId,
        messages: conversation,
        totalMessages: conversation.length,
        offset: 0,
        hasMore: false,
        model: 'claude-opus-5-5',
        contextTokens: 46_800,
      };
    case 'agent_gui_running':
      return null;
    case 'agent_gui_git_branch':
      return 'feat/favorites';
    case 'plugin:fs|exists':
      return true;
    // The workspace's Files tab reads a fictional source file.
    case 'plugin:fs|stat':
      if (!String(args.path ?? '').endsWith('.ts')) break;
      return { isFile: true, isDirectory: false, isSymlink: false, size: DEMO_FILE.length, mtime: 0, atime: 0, birthtime: 0, readonly: false };
    case 'plugin:fs|read_file':
      if (!String(args.path ?? '').endsWith('.ts')) break;
      return Array.from(new TextEncoder().encode(DEMO_FILE));
    case 'is_terminal_alive':
    case 'terminal_exists':
      return true;
  }
  return undefined;
}

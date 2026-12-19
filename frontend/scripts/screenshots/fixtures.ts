/**
 * The demo's data: made-up projects, scripts, tools, apps, aliases and agent
 * sessions — nothing from a real machine — for the README screenshots.
 */
const D = (days: number, hours = 0) => new Date(Date.now() - (days * 24 + hours) * 3600_000).toISOString();
const ROOT = '/Users/demo/dev';

let n = 0;
const id = (p: string) => `${p}-${(++n).toString(36).padStart(4, '0')}`;

function service(name: string, command: string, extra: Record<string, unknown> = {}) {
  return { id: id('svc'), name, workingDir: '.', command, order: n, ...extra };
}
function script(name: string, command: string, description?: string) {
  return { id: id('scr'), name, command, description, workingDir: '.', linkedServiceIds: [], order: n };
}
function project(name: string, slug: string, description: string, tags: string[], status: string, services: unknown[], scripts: unknown[], extra: Record<string, unknown> = {}) {
  return {
    id: id('prj'),
    name,
    rootPath: `${ROOT}/${slug}`,
    description,
    createdAt: D(120),
    updatedAt: D(2),
    lastOpenedAt: D(0, n % 9),
    services,
    scripts,
    envFiles: [],
    envFilesDiscovered: true,
    tags,
    status,
    favorite: false,
    ...extra,
  };
}

export const PROJECTS = [
  project(
    'Lumen',
    'lumen',
    'Photo journal for the web: React front, Go API, a thumbnail worker.',
    ['web', 'go'],
    'Active',
    [
      service('Web', 'bun run dev', { port: 5173, color: '#60a5fa' }),
      service('API', 'go run ./cmd/api', { port: 4100, color: '#34d399' }),
      service('Thumbnails', 'go run ./cmd/worker', { color: '#f59e0b' }),
      service('Database', 'docker compose up postgres', { port: 5432, color: '#a78bfa' }),
    ],
    [script('Migrate', 'go run ./cmd/migrate up', 'Apply the database migrations'), script('Seed', 'go run ./cmd/seed', 'Demo photos and users'), script('E2E', 'bun run test:e2e')],
    { favorite: true, icon: 'image:lumen.svg' }
  ),
  project(
    'Orbit',
    'orbit',
    'A small Rust CLI that tracks satellites passing over you tonight.',
    ['rust', 'cli'],
    'Active',
    [service('Docs', 'mdbook serve', { port: 3000, color: '#f472b6' })],
    [script('Test', 'cargo test'), script('Release build', 'cargo build --release'), script('Bench', 'cargo bench')],
    { favorite: true, icon: '🛰️' }
  ),
  project(
    'Tidepool',
    'tidepool',
    'Ocean sensor pipeline: ingest, clean and chart buoy data.',
    ['python', 'data'],
    'Active',
    [service('Notebook', 'uv run jupyter lab', { port: 8888, color: '#fb923c' }), service('Ingest', 'uv run tidepool ingest --watch', { color: '#22d3ee' })],
    [script('Nightly report', 'uv run tidepool report --since 24h')],
    { icon: '🌊' }
  ),
  project(
    'Pixel Garden',
    'pixel-garden',
    'A cosy pixel-art gardening game, built with Godot.',
    ['game'],
    'Paused',
    [service('Editor', 'godot --editor', { color: '#4ade80' })],
    [script('Export web', 'godot --export-release Web build/web')],
    { icon: '🌱' }
  ),
  project(
    'Atlas Docs',
    'atlas-docs',
    'The documentation site of a fictional design system.',
    ['web', 'docs'],
    'Maintenance',
    [service('Site', 'pnpm dev', { port: 4321, color: '#e879f9' })],
    [script('Check links', 'pnpm check:links')]
  ),
  project(
    'Harbor',
    'harbor',
    'Home lab: containers, backups and a status page.',
    ['infra'],
    'Active',
    [service('Status page', 'docker compose up status', { port: 3001, color: '#94a3b8' })],
    [script('Backup now', 'restic backup ~/photos'), script('Update images', 'docker compose pull')]
  ),
];

export const STATUSES = [
  { name: 'Active', color: '#22c55e', order: 0 },
  { name: 'Maintenance', color: '#f59e0b', order: 1 },
  { name: 'Paused', color: '#94a3b8', order: 2 },
];

export const TAGS = [
  { name: 'web', color: '#60a5fa', order: 0 },
  { name: 'go', color: '#22d3ee', order: 1 },
  { name: 'rust', color: '#f97316', order: 2 },
  { name: 'python', color: '#eab308', order: 3 },
  { name: 'data', color: '#14b8a6', order: 4 },
  { name: 'game', color: '#4ade80', order: 5 },
  { name: 'docs', color: '#e879f9', order: 6 },
  { name: 'infra', color: '#94a3b8', order: 7 },
  { name: 'cli', color: '#fb7185', order: 8 },
];

function globalScript(name: string, command: string, description: string, tags: string[], extra: Record<string, unknown> = {}) {
  return {
    id: id('gs'),
    name,
    command,
    description,
    tags,
    parameters: [],
    parameterPresets: [],
    createdAt: D(60),
    updatedAt: D(3),
    order: n,
    autoDiscovered: false,
    favorite: false,
    status: 'Active',
    ...extra,
  };
}

export const GLOBAL_SCRIPTS = [
  globalScript('Resize photos', 'python resize.py', 'Shrink a folder of photos for the web', ['python'], {
    scriptPath: `${ROOT}/scripts/resize.py`,
    favorite: true,
    icon: '🖼️',
    parameters: [
      { name: 'folder', paramType: 'string', required: true, enumValues: [], description: 'Where the photos are' },
      { name: 'width', paramType: 'number', longFlag: '--width', defaultValue: '1600', required: false, enumValues: [] },
      { name: 'format', paramType: 'enum', longFlag: '--format', defaultValue: 'webp', required: false, enumValues: ['webp', 'avif', 'jpeg'] },
    ],
  }),
  globalScript('Clean node_modules', 'npx npkill', 'Free disk space from old projects', ['web']),
  globalScript('Weather', 'curl wttr.in/?format=3', "Today's weather in one line", ['cli'], { favorite: true, icon: '⛅' }),
  globalScript('Git: prune merged', 'git branch --merged | grep -v main | xargs git branch -d', 'Delete local branches already merged', ['cli']),
  globalScript('Backup dotfiles', 'bash backup-dotfiles.sh', 'Copy the dotfiles to the backup drive', ['infra'], { scriptPath: `${ROOT}/scripts/backup-dotfiles.sh` }),
];

function tool(name: string, description: string, tags: string[], version: string, extra: Record<string, unknown> = {}) {
  return { id: id('tool'), name, description, tags, status: 'Active', version, configPaths: [], order: n, createdAt: D(200), updatedAt: D(5), favorite: false, ...extra };
}
export const TOOLS = [
  tool('ripgrep', 'Search file contents, fast', ['cli'], '14.1.1', { installMethod: 'brew', favorite: true }),
  tool('fzf', 'Fuzzy finder for anything', ['cli'], '0.56.3', { installMethod: 'brew' }),
  tool('uv', 'Python packages and environments', ['python'], '0.5.11', { installMethod: 'curl' }),
  tool('Bun', 'JavaScript runtime and package manager', ['web'], '1.2.4', { installMethod: 'curl', favorite: true }),
  tool('Docker', 'Containers', ['infra'], '27.4.0', { installMethod: 'Docker Desktop', icon: '🐳' }),
  tool('Starship', 'The shell prompt', ['cli'], '1.21.1', { installMethod: 'brew' }),
];

function app(name: string, description: string, tags: string[], extra: Record<string, unknown> = {}) {
  return { id: id('app'), name, description, tags, status: 'Active', configPaths: [], order: n, createdAt: D(300), updatedAt: D(9), favorite: false, ...extra };
}
export const APPS = [
  app('VS Code', 'Editor', ['dev'], { version: '1.96', favorite: true }),
  app('Figma', 'Design', ['design']),
  app('Obsidian', 'Notes', ['notes'], { favorite: true, icon: '📝' }),
  app('Insomnia', 'API client', ['dev']),
];

function alias(name: string, command: string, description: string, tags: string[], extra: Record<string, unknown> = {}) {
  return { id: id('al'), name, command, description, tags, createdAt: D(90), updatedAt: D(4), order: n, aliasType: 'alias', favorite: false, ...extra };
}
export const ALIASES = [
  alias('gs', 'git status -sb', 'Short git status', ['git']),
  alias('ll', 'eza -la --git', 'Long listing with git status', ['cli'], { favorite: true }),
  alias('dcu', 'docker compose up -d', 'Start the compose stack', ['infra']),
  alias('mkcd', 'mkdir -p "$1" && cd "$1"', 'Make a folder and go into it', ['cli'], { aliasType: 'function' }),
];

export const DEMO_ROOT = ROOT;

/** Claude Code / Codex sessions for the Agents page. */
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const agent = (
  id: string,
  provider: 'claude-code' | 'codex',
  title: string,
  project: (typeof PROJECTS)[number],
  state: 'running' | 'waiting' | 'stopped',
  minutesAgo: number,
  extra: Record<string, unknown> = {}
) => ({
  id,
  provider,
  title,
  titleSource: 'auto',
  cwd: project.rootPath,
  projectId: project.id,
  gitBranch: 'main',
  state,
  startedAt: ago(minutesAgo + 40),
  lastActivityAt: ago(minutesAgo),
  messageCount: 12 + (minutesAgo % 30),
  subagentCount: 0,
  model: provider === 'codex' ? 'gpt-5.5-codex' : 'claude-opus-5-5',
  transcriptPath: `/Users/demo/.claude/projects/${id}.jsonl`,
  ticketRefs: [],
  annotations: { tags: [], pinned: false, hidden: false },
  ...extra,
});
export const AGENT_SESSIONS = [
  agent('demo-session-lumen', 'claude-code', 'Favorites album for starred photos', PROJECTS[0], 'waiting', 2, {
    gitBranch: 'feat/favorites',
    lastAssistantText: 'Done — Favorites is now a virtual album.',
    annotations: { tags: ['Feature'], pinned: true, hidden: false },
  }),
  agent('demo-2', 'claude-code', 'Speed up thumbnail generation with a worker pool', PROJECTS[0], 'running', 0, { currentTool: 'Bash', subagentCount: 2 }),
  agent('demo-3', 'codex', 'Pass predictions: handle polar orbits', PROJECTS[1], 'running', 1, { currentTool: 'Edit' }),
  agent('demo-4', 'claude-code', 'Tide chart: smooth the gaps between readings', PROJECTS[2], 'stopped', 45),
  agent('demo-5', 'claude-code', 'Write the getting-started page', PROJECTS[4], 'stopped', 130),
  agent('demo-6', 'codex', 'Pixel Garden: save files survive a crash', PROJECTS[3], 'stopped', 300),
  agent('demo-7', 'claude-code', 'Harbor: back up the media server nightly', PROJECTS[5], 'stopped', 1440),
];

/**
 * `claude plugin list --json [--available]` read (the /plugins panel,
 * `pluginsCli.ts`). Pure, tested in `pluginsCli.test.ts`.
 */

export interface InstalledPlugin {
  /** `name@marketplace`. */
  id: string;
  name: string;
  marketplace: string;
  version: string | null;
  scope: string;
  enabled: boolean;
  installPath: string | null;
  hasUserConfig: boolean;
}

export interface AvailablePlugin {
  id: string;
  name: string;
  marketplace: string;
  description: string;
  version: string | null;
}

export interface PluginCatalog {
  installed: InstalledPlugin[];
  available: AvailablePlugin[];
}

function split(id: string): { name: string; marketplace: string } {
  const at = id.lastIndexOf('@');
  return at > 0 ? { name: id.slice(0, at), marketplace: id.slice(at + 1) } : { name: id, marketplace: '' };
}

function text(v: unknown): string | null {
  return typeof v === 'string' && v.trim() ? v.trim() : null;
}

/** `claude plugin list --json [--available]`'s output, either shape. */
export function parsePluginList(json: unknown): PluginCatalog {
  const root = json && typeof json === 'object' ? (json as Record<string, unknown>) : {};
  const installedList = Array.isArray(json) ? json : Array.isArray(root.installed) ? root.installed : [];
  const availableList = Array.isArray(root.available) ? root.available : [];
  const installed = installedList
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object' && typeof (p as { id?: unknown }).id === 'string')
    .map((p) => {
      const id = p.id as string;
      const version = text(p.version);
      return {
        id,
        ...split(id),
        version: version === 'unknown' ? null : version,
        scope: text(p.scope) ?? 'user',
        enabled: p.enabled !== false,
        installPath: text(p.installPath),
        hasUserConfig: p.hasUserConfig === true,
      };
    });
  const have = new Set(installed.map((p) => p.id));
  const available = availableList
    .filter((p): p is Record<string, unknown> => !!p && typeof p === 'object')
    .map((p) => {
      const id = text(p.pluginId) ?? `${text(p.name) ?? ''}@${text(p.marketplaceName) ?? ''}`;
      return {
        id,
        name: text(p.name) ?? split(id).name,
        marketplace: text(p.marketplaceName) ?? split(id).marketplace,
        description: text(p.description) ?? '',
        version: text(p.version),
      };
    })
    .filter((p) => p.name && !have.has(p.id));
  return { installed, available };
}

export interface Marketplace {
  name: string;
  /** `github`, `git`, `url`, `directory`… */
  source: string;
  /** Where it comes from: `owner/repo`, a URL, a folder. */
  location: string;
}

/** `claude plugin marketplace list --json`'s output. */
export function parseMarketplaces(json: unknown): Marketplace[] {
  if (!Array.isArray(json)) return [];
  return json
    .filter((m): m is Record<string, unknown> => !!m && typeof m === 'object' && typeof (m as { name?: unknown }).name === 'string')
    .map((m) => ({
      name: m.name as string,
      source: text(m.source) ?? '',
      location: text(m.repo) ?? text(m.url) ?? text(m.path) ?? text(m.installLocation) ?? '',
    }));
}

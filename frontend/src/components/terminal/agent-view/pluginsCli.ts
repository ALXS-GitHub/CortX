/**
 * The plugins as Claude Code's own `claude plugin` command knows them (the
 * agent view's /plugins panel): installed ones with their scope (user,
 * project, local, synced from claude.ai, built-in) and whether they are on,
 * and those its marketplaces offer. Changes go through the same command
 * (`enable`, `disable`, `install`, `uninstall`, `update`).
 */
import { msg } from '@/i18n';
import { agentClaudeCli } from '@/lib/tauri';
import { parseMarketplaces, parsePluginList, type Marketplace, type PluginCatalog } from './pluginList';

export type { AvailablePlugin, InstalledPlugin, Marketplace, PluginCatalog } from './pluginList';

/** The scopes `claude plugin enable/disable/install --scope` takes. */
export const PLUGIN_SCOPES = ['user', 'project', 'local'] as const;

export async function loadPlugins(cwd: string): Promise<PluginCatalog> {
  const out = await agentClaudeCli(cwd, ['plugin', 'list', '--json', '--available']);
  if (out.code === 0) {
    try {
      return parsePluginList(JSON.parse(out.stdout));
    } catch {
      // Below: without the catalog.
    }
  }
  const plain = await agentClaudeCli(cwd, ['plugin', 'list', '--json']);
  if (plain.code !== 0) throw new Error((plain.stderr || plain.stdout || msg().agentPanels.catalog.plugins.cliFailed('claude plugin list')).trim());
  return parsePluginList(JSON.parse(plain.stdout));
}

/** Run `claude plugin <verb> <id> [--scope …]`; an error to show, or null. */
export async function pluginAction(
  cwd: string,
  verb: 'enable' | 'disable' | 'install' | 'uninstall' | 'update',
  id: string,
  scope?: string | null
): Promise<string | null> {
  const args = ['plugin', verb, id];
  // Synced and built-in plugins: Claude Code finds their scope itself.
  if (scope && (PLUGIN_SCOPES as readonly string[]).includes(scope)) args.push('--scope', scope);
  try {
    const out = await agentClaudeCli(cwd, args);
    if (out.code === 0) return null;
    return (out.stderr || out.stdout || msg().agentPanels.catalog.plugins.cliFailed(`claude plugin ${verb}`)).trim();
  } catch (e) {
    return String(e);
  }
}

/** The marketplaces plugins are installed from (`claude plugin marketplace list --json`). */
export async function loadMarketplaces(cwd: string): Promise<Marketplace[]> {
  const out = await agentClaudeCli(cwd, ['plugin', 'marketplace', 'list', '--json']);
  if (out.code !== 0) throw new Error((out.stderr || out.stdout || msg().agentPanels.catalog.plugins.cliFailed('claude plugin marketplace list')).trim());
  return parseMarketplaces(JSON.parse(out.stdout));
}

/**
 * `claude plugin marketplace add <source>` (a GitHub `owner/repo`, a URL,
 * a folder), `remove <name>`, `update [name]` (every one without a name);
 * an error to show, or null.
 */
export async function marketplaceAction(cwd: string, verb: 'add' | 'remove' | 'update', target?: string): Promise<string | null> {
  const args = ['plugin', 'marketplace', verb, ...(target ? [target] : [])];
  try {
    const out = await agentClaudeCli(cwd, args);
    if (out.code === 0) return null;
    return (out.stderr || out.stdout || msg().agentPanels.catalog.plugins.cliFailed(`claude plugin marketplace ${verb}`)).trim();
  } catch (e) {
    return String(e);
  }
}

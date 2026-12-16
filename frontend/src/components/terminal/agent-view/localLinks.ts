/**
 * Links to files in the agent's markdown (`[a.ts](src/a.ts#L3)`,
 * `file:///…`, `C:\…`). Streamdown's link hardening resolves every link
 * against a web origin and, having none, shows a relative one as
 * "[blocked]"; `file:` it drops. Such a link is carried under its own
 * scheme through both (`keepLocalLinks`, `keepLocalUrl`) and read back by
 * the link itself (`localLinkTarget`).
 */
import { defaultRehypePlugins, defaultUrlTransform, type UrlTransform } from 'streamdown';

const SCHEME = 'cortx-local:';

interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

/** A link to a file rather than to a site, a mail or an anchor. */
export function isLocalHref(href: string): boolean {
  if (!href || href.startsWith('#') || href.startsWith('//')) return false;
  if (/^file:/i.test(href) || /^[a-z]:[\\/]/i.test(href)) return true;
  return !/^[a-z][\w+.-]*:/i.test(href);
}

/** rehype: links to files put under `cortx-local:` before the hardening. */
function keepLocalLinks() {
  const walk = (node: HastNode) => {
    if (node.type === 'element' && node.tagName === 'a') {
      const href = node.properties?.href;
      if (typeof href === 'string' && isLocalHref(href)) node.properties!.href = SCHEME + encodeURIComponent(href);
    }
    node.children?.forEach(walk);
  };
  return (tree: HastNode) => walk(tree);
}

/** Streamdown's own plugins, with links to files kept through them. */
export const AGENT_REHYPE_PLUGINS = [defaultRehypePlugins.raw, defaultRehypePlugins.sanitize, keepLocalLinks, defaultRehypePlugins.harden];

/** The markdown's URL check, letting links to files through. */
export const keepLocalUrl: UrlTransform = (url, key, node) => (url.startsWith(SCHEME) ? url : defaultUrlTransform(url, key, node));

/** A link's target as written: a link to a file back from `cortx-local:`. */
export function localLinkTarget(href: string | undefined): string | undefined {
  if (!href?.startsWith(SCHEME)) return href;
  try {
    return decodeURIComponent(href.slice(SCHEME.length));
  } catch {
    return href.slice(SCHEME.length);
  }
}

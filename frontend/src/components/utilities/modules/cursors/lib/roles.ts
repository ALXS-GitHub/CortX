/** Windows' pointers, by its own names: also the names of the files and of the registry's values. */
export const ROLES = [
  'Arrow',
  'Hand',
  'IBeam',
  'Wait',
  'AppStarting',
  'No',
  'SizeAll',
  'SizeNS',
  'SizeWE',
  'SizeNWSE',
  'SizeNESW',
  'Crosshair',
  'Help',
  'NWPen',
  'UpArrow',
  'Pin',
  'Person',
] as const;

export type Role = (typeof ROLES)[number];

/**
 * What cursor packs call them: the keys of an `install.inf`, the names of
 * Windows' own files (`aero_ns.cur`), and what people name theirs. The first
 * rule that matches wins, so the narrow ones come first.
 */
const RULES: [RegExp, Role][] = [
  [/nwse|dgn-?1|diagonal.?(resize)?.?1|resize.?1|size.?1$/, 'SizeNWSE'],
  [/nesw|dgn-?2|diagonal.?(resize)?.?2|resize.?2|size.?2$/, 'SizeNESW'],
  [/size.?ns|vert|(^|_)ns($|_)/, 'SizeNS'],
  [/size.?we|horz|horiz|(^|_)ew($|_)|(^|_)we($|_)/, 'SizeWE'],
  [/size.?all|move/, 'SizeAll'],
  [/up.?arrow|alternate|(^|_)up($|_)/, 'UpArrow'],
  [/app.?starting|work|background/, 'AppStarting'],
  [/wait|busy|loading/, 'Wait'],
  [/cross|precis/, 'Crosshair'],
  [/i.?beam|beam|text/, 'IBeam'],
  [/pen|handwrit/, 'NWPen'],
  [/(^|[^a-z])no($|[^a-z])|unavail|forbid|not.?allowed/, 'No'],
  [/person/, 'Person'],
  [/location|(^|[^a-z])pin/, 'Pin'],
  [/help|question/, 'Help'],
  [/hand|link/, 'Hand'],
  [/arrow|normal|pointer|default|(^|_)select/, 'Arrow'],
];

/** The pointer a file is for, from its name. */
export function guessRole(file: string): Role | null {
  const stem = file.replace(/\.[^.]+$/, '');
  const exact = ROLES.find((r) => r.toLowerCase() === stem.toLowerCase());
  if (exact) return exact;
  const name = stem.toLowerCase().replace(/[\s.]+/g, '_');
  return RULES.find(([rule]) => rule.test(name))?.[1] ?? null;
}

/** Role → file, as a pack's `install.inf` says it (`pointer = "arrow.cur"`). */
export function readInf(text: string): Partial<Record<Role, string>> {
  const out: Partial<Record<Role, string>> = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([\w-]+)\s*=\s*"?([^"=]+\.(?:cur|ani))"?\s*$/i.exec(line);
    const role = m && guessRole(m[1]);
    if (m && role && !out[role]) out[role] = m[2].split(/[\\/]/).pop()!.trim();
  }
  return out;
}

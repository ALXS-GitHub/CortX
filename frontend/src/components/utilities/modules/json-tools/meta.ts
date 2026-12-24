import { Braces } from 'lucide-react';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'json-tools',
  name: 'JSON Formatter',
  description: 'Format, minify, sort and validate JSON, with the exact error position and a tree view. Comments allowed on request.',
  category: 'dev',
  icon: Braces,
  keywords: ['json', 'format', 'pretty', 'beautify', 'minify', 'validate', 'lint', 'jsonc', 'tree', 'sort keys'],
};

export default meta;

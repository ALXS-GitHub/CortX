import { TextCursorInput } from 'lucide-react';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'bulk-rename',
  name: 'Bulk Rename',
  description: 'Rename many files at once: search and replace, regex, case and numbering, with a live preview and undo.',
  category: 'files',
  icon: TextCursorInput,
  keywords: ['rename', 'batch', 'bulk', 'powerrename', 'files', 'regex', 'replace', 'numbering', 'extension'],
};

export default meta;

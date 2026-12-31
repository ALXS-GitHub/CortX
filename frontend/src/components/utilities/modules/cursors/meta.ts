import { MousePointer2 } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'cursors',
  get name() {
    return msg().cursors.name;
  },
  get description() {
    return msg().cursors.description;
  },
  get keywords() {
    return msg().cursors.keywords;
  },
  category: 'screen',
  icon: MousePointer2,
  windowsOnly: true,
};

export default meta;

import { Pipette } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

/** Its texts are the screen tools' (`i18n/<lang>/screen.ts`), read when shown. */
const meta: UtilityMeta = {
  id: 'color-picker',
  get name() {
    return msg().screen.modules.picker.name;
  },
  get description() {
    return msg().screen.modules.picker.description;
  },
  get keywords() {
    return msg().screen.modules.picker.keywords;
  },
  category: 'screen',
  icon: Pipette,
  screenTool: 'picker',
};

export default meta;

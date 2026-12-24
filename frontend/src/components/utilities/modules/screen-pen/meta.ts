import { PenLine } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

/** Its texts are the screen tools' (`i18n/<lang>/screen.ts`), read when shown. */
const meta: UtilityMeta = {
  id: 'screen-pen',
  get name() {
    return msg().screen.modules.draw.name;
  },
  get description() {
    return msg().screen.modules.draw.description;
  },
  get keywords() {
    return msg().screen.modules.draw.keywords;
  },
  category: 'screen',
  icon: PenLine,
  screenTool: 'draw',
};

export default meta;

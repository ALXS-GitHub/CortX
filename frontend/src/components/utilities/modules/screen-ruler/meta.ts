import { Ruler } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

/** Its texts are the screen tools' (`i18n/<lang>/screen.ts`), read when shown. */
const meta: UtilityMeta = {
  id: 'screen-ruler',
  get name() {
    return msg().screen.modules.ruler.name;
  },
  get description() {
    return msg().screen.modules.ruler.description;
  },
  get keywords() {
    return msg().screen.modules.ruler.keywords;
  },
  category: 'screen',
  icon: Ruler,
  screenTool: 'ruler',
};

export default meta;

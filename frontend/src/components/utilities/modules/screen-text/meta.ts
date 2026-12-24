import { ScanText } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

/** Its texts are the screen tools' (`i18n/<lang>/screen.ts`), read when shown. */
const meta: UtilityMeta = {
  id: 'screen-text',
  get name() {
    return msg().screen.modules.text.name;
  },
  get description() {
    return msg().screen.modules.text.description;
  },
  get keywords() {
    return msg().screen.modules.text.keywords;
  },
  category: 'screen',
  icon: ScanText,
  screenTool: 'text',
};

export default meta;

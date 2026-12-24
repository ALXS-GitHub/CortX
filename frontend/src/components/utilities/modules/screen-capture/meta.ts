import { Scan } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

/** Its texts are the screen tools' (`i18n/<lang>/screen.ts`), read when shown. */
const meta: UtilityMeta = {
  id: 'screen-capture',
  get name() {
    return msg().screen.modules.capture.name;
  },
  get description() {
    return msg().screen.modules.capture.description;
  },
  get keywords() {
    return msg().screen.modules.capture.keywords;
  },
  category: 'screen',
  icon: Scan,
  screenTool: 'capture',
};

export default meta;

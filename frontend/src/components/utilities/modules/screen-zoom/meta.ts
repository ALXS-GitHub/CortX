import { ZoomIn } from 'lucide-react';

import { msg } from '@/i18n';

import type { UtilityMeta } from '../../types';

/** Its texts are the screen tools' (`i18n/<lang>/screen.ts`), read when shown. */
const meta: UtilityMeta = {
  id: 'screen-zoom',
  get name() {
    return msg().screen.modules.zoom.name;
  },
  get description() {
    return msg().screen.modules.zoom.description;
  },
  get keywords() {
    return msg().screen.modules.zoom.keywords;
  },
  category: 'screen',
  icon: ZoomIn,
  screenTool: 'zoom',
};

export default meta;

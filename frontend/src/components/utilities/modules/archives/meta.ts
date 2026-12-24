import { FileArchive } from 'lucide-react';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'archives',
  name: 'Archives',
  description: 'Pack files and folders into a ZIP, 7z or TAR, with an optional password, or extract one. Nothing to install.',
  category: 'files',
  icon: FileArchive,
  keywords: [
    'zip',
    'unzip',
    '7z',
    '7zip',
    'tar',
    'tgz',
    'gzip',
    'xz',
    'zstd',
    'archive',
    'compress',
    'decompress',
    'extract',
    'password',
    'encrypt',
    'folder',
    'bundle',
  ],
};

export default meta;

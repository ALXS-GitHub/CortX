import { Film } from 'lucide-react';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'video-convert',
  name: 'Video',
  description: 'Make a GIF from a clip, trim it, extract its audio, compress it or convert it to another format.',
  category: 'media',
  icon: Film,
  keywords: [
    'video', 'gif', 'trim', 'cut', 'audio', 'mp3', 'ffmpeg', 'convert', 'clip',
    'compress', 'shrink', 'mp4', 'webm', 'mov', 'mkv',
  ],
};

export default meta;

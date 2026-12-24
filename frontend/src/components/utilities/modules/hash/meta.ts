import { Fingerprint } from 'lucide-react';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'hash',
  name: 'Hash & Checksum',
  description: 'MD5, SHA-1, SHA-256, SHA-384, SHA-512 and CRC32 of text or files, and a check against an expected checksum.',
  category: 'dev',
  icon: Fingerprint,
  keywords: ['hash', 'checksum', 'md5', 'sha1', 'sha256', 'sha512', 'crc32', 'digest', 'verify', 'integrity'],
};

export default meta;

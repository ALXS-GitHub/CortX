import { CalendarClock } from 'lucide-react';

import type { UtilityMeta } from '../../types';

const meta: UtilityMeta = {
  id: 'timestamp',
  name: 'Timestamp Converter',
  description: 'Turn a Unix timestamp or an ISO 8601 date into every common format and time zone, and back.',
  category: 'dev',
  icon: CalendarClock,
  keywords: ['timestamp', 'unix', 'epoch', 'date', 'time', 'iso 8601', 'rfc 2822', 'timezone', 'utc', 'week'],
};

export default meta;

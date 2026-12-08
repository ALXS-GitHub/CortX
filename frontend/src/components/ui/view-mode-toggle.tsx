import { LayoutGrid, List, Rows3 } from 'lucide-react';
import { Segmented } from '@/components/ui/Segmented';
import type { ListViewMode } from '@/types';
import { useT } from '@/i18n';


interface ViewModeToggleProps {
  value: ListViewMode;
  onChange: (value: ListViewMode) => void;
}

/** Card / list / compact switcher shared by every list screen. */
export function ViewModeToggle({ value, onChange }: ViewModeToggleProps) {
  const t = useT();
  const options = [
    { value: 'card' as const, icon: LayoutGrid, title: t.terminal.ui.cardView },
    { value: 'list' as const, icon: List, title: t.terminal.ui.listView },
    { value: 'compact' as const, icon: Rows3, title: t.terminal.ui.compactView },
  ];
  return <Segmented<ListViewMode> value={value} onChange={onChange} options={options} size="sm" />;
}

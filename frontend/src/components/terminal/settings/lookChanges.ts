/** One value a look switch changes, in words (`LookChoice.tsx`). */
export interface LookChange {
  label: string;
  from: string;
  to: string;
}

/** The rows that differ, from two readings of the same values. */
export function lookChanges(rows: LookChange[]): LookChange[] {
  return rows.filter((r) => r.from !== r.to);
}

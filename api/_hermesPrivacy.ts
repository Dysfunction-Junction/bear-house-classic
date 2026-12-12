/**
 * Per-item visibility helpers for family_data arrays and activity logs.
 * Owner-only items are hidden from every other member, superadmin included.
 */

export function ownerPrivateKey(baseKey: string, ownerMemberId: string): string {
  return `${baseKey}:owner:${ownerMemberId}`;
}

export function isOwnerPrivateKey(key: string): boolean {
  return key.includes(':owner:');
}

/**
 * The lists that can hold private Hermes items (mirrors PRIVATE_LISTS in
 * src/lib/hermesPrivate.ts). Used to read the viewer's own private items
 * back into their chat context.
 */
export const PRIVATE_CONTEXT_LISTS: { key: string; label: string }[] = [
  { key: 'household_tasks', label: 'private task' },
  { key: 'familyos_shopping', label: 'private shopping item' },
  { key: 'familyos_appointments', label: 'private appointment' },
  { key: 'family_promises', label: 'private promise' },
  { key: 'emotion_logs', label: 'private mood' },
];

export function filterVisibleFamilyItems<T>(items: T[], viewerMemberId: string | null): T[] {
  if (!Array.isArray(items)) return items;
  return items.filter((item) => {
    if (!item || typeof item !== 'object') return true;
    const row = item as { visibility?: unknown; ownerMemberId?: unknown };
    if (row.visibility !== 'owner') return true;
    if (!viewerMemberId) return false;
    return row.ownerMemberId === viewerMemberId;
  });
}

export function safeActivityText(
  action: { visibility: string; action_type?: string; payload?: Record<string, unknown> },
  verb: string,
): string {
  if (action.visibility === 'owner') {
    return `${verb} a private Hermes pickup`;
  }
  const title = typeof action.payload?.title === 'string' ? action.payload.title : 'Hermes item';
  return `${verb} "${title}"`;
}

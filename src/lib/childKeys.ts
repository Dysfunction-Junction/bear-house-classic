/**
 * What a login that is not an adult may save and read in family_data.
 *
 * Once the role has loaded, AppLayout gives a child's login KidsWorldShell, so
 * these are the keys its screens use. When a screen there starts using a new key, add it here and
 * in a new migration: the database policy "children read child keys only" holds
 * the same list, and api/_childReadScope.test.ts fails when the two differ.
 */
export const CHILD_WRITABLE_KEYS: ReadonlySet<string> = new Set([
  'household_tasks',
  'household_points',
  'quality_activities',
  'familyos_homework',
  'familyos_kid_rooms',
  'familyos_monster_den_profiles',
  'familyos_family_pets',
  'familyos_pet_feedings',
  'familyos_routine_runs',
  'familyos_member_streaks',
]);

// Every writable key must be readable. A save sends the whole value, so a child
// who could not read a list would replace it with an empty one.
export const CHILD_READABLE_KEYS: ReadonlySet<string> = new Set([
  ...CHILD_WRITABLE_KEYS,
  'reward_redemptions',
  'familyos_routines',
  'familyos_feature_flags',
]);

/**
 * Chores that only adults see. The key is in neither set above, so the database
 * policy, api/data-write.ts and src/lib/sync.ts keep it from a child's login.
 * Screens for adults join it with household_tasks through loadTasks and
 * saveTasks in src/lib/familyos.ts.
 */
export const ADULT_TASKS_KEY = 'household_adult_tasks';

/**
 * Decides which chores belong in ADULT_TASKS_KEY: those api/daily-brain.ts
 * writes, and Hermes items with the visibility "parents".
 */
export function isAdultReminder(task: unknown): boolean {
  if (!task || typeof task !== 'object') return false;
  const { source, visibility } = task as { source?: unknown; visibility?: unknown };
  return source === 'daily-brain' || source === 'daily-brain-gmail' || visibility === 'parents';
}

export function isAdultRole(role: string | null | undefined): boolean {
  return role === 'admin' || role === 'superadmin';
}

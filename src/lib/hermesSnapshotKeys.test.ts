import { ADULT_TASKS_KEY } from './childKeys';
import { describe, expect, it } from 'vitest';
import { KEYS } from './familyos';
import { HERMES_SNAPSHOT_KEYS } from '../../api/_familyKeys';

describe('Hermes snapshot storage keys', () => {
  it('matches the client household storage keys', () => {
    expect(HERMES_SNAPSHOT_KEYS).toEqual({
      tasks: KEYS.tasks,
      adultTasks: ADULT_TASKS_KEY,
      shopping: 'familyos_shopping',
      appointments: 'familyos_appointments',
      promises: KEYS.promises,
      meals: 'familyos_meals',
      routines: 'familyos_routines',
      bills: 'familyos_bills',
      pantry: 'familyos_pantry',
      kidsActivities: 'familyos_activities_kids',
      activities: KEYS.activities,
    });
  });
});

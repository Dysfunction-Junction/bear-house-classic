// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { remindersAt, saveDevicePlace } from './deviceGeofence';

describe('on-device place reminders', () => {
  afterEach(() => {
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it('reminds on the phone and does not call the network', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    saveDevicePlace({
      label: 'TEST School',
      note: 'TEST pick up the slip',
      latitude: 30.45,
      longitude: -91.15,
      radiusMeters: 300,
    });
    const near = remindersAt(30.4501, -91.1501);
    const far = remindersAt(31, -91);
    expect(near).toEqual([{ id: expect.any(String), label: 'TEST School', note: 'TEST pick up the slip' }]);
    expect(JSON.stringify(near)).not.toMatch(/30\.45|-91\.15/);
    expect(far).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

vi.mock('./_db.js', () => ({ dbGetHouseholdHA: vi.fn() }));
vi.mock('./_crypto.js', () => ({ decryptSecret: vi.fn() }));
vi.mock('./_log.js', () => ({ logInfo: vi.fn() }));

import { resolveHaConfig } from './_haConfig';
import { dbGetHouseholdHA } from './_db';
import { decryptSecret } from './_crypto';

describe('resolveHaConfig', () => {
  beforeEach(() => {
    vi.stubEnv('HOME_ASSISTANT_URL', 'https://shared.example.com');
    vi.stubEnv('HOME_ASSISTANT_TOKEN', 'shared-token');
    vi.stubEnv('HOME_ASSISTANT_HOUSEHOLD_ID', 'owner');
    vi.mocked(dbGetHouseholdHA).mockReset().mockResolvedValue({ ha_url: null, ha_token_encrypted: null });
    vi.mocked(decryptSecret).mockReset();
  });

  afterEach(() => { vi.unstubAllEnvs(); });

  const NONE = { haUrl: undefined, haToken: undefined };
  const SHARED = { haUrl: 'https://shared.example.com', haToken: 'shared-token' };

  it('gives the shared house to the household that owns it', async () => {
    expect(await resolveHaConfig('owner')).toEqual(SHARED);
  });

  it('never gives the shared house to another household', async () => {
    expect(await resolveHaConfig('household-1')).toEqual(NONE);
  });

  it.each([undefined, ''])('gives the shared house to nobody when the owner is set to "%s"', async (owner) => {
    vi.stubEnv('HOME_ASSISTANT_HOUSEHOLD_ID', owner);
    expect(await resolveHaConfig('owner')).toEqual(NONE);
  });

  it('keeps the shared house closed to another household when its own token cannot be read', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(dbGetHouseholdHA).mockResolvedValue({ ha_url: 'https://abcdef.ui.nabu.casa', ha_token_encrypted: 'enc' });
    vi.mocked(decryptSecret).mockRejectedValue(new Error('bad key'));
    expect(await resolveHaConfig('household-1')).toEqual(NONE);
    expect(await resolveHaConfig('owner')).toEqual(SHARED);
  });

  it('does not use the shared Home Assistant when the stored URL is rejected', async () => {
    vi.mocked(dbGetHouseholdHA).mockResolvedValue({
      ha_url: 'http://192.168.1.5:8123',
      ha_token_encrypted: 'enc',
    });

    const result = await resolveHaConfig('owner');

    expect(result).toEqual(NONE);
    expect(decryptSecret).not.toHaveBeenCalled();
  });

  it('uses a stored public https URL', async () => {
    vi.mocked(dbGetHouseholdHA).mockResolvedValue({
      ha_url: 'https://abcdef.ui.nabu.casa/',
      ha_token_encrypted: 'enc',
    });
    vi.mocked(decryptSecret).mockResolvedValue('tok');

    const result = await resolveHaConfig('household-1');

    expect(result).toEqual({ haUrl: 'https://abcdef.ui.nabu.casa', haToken: 'tok' });
  });
});

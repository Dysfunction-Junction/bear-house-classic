import { afterEach, describe, expect, it } from 'vitest';
import {
  isOpusAllowedRole,
  matchOpusCommand,
  OPUS_PHRASE_ENV,
  secretCommandHash,
} from './_opusCommand.js';

// Dummy stand-in phrase for tests only. The real phrase is never in the repo.
const DUMMY_PHRASE = 'open sesame friend';

afterEach(() => {
  delete process.env[OPUS_PHRASE_ENV];
});

describe('secret opus command matching', () => {
  it('matches the exact phrase against its env-stored digest', async () => {
    process.env[OPUS_PHRASE_ENV] = await secretCommandHash(DUMMY_PHRASE);
    expect(await matchOpusCommand(DUMMY_PHRASE)).toBe(true);
  });

  it('ignores case and extra whitespace', async () => {
    process.env[OPUS_PHRASE_ENV] = await secretCommandHash(DUMMY_PHRASE);
    expect(await matchOpusCommand('  Open   Sesame\nFRIEND ')).toBe(true);
  });

  it('rejects near misses', async () => {
    process.env[OPUS_PHRASE_ENV] = await secretCommandHash(DUMMY_PHRASE);
    expect(await matchOpusCommand('open sesame')).toBe(false);
    expect(await matchOpusCommand(`${DUMMY_PHRASE} please`)).toBe(false);
    expect(await matchOpusCommand('hello hermes')).toBe(false);
  });

  it('fails closed when the env digest is not set', async () => {
    expect(await matchOpusCommand(DUMMY_PHRASE)).toBe(false);
  });
});

describe('opus role gate', () => {
  it('allows admins and superadmins only', () => {
    expect(isOpusAllowedRole('admin')).toBe(true);
    expect(isOpusAllowedRole('superadmin')).toBe(true);
    expect(isOpusAllowedRole('child')).toBe(false);
    expect(isOpusAllowedRole('pet')).toBe(false);
    expect(isOpusAllowedRole(undefined)).toBe(false);
  });
});

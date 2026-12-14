import { describe, expect, it } from 'vitest';
import { consumeNativeShare, readShareFromLocation } from './hermesShareTarget';

describe('readShareFromLocation', () => {
  it('reads a share-target URL and ignores other pages', () => {
    expect(readShareFromLocation({
      pathname: '/share-target',
      search: '?title=TEST&text=TEST+practice&url=https%3A%2F%2Fexample.test%2Fa',
    })).toEqual({
      title: 'TEST',
      text: 'TEST practice',
      url: 'https://example.test/a',
    });
    expect(readShareFromLocation({ pathname: '/', search: '?text=secret' })).toBeNull();
  });

  it('does not read a native share while running on the web', async () => {
    expect(await consumeNativeShare()).toBeNull();
  });
});

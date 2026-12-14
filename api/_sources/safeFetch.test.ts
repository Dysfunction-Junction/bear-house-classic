import { describe, expect, it } from 'vitest';
import { safeFetchText, UnsafeFeedUrlError } from './safeFetch.js';

describe('safeFetchText', () => {
  it('refuses private hosts, plain http, and redirects', async () => {
    const fetchImpl = async () => {
      throw new Error('network should not be called');
    };
    await expect(safeFetchText('http://169.254.169.254/latest', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
    await expect(safeFetchText('https://127.0.0.1/secret', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
    await expect(safeFetchText('https://192.168.1.1/ics', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
  });

  it('does not follow a redirect', async () => {
    const fetchImpl = async () => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/' } });
    await expect(safeFetchText('https://feeds.example.test/cal.ics', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
  });
});

import { describe, expect, it } from 'vitest';
import { assertPublicHttpsUrl, safeFetchText, UnsafeFeedUrlError } from './safeFetch.js';

describe('safeFetchText', () => {
  it('refuses private hosts, plain http, and redirects', async () => {
    const fetchImpl = async () => {
      throw new Error('network should not be called');
    };
    await expect(safeFetchText('http://169.254.169.254/latest', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
    await expect(safeFetchText('https://127.0.0.1/secret', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
    await expect(safeFetchText('https://192.168.1.1/ics', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
  });

  it.each([
    '[::]', '[::1]', '[::ffff:127.0.0.1]', '[::ffff:10.0.0.1]', '[::127.0.0.1]', '[fc00::1]', '[fd12::1]', '[fe80::1]', '[febf::1]',
    '[ff02::1]', '[64:ff9b::10.0.0.1]', '[2002:a00:1::]', '100.64.0.1', '100.127.255.255', '0x7f.1', '2130706433',
    '198.18.0.1', '224.0.0.1', 'localhost.', 'a.localhost', 'router', 'nas.lan', 'printer.local.',
  ])('refuses %s', (host) => {
    expect(() => assertPublicHttpsUrl(`https://${host}/x`)).toThrow(UnsafeFeedUrlError);
  });

  it.each([
    'fcbarcelona.com', 'fdic.gov', 'fe80.example.com', '100.63.0.1', '100.128.0.1', '172.32.0.1', '[2606:4700::1111]', '[::ffff:8.8.8.8]',
  ])('allows %s', (host) => {
    expect(() => assertPublicHttpsUrl(`https://${host}/x`)).not.toThrow();
  });

  it('does not follow a redirect', async () => {
    const fetchImpl = async () => new Response(null, { status: 302, headers: { location: 'https://127.0.0.1/' } });
    await expect(safeFetchText('https://feeds.example.test/cal.ics', { fetchImpl: fetchImpl as typeof fetch })).rejects.toBeInstanceOf(UnsafeFeedUrlError);
  });
});

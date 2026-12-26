import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { callHaiku } from './_haiku';

const reply = (body: unknown, ok = true, status = 200) =>
  vi.mocked(fetch).mockResolvedValue({ ok, status, json: async () => body } as Response);

describe('callHaiku', () => {
  beforeEach(() => vi.stubGlobal('fetch', vi.fn()));
  afterEach(() => vi.unstubAllGlobals());

  it('reads the answer that comes after a thinking block', async () => {
    reply({ stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: 'Good ' }, { type: 'text', text: 'morning' }] });
    expect(await callHaiku('hi', 'sk-ant-test')).toBe('Good morning');
  });

  it('leaves room for thinking and asks for little of it', async () => {
    reply({ content: [{ type: 'text', text: 'ok' }] });
    await callHaiku('hi', 'sk-ant-test');
    const body = JSON.parse(String(vi.mocked(fetch).mock.calls[0][1]?.body));
    expect(body.max_tokens).toBe(4096);
    expect(body.output_config).toEqual({ effort: 'low' });
  });

  it('fails instead of returning a blank or cut-off answer', async () => {
    reply({ stop_reason: 'refusal', content: [{ type: 'thinking', thinking: '' }] });
    await expect(callHaiku('hi', 'sk-ant-test')).rejects.toThrow('no answer (refusal)');
    reply({ stop_reason: 'max_tokens', content: [{ type: 'text', text: '[{"na' }] });
    await expect(callHaiku('hi', 'sk-ant-test')).rejects.toThrow('cut off');
  });

  it('passes on the error from Claude', async () => {
    reply({ error: { message: 'Overloaded' } }, false, 529);
    await expect(callHaiku('hi', 'sk-ant-test')).rejects.toThrow('Overloaded');
  });
});

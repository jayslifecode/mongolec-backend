import { listPublishedTemplates, getTemplate, sendBatch } from '@/libs/resend-templates';

function mockFetch(...responses: Array<{ status?: number; body: unknown }>): jest.SpyInstance {
  const queue = [...responses];
  return jest.spyOn(global, 'fetch').mockImplementation(async () => {
    const next = queue.shift() ?? { body: {} };
    const status = next.status ?? 200;
    return { ok: status >= 200 && status < 300, status, json: async () => next.body } as Response;
  });
}

describe('resend templates client', () => {
  beforeEach(() => {
    process.env.RESEND_API_KEY = 'send-key';
    process.env.RESEND_TEMPLATES_API_KEY = 'full-key';
  });
  afterEach(() => {
    delete process.env.RESEND_API_KEY;
    delete process.env.RESEND_TEMPLATES_API_KEY;
  });

  it('lists only published templates, paging with the after cursor, using the full-access key', async () => {
    const spy = mockFetch(
      {
        body: {
          data: [
            { id: 'a', name: 'A', alias: 'a1', status: 'published', updated_at: '2026-01-01T00:00:00Z' },
            { id: 'b', name: 'B', status: 'draft' },
          ],
          has_more: true,
        },
      },
      { body: { data: [{ id: 'c', name: 'C', status: 'published' }], has_more: false } }
    );
    const result = await listPublishedTemplates();
    expect(result.map(t => t.id)).toEqual(['a', 'c']);
    expect(result[0].alias).toBe('a1');
    expect(String(spy.mock.calls[1][0])).toContain('after=b');
    expect((spy.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer full-key' });
  });

  it('falls back to RESEND_API_KEY when no templates key is set', async () => {
    delete process.env.RESEND_TEMPLATES_API_KEY;
    const spy = mockFetch({ body: { data: [] } });
    await listPublishedTemplates();
    expect((spy.mock.calls[0][1] as RequestInit).headers).toMatchObject({ Authorization: 'Bearer send-key' });
  });

  it('throws a generic client-safe error when Resend refuses the key', async () => {
    mockFetch({ status: 401, body: { name: 'restricted_api_key', message: 'This API key is restricted' } });
    const error = await listPublishedTemplates().catch((e: Error) => e);
    expect((error as Error).message).toBe('Could not load templates from Resend.');
    expect((error as Error).message).not.toMatch(/restricted/);
  });

  it('reads a template with its variable keys, and returns null on 404', async () => {
    mockFetch({
      body: { id: 't', name: 'T', subject: 'Hi', html: '<p/>', status: 'published', variables: [{ key: 'RECIPIENT_NAME' }] },
    });
    expect(await getTemplate('t')).toEqual({
      id: 't', name: 'T', subject: 'Hi', html: '<p/>', status: 'published', variables: ['RECIPIENT_NAME'],
    });
    mockFetch({ status: 404, body: {} });
    expect(await getTemplate('nope')).toBeNull();
  });

  it('sendBatch returns ids in order on success', async () => {
    const spy = mockFetch({ body: { data: [{ id: 'r1' }, { id: 'r2' }] } });
    const result = await sendBatch([], 'key-1');
    expect(result).toEqual({ ok: true, ids: ['r1', 'r2'] });
    expect((spy.mock.calls[0][1] as RequestInit).headers).toMatchObject({ 'Idempotency-Key': 'key-1' });
  });

  it('sendBatch flags 429 as stop and other errors as not stop', async () => {
    mockFetch({ status: 429, body: { name: 'daily_quota_exceeded', message: 'Daily quota hit' } });
    expect(await sendBatch([])).toEqual({ ok: false, error: 'Daily quota hit', stop: true, status: 429 });
    mockFetch({ status: 422, body: { message: 'bad variable' } });
    expect(await sendBatch([])).toEqual({ ok: false, error: 'bad variable', stop: false, status: 422 });
  });

  it('does not name env vars when no key is configured', async () => {
    delete process.env.RESEND_TEMPLATES_API_KEY;
    delete process.env.RESEND_API_KEY;
    const error = await listPublishedTemplates().catch((e: Error) => e);
    expect((error as Error).message).not.toMatch(/RESEND_/);
  });

  it('sendBatch never throws on network failure', async () => {
    jest.spyOn(global, 'fetch').mockRejectedValue(new Error('boom'));
    expect(await sendBatch([])).toEqual({ ok: false, error: 'boom', stop: false });
  });
});

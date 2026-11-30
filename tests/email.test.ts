describe('sendEmail', () => {
  const originalApiKey = process.env.RESEND_API_KEY;
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env.RESEND_API_KEY = originalApiKey;
    global.fetch = originalFetch;
    jest.resetModules();
  });

  it('returns sent:false without calling fetch when RESEND_API_KEY is not set', async () => {
    delete process.env.RESEND_API_KEY;
    const fetchMock = jest.fn();
    global.fetch = fetchMock as any;

    const { sendEmail } = await import('../src/libs/email');
    const result = await sendEmail({ to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>' });

    expect(result).toEqual({ sent: false, reason: 'RESEND_API_KEY not set' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('calls the Resend API with a bearer token when RESEND_API_KEY is set', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ id: 'email-123' }),
    });
    global.fetch = fetchMock as any;

    const { sendEmail } = await import('../src/libs/email');
    const result = await sendEmail({ to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>' });

    expect(fetchMock).toHaveBeenCalledWith(
      'https://api.resend.com/emails',
      expect.objectContaining({
        method: 'POST',
        headers: expect.objectContaining({ Authorization: 'Bearer test-key' }),
      })
    );
    expect(result).toEqual({ sent: true, id: 'email-123' });
  });

  it('never throws when the Resend API call fails', async () => {
    process.env.RESEND_API_KEY = 'test-key';
    const fetchMock = jest.fn().mockRejectedValue(new Error('network down'));
    global.fetch = fetchMock as any;

    const { sendEmail } = await import('../src/libs/email');
    const result = await sendEmail({ to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>' });

    expect(result.sent).toBe(false);
    expect(result.reason).toBe('network down');
  });
});

describe('sender and recipient addresses', () => {
  const saved = {
    key: process.env.RESEND_API_KEY,
    from: process.env.EMAIL_FROM_ADDRESS,
    notify: process.env.ADMIN_NOTIFY_EMAIL,
  };
  const originalFetch = global.fetch;

  afterEach(() => {
    process.env.RESEND_API_KEY = saved.key;
    process.env.EMAIL_FROM_ADDRESS = saved.from;
    process.env.ADMIN_NOTIFY_EMAIL = saved.notify;
    global.fetch = originalFetch;
    jest.resetModules();
  });

  async function sentFrom(brand?: 'rally' | 'mec'): Promise<string> {
    process.env.RESEND_API_KEY = 'test-key';
    const fetchMock = jest.fn().mockResolvedValue({ ok: true, json: async () => ({ id: 'e1' }) });
    global.fetch = fetchMock as any;
    const { sendEmail } = await import('../src/libs/email');
    await sendEmail({ to: 'a@example.com', subject: 'Hi', html: '<p>Hi</p>', ...(brand && { brand }) });
    return JSON.parse(fetchMock.mock.calls[0][1].body).from;
  }

  it('sends rally emails as "Rally for Rangers" from info@mongolec.org by default', async () => {
    delete process.env.EMAIL_FROM_ADDRESS;
    expect(await sentFrom()).toBe('Rally for Rangers <info@mongolec.org>');
  });

  it('sends merch emails as "Mongol Ecology Center"', async () => {
    delete process.env.EMAIL_FROM_ADDRESS;
    expect(await sentFrom('mec')).toBe('Mongol Ecology Center <info@mongolec.org>');
  });

  it('EMAIL_FROM_ADDRESS changes the address but keeps the brand name', async () => {
    process.env.EMAIL_FROM_ADDRESS = 'hello@example.org';
    expect(await sentFrom('mec')).toBe('Mongol Ecology Center <hello@example.org>');
  });

  it('admin notifications go to info@mongolec.org unless ADMIN_NOTIFY_EMAIL is set', async () => {
    delete process.env.ADMIN_NOTIFY_EMAIL;
    const { getAdminNotifyEmail } = await import('../src/libs/email');
    expect(getAdminNotifyEmail()).toBe('info@mongolec.org');

    jest.resetModules();
    process.env.ADMIN_NOTIFY_EMAIL = 'team@example.org';
    const reloaded = await import('../src/libs/email');
    expect(reloaded.getAdminNotifyEmail()).toBe('team@example.org');
  });
});

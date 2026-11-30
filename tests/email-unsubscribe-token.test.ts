import {
  signUnsubscribeToken,
  verifyUnsubscribeToken,
  unsubscribeUrl,
} from '@/libs/email-campaigns/unsubscribe-token';

describe('unsubscribe token', () => {
  it('round-trips tenant and email', () => {
    const token = signUnsubscribeToken('t1', 'Ann@Example.com');
    expect(verifyUnsubscribeToken(token)).toEqual({ tenantId: 't1', email: 'ann@example.com' });
  });

  it('rejects a tampered payload', () => {
    const token = signUnsubscribeToken('t1', 'a@b.com');
    const [, sig] = token.split('.');
    const forgedPayload = Buffer.from('t2:a@b.com').toString('base64url');
    expect(verifyUnsubscribeToken(`${forgedPayload}.${sig}`)).toBeNull();
  });

  it('rejects garbage and empty tokens', () => {
    expect(verifyUnsubscribeToken('')).toBeNull();
    expect(verifyUnsubscribeToken('nodot')).toBeNull();
    expect(verifyUnsubscribeToken('a.b')).toBeNull();
  });

  it('builds the URL from PUBLIC_API_URL or the production default', () => {
    delete process.env.PUBLIC_API_URL;
    expect(unsubscribeUrl('t1', 'a@b.com')).toMatch(/^https:\/\/api\.mongolec\.org\/email\/unsubscribe\?t=/);
    process.env.PUBLIC_API_URL = 'http://localhost:4000/';
    expect(unsubscribeUrl('t1', 'a@b.com')).toMatch(/^http:\/\/localhost:4000\/email\/unsubscribe\?t=/);
    delete process.env.PUBLIC_API_URL;
  });
});

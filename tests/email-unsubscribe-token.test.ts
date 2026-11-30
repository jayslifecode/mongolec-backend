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

describe('unsubscribe token key', () => {
  const originalJwt = process.env.JWT_SECRET;
  afterEach(() => {
    process.env.JWT_SECRET = originalJwt;
    delete process.env.UNSUBSCRIBE_SECRET;
  });

  it('is not the raw JWT_SECRET: a token signed directly with it is rejected', () => {
    const { createHmac } = require('crypto');
    const payload = Buffer.from('t1:a@b.com').toString('base64url');
    const naive = createHmac('sha256', process.env.JWT_SECRET).update(payload).digest('base64url');
    expect(verifyUnsubscribeToken(`${payload}.${naive}`)).toBeNull();
  });

  it('uses UNSUBSCRIBE_SECRET when set, so tokens differ from the derived key', () => {
    const derived = signUnsubscribeToken('t1', 'a@b.com');
    process.env.UNSUBSCRIBE_SECRET = 'a-dedicated-unsubscribe-secret-value';
    const dedicated = signUnsubscribeToken('t1', 'a@b.com');
    expect(dedicated).not.toBe(derived);
    expect(verifyUnsubscribeToken(dedicated)).not.toBeNull();
    expect(verifyUnsubscribeToken(derived)).toBeNull();
  });

  it('throws instead of signing with an empty key when no secret exists', () => {
    delete process.env.JWT_SECRET;
    delete process.env.UNSUBSCRIBE_SECRET;
    expect(() => signUnsubscribeToken('t1', 'a@b.com')).toThrow(/secret/i);
    expect(() => verifyUnsubscribeToken('a.b')).toThrow(/secret/i);
  });
});

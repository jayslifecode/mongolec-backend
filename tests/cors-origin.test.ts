import { isOriginAllowed } from '../src/utils/cors-origin';

const allowed = (origin: string | undefined, env: string[] = [], isProduction = true) =>
  isOriginAllowed(origin, { envOrigins: env, isProduction });

describe('isOriginAllowed', () => {
  it.each([
    'https://admin.mongolec.org',
    'https://rallyforrangers.org',
    'https://www.rallyforrangers.org',
    'https://merch.mongolec.org',
    'https://mongolec.org',
    'https://www.mongolec.org',
  ])('allows the known origin %s', origin => {
    expect(allowed(origin)).toBe(true);
  });

  it('allows requests without an Origin header (server-to-server)', () => {
    expect(allowed(undefined)).toBe(true);
  });

  it.each([
    'http://admin.mongolec.org',
    'https://evil.mongolec.org',
    'https://mongolec.org.evil.com',
    'https://evilmongolec.org',
    'https://admin.mongolec.org.evil.com',
    'null',
  ])('rejects %s', origin => {
    expect(allowed(origin)).toBe(false);
  });

  it('adds origins from CORS_ORIGIN, trimmed', () => {
    expect(allowed('https://new.example.org', [' https://new.example.org '])).toBe(true);
    expect(allowed('https://other.example.org', ['https://new.example.org'])).toBe(false);
  });

  it('allows localhost only outside production', () => {
    expect(allowed('http://localhost:3000', [], false)).toBe(true);
    expect(allowed('http://localhost:3000', [], true)).toBe(false);
    expect(allowed('http://localhost:3000', ['http://localhost:3000'], true)).toBe(true);
  });
});

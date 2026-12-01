import bcrypt from 'bcryptjs';
import { parse } from 'graphql';
import { authMutations } from '../src/graphql/resolvers/mutations/auth';
import {
  countAuthRootFields,
  authRootFieldLimitPlugin,
} from '../src/graphql/plugins/auth-root-field-limit';

const mockThrottle: { checks: unknown[][]; failures: unknown[][]; clears: unknown[][]; blocked: boolean } = {
  checks: [], failures: [], clears: [], blocked: false,
};
jest.mock('../src/libs/login-throttle', () => ({
  assertLoginAllowed: async (...args: unknown[]) => {
    mockThrottle.checks.push(args);
    if (mockThrottle.blocked) throw new Error('RATE_LIMITED');
  },
  recordLoginFailure: async (...args: unknown[]) => {
    mockThrottle.failures.push(args);
  },
  clearLoginFailures: async (...args: unknown[]) => {
    mockThrottle.clears.push(args);
  },
}));

function ctx(user: any = null) {
  return {
    prisma: { user: { findFirst: jest.fn().mockResolvedValue(user), update: jest.fn() } },
    res: { cookie: jest.fn() },
    req: { ip: '9.9.9.9' },
  } as any;
}

beforeEach(() => {
  mockThrottle.checks.length = 0;
  mockThrottle.failures.length = 0;
  mockThrottle.clears.length = 0;
  mockThrottle.blocked = false;
});

describe('login throttling and timing', () => {
  it('checks the throttle with the lower-cased email and the client IP before the DB lookup', async () => {
    const c = ctx();
    await expect(authMutations.login({}, { email: 'Bob@X.org', password: 'p' }, c)).rejects.toThrow();
    expect(mockThrottle.checks[0]).toEqual(['bob@x.org', '9.9.9.9']);
  });

  it('records a failure for a wrong email or password', async () => {
    await expect(authMutations.login({}, { email: 'a@b.c', password: 'p' }, ctx())).rejects.toThrow();
    expect(mockThrottle.failures).toEqual([['a@b.c', '9.9.9.9']]);
  });

  it('stops when the throttle trips, without querying the database', async () => {
    mockThrottle.blocked = true;
    const c = ctx();
    await expect(authMutations.login({}, { email: 'a@b.c', password: 'p' }, c)).rejects.toThrow('RATE_LIMITED');
    expect(c.prisma.user.findFirst).not.toHaveBeenCalled();
  });

  it('clears the failures after a successful sign-in', async () => {
    const hash = await bcrypt.hash('right', 4);
    const user = { id: 'u1', email: 'a@b.c', password: hash, tenantId: 't1', tenant: { status: 'ACTIVE' } };
    const c = ctx(user);
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-test-secret-test-secret';
    await authMutations.login({}, { email: 'a@b.c', password: 'right' }, c).catch(() => undefined);
    expect(mockThrottle.clears).toEqual([['a@b.c', '9.9.9.9']]);
    expect(mockThrottle.failures).toEqual([]);
  });

  it('runs a bcrypt compare even when the user does not exist', async () => {
    const spy = jest.spyOn(bcrypt, 'compare').mockResolvedValue(false as never);
    await expect(authMutations.login({}, { email: 'no@one.org', password: 'p' }, ctx(null))).rejects.toThrow(
      'Invalid credentials'
    );
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('auth root field limit', () => {
  const count = (q: string) => countAuthRootFields(parse(q));

  it('counts aliased logins', () => {
    expect(count('mutation { a: login(email:"x",password:"y"){success} b: login(email:"x",password:"z"){success} }')).toBe(2);
  });
  it('counts across fragments', () => {
    expect(count('mutation { ...F login(email:"x",password:"y"){success} } fragment F on Mutation { forgotPassword(email:"x"){success} }')).toBe(2);
  });
  it('ignores other fields', () => {
    expect(count('mutation { logout { success } } query { me { id } }')).toBe(0);
  });

  it('plugin rejects a document with more than one auth root field', async () => {
    const plugin: any = authRootFieldLimitPlugin();
    const hooks = await plugin.requestDidStart();
    const document = parse('mutation { a: login(email:"x",password:"y"){success} b: login(email:"x",password:"z"){success} }');
    await expect(hooks.didResolveOperation({ document })).rejects.toThrow(/at most one/i);
    const ok = parse('mutation { login(email:"x",password:"y"){success} }');
    await expect(hooks.didResolveOperation({ document: ok })).resolves.toBeUndefined();
  });
});

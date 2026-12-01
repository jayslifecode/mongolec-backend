import {
  assertLoginAllowed,
  clearLoginFailures,
  createMemoryCounterStore,
  recordLoginFailure,
  LOGIN_FAILURES_PER_EMAIL_AND_IP,
  LOGIN_FAILURES_PER_IP,
} from '../src/libs/login-throttle';

async function fail(times: number, email: string, ip: string, store: ReturnType<typeof createMemoryCounterStore>) {
  for (let i = 0; i < times; i++) await recordLoginFailure(email, ip, store);
}

describe('login throttle', () => {
  it('blocks an email from one IP after 10 failed attempts', async () => {
    const store = createMemoryCounterStore();
    await fail(LOGIN_FAILURES_PER_EMAIL_AND_IP - 1, 'a@b.org', '1.1.1.1', store);
    await expect(assertLoginAllowed('a@b.org', '1.1.1.1', store)).resolves.toBeUndefined();
    await recordLoginFailure('A@B.org', '1.1.1.1', store);
    await expect(assertLoginAllowed('a@b.org', '1.1.1.1', store)).rejects.toThrow(/Too many failed sign-in/);
  });

  it('an attacker elsewhere cannot lock the real person out', async () => {
    const store = createMemoryCounterStore();
    await fail(LOGIN_FAILURES_PER_EMAIL_AND_IP, 'admin@x.org', '6.6.6.6', store);
    await expect(assertLoginAllowed('admin@x.org', '6.6.6.6', store)).rejects.toThrow();
    await expect(assertLoginAllowed('admin@x.org', '2.2.2.2', store)).resolves.toBeUndefined();
  });

  it('a successful sign-in clears that email\'s failures', async () => {
    const store = createMemoryCounterStore();
    await fail(LOGIN_FAILURES_PER_EMAIL_AND_IP - 1, 'a@b.org', '1.1.1.1', store);
    await clearLoginFailures('a@b.org', '1.1.1.1', store);
    await fail(LOGIN_FAILURES_PER_EMAIL_AND_IP - 1, 'a@b.org', '1.1.1.1', store);
    await expect(assertLoginAllowed('a@b.org', '1.1.1.1', store)).resolves.toBeUndefined();
  });

  it('caps password spraying across many emails from one IP', async () => {
    const store = createMemoryCounterStore();
    for (let i = 0; i < LOGIN_FAILURES_PER_IP; i++) await recordLoginFailure(`user${i}@x.org`, '9.9.9.9', store);
    await expect(assertLoginAllowed('someone-new@x.org', '9.9.9.9', store)).rejects.toThrow();
  });

  it('checking does not count as an attempt (successful sign-ins never add up)', async () => {
    const store = createMemoryCounterStore();
    for (let i = 0; i < 50; i++) await assertLoginAllowed('a@b.org', '1.1.1.1', store);
    await expect(assertLoginAllowed('a@b.org', '1.1.1.1', store)).resolves.toBeUndefined();
  });
});

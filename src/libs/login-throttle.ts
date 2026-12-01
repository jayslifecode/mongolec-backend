import { GraphQLError } from 'graphql';
import { redisClient } from '@/database/redis';
import { createLogger } from '@/utils/logger';

const logger = createLogger('LOGIN_THROTTLE');

/**
 * Brute-force protection for sign-in that cannot be used to lock someone else out:
 * - only FAILED attempts count, and a successful sign-in clears that email's counter;
 * - the per-account counter is keyed on email AND client IP, so guessing a colleague's
 *   password from elsewhere does not block them;
 * - a per-IP counter caps password spraying across many emails;
 * - fixed windows: the expiry is set on the first failure only, so retrying while blocked
 *   does not extend the block.
 */
export const LOGIN_FAILURES_PER_EMAIL_AND_IP = 10;
export const LOGIN_FAILURES_PER_IP = 30;
export const LOGIN_WINDOW_SEC = 15 * 60;

export interface CounterStore {
  get(key: string): Promise<number>;
  increment(key: string, windowSec: number): Promise<number>;
  remove(key: string): Promise<void>;
}

/** A counter store in this process's memory (also used by tests). */
export function createMemoryCounterStore(): CounterStore {
  const counters = new Map<string, { count: number; resetAt: number }>();
  return {
    async get(key) {
      const entry = counters.get(key);
      return entry && entry.resetAt > Date.now() ? entry.count : 0;
    },
    async increment(key, windowSec) {
      const now = Date.now();
      const entry = counters.get(key);
      const next =
        entry && entry.resetAt > now
          ? { ...entry, count: entry.count + 1 }
          : { count: 1, resetAt: now + windowSec * 1000 };
      counters.set(key, next);
      return next.count;
    },
    async remove(key) {
      counters.delete(key);
    },
  };
}

const memoryStore = createMemoryCounterStore();

const redisStore: CounterStore = {
  async get(key) {
    const value = await redisClient.getClient().get(key);
    return value ? Number(value) || 0 : 0;
  },
  async increment(key, windowSec) {
    const results = await redisClient
      .getClient()
      .pipeline()
      .incr(key)
      .expire(key, windowSec, 'NX')
      .exec();
    return Number(results?.[0]?.[1] ?? 0);
  },
  async remove(key) {
    await redisClient.getClient().del(key);
  },
};

/** Redis when it is up, otherwise this process's memory (one server, so still effective). */
async function withStore<T>(run: (store: CounterStore) => Promise<T>): Promise<T> {
  if (redisClient.isHealthy()) {
    try {
      return await run(redisStore);
    } catch (error) {
      logger.error('Redis login throttle error, using memory', error instanceof Error ? error : undefined);
    }
  }
  return run(memoryStore);
}

const emailKey = (email: string, ip: string) => `login-fail:email:${email.toLowerCase()}:${ip}`;
const ipKey = (ip: string) => `login-fail:ip:${ip}`;

function tooMany(): GraphQLError {
  return new GraphQLError('Too many failed sign-in attempts. Please wait 15 minutes and try again.', {
    extensions: { code: 'RATE_LIMITED' },
  });
}

export async function assertLoginAllowed(
  email: string,
  ip: string,
  store?: CounterStore
): Promise<void> {
  const check = async (s: CounterStore) => {
    const [forEmail, forIp] = await Promise.all([s.get(emailKey(email, ip)), s.get(ipKey(ip))]);
    if (forEmail >= LOGIN_FAILURES_PER_EMAIL_AND_IP || forIp >= LOGIN_FAILURES_PER_IP) throw tooMany();
  };
  return store ? check(store) : withStore(check);
}

export async function recordLoginFailure(email: string, ip: string, store?: CounterStore): Promise<void> {
  const record = async (s: CounterStore) => {
    await s.increment(emailKey(email, ip), LOGIN_WINDOW_SEC);
    await s.increment(ipKey(ip), LOGIN_WINDOW_SEC);
  };
  return store ? record(store) : withStore(record);
}

export async function clearLoginFailures(email: string, ip: string, store?: CounterStore): Promise<void> {
  const clear = (s: CounterStore) => s.remove(emailKey(email, ip));
  return store ? clear(store) : withStore(clear);
}

import { createHmac, timingSafeEqual } from 'crypto';
import { createLogger } from '@/utils/logger';

const DEFAULT_PUBLIC_API_URL = 'https://api.mongolec.org';

export interface UnsubscribeSubject {
  tenantId: string;
  email: string;
}

const KEY_DERIVATION_LABEL = 'unsubscribe-v1';
const logger = createLogger('UNSUBSCRIBE_TOKEN');

/**
 * UNSUBSCRIBE_SECRET when set; otherwise a key derived from JWT_SECRET so the raw JWT secret is
 * never used to sign links. Throws (never signs with an empty key) when neither exists.
 */
function signingKey(): string | Buffer {
  const dedicated = process.env.UNSUBSCRIBE_SECRET;
  if (dedicated) return dedicated;
  const jwtSecret = process.env.JWT_SECRET;
  if (!jwtSecret) {
    logger.error('No signing secret configured for unsubscribe links (UNSUBSCRIBE_SECRET / JWT_SECRET)');
    throw new Error('Unsubscribe signing secret is not configured');
  }
  return createHmac('sha256', jwtSecret).update(KEY_DERIVATION_LABEL).digest();
}

function sign(payload: string): string {
  return createHmac('sha256', signingKey()).update(payload).digest('base64url');
}

/** base64url("tenantId:email") + "." + HMAC-SHA256 (keyed with JWT_SECRET). */
export function signUnsubscribeToken(tenantId: string, email: string): string {
  const payload = Buffer.from(`${tenantId}:${email.trim().toLowerCase()}`).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

/** Returns the tenant and email a token was issued for, or null when it is malformed or forged. */
export function verifyUnsubscribeToken(token: string): UnsubscribeSubject | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const [payload, signature] = parts;
  const expected = Buffer.from(sign(payload));
  const actual = Buffer.from(signature);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;

  const decoded = Buffer.from(payload, 'base64url').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator <= 0 || separator === decoded.length - 1) return null;
  return { tenantId: decoded.slice(0, separator), email: decoded.slice(separator + 1) };
}

export function unsubscribeUrl(tenantId: string, email: string): string {
  const base = (process.env.PUBLIC_API_URL || DEFAULT_PUBLIC_API_URL).replace(/\/+$/, '');
  return `${base}/email/unsubscribe?t=${signUnsubscribeToken(tenantId, email)}`;
}

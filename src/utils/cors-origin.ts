/** Origins that may call the API with credentials, always over https. */
const KNOWN_ORIGINS: readonly string[] = [
  'https://admin.mongolec.org',
  'https://rallyforrangers.org',
  'https://www.rallyforrangers.org',
  'https://merch.mongolec.org',
  'https://mongolec.org',
  'https://www.mongolec.org',
];

const LOCAL_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/;

export interface CorsOriginOptions {
  /** Comma-separated CORS_ORIGIN entries, already split. */
  envOrigins: readonly string[];
  isProduction: boolean;
}

/**
 * Exact-match allow-list: the known origins plus CORS_ORIGIN. Localhost is allowed outside
 * production only. A missing Origin (curl, server-to-server) is allowed; browsers always send one.
 */
export function isOriginAllowed(origin: string | undefined, options: CorsOriginOptions): boolean {
  if (!origin) return true;
  if (KNOWN_ORIGINS.includes(origin)) return true;
  if (options.envOrigins.some(entry => entry.trim() === origin)) return true;
  return !options.isProduction && LOCAL_DEV_ORIGIN.test(origin);
}

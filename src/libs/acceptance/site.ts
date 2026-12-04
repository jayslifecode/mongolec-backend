/**
 * Where the public Rally for Rangers site lives, for acceptance links. RFR_SITE_URL overrides it.
 * (The old default, rally-for-rangers-website.vercel.app, stopped serving once the domain moved
 * on 2026-11-30, so every emailed link 404'd.)
 */
export const DEFAULT_RFR_SITE_URL = 'https://rallyforrangers.org';

export function getRfrSiteUrl(): string {
  return (process.env.RFR_SITE_URL || DEFAULT_RFR_SITE_URL).replace(/\/+$/, '');
}

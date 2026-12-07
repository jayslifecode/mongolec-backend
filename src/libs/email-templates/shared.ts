/**
 * Shared HTML escaping and layout helpers for the email templates.
 * Brand: dark header (#1a110a) with the project name, orange accent (#e05e28):
 * "RALLY FOR RANGERS" (default) or "MONGOL ECOLOGY CENTER" (merch shop).
 */

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Subjects and preview lines are one line: line breaks (e.g. typed into a name) become spaces. */
export function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ').trim();
}

export type EmailLayoutBrand = 'rally' | 'mec';

export interface EmailLayoutOptions {
  preheading: string;
  bodyHtml: string;
  brand?: EmailLayoutBrand;
}

interface BrandIdentity {
  name: string;
  /** Hosted on the brand's own site; email clients load it by URL. */
  logoUrl: string;
  logoWidth: number;
  wordmark: string;
  website: string;
  websiteUrl: string;
}

const BRANDS: Record<EmailLayoutBrand, BrandIdentity> = {
  rally: {
    name: 'Rally for Rangers',
    logoUrl: 'https://rallyforrangers.org/rally-for-rangers-logo-320.png',
    logoWidth: 44,
    wordmark: 'RALLY <span style="color:#e05e28;">FOR</span> RANGERS',
    website: 'rallyforrangers.org',
    websiteUrl: 'https://rallyforrangers.org',
  },
  mec: {
    name: 'Mongol Ecology Center',
    logoUrl: 'https://merch.mongolec.org/brand/mec-logo-en-white.png',
    logoWidth: 92,
    wordmark: 'MONGOL <span style="color:#e05e28;">ECOLOGY</span> CENTER',
    website: 'mongolec.org',
    websiteUrl: 'https://mongolec.org',
  },
};

const CONTACT_EMAIL = 'info@mongolec.org';
const OFFICE = 'Ulaanbaatar, Mongolia';

export function renderEmailLayout({ preheading, bodyHtml, brand = 'rally' }: EmailLayoutOptions): string {
  const b = BRANDS[brand];
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="color-scheme" content="light only" />
    <title>${escapeHtml(b.name)}</title>
  </head>
  <body style="margin:0;padding:0;background-color:#f5f0e8;font-family:Helvetica,Arial,sans-serif;color:#1a110a;-webkit-text-size-adjust:100%;">
    <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheading)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f0e8;padding:28px 12px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background-color:#ffffff;border-radius:8px;overflow:hidden;border:1px solid #e6dccd;">
            <tr>
              <td style="background-color:#1a110a;padding:22px 32px;">
                <table role="presentation" cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="vertical-align:middle;padding-right:14px;">
                      <a href="${b.websiteUrl}" style="text-decoration:none;"><img src="${b.logoUrl}" width="${b.logoWidth}" alt="${escapeHtml(b.name)}" style="display:block;border:0;height:auto;max-width:${b.logoWidth}px;" /></a>
                    </td>
                    <td style="vertical-align:middle;color:#f5f0e8;font-size:17px;font-weight:bold;letter-spacing:2px;">
                      ${b.wordmark}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
            <tr>
              <td style="height:4px;line-height:4px;font-size:0;background-color:#e05e28;">&nbsp;</td>
            </tr>
            <tr>
              <td style="padding:32px 32px 28px;font-size:15px;line-height:1.65;color:#1a110a;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px 24px;background-color:#ebe3d6;font-size:12px;line-height:1.6;color:#4a3d33;">
                <strong style="color:#1a110a;">${escapeHtml(b.name)}</strong><br />
                ${escapeHtml(OFFICE)} &middot;
                <a href="${b.websiteUrl}" style="color:#a8441c;text-decoration:none;">${b.website}</a> &middot;
                <a href="mailto:${CONTACT_EMAIL}" style="color:#a8441c;text-decoration:none;">${CONTACT_EMAIL}</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export function renderButton(label: string, href: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:20px;padding:13px 26px;background-color:#e05e28;color:#ffffff;text-decoration:none;font-weight:bold;font-size:14px;letter-spacing:0.5px;border-radius:6px;">${escapeHtml(label)} &rarr;</a>`;
}

const DEFAULT_ADMIN_URL = 'https://admin.mongolec.org';

/** A link into the admin dashboard; ADMIN_URL overrides the host. */
export function adminUrl(path: string): string {
  const base = (process.env.ADMIN_URL || DEFAULT_ADMIN_URL).replace(/\/+$/, '');
  return `${base}${path.startsWith('/') ? path : `/${path}`}`;
}

function capitalise(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/**
 * Stored form answers come as plain strings, as `{ description }` objects (the website's
 * long-text questions) or as small objects / lists; this flattens them to one readable line.
 */
export function readableAnswer(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) return value.map(readableAnswer).filter(Boolean).join(', ');
  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    if (typeof record.description === 'string') return record.description.trim();
    return Object.entries(record)
      .map(([key, entry]) => [key, readableAnswer(entry)] as const)
      .filter(([, text]) => text)
      .map(([key, text]) => `${capitalise(key)}: ${text}`)
      .join(' · ');
  }
  return '';
}

/** Label / value rows for admin notifications; blank values are left out, values are escaped. */
export function renderDetailsTable(rows: ReadonlyArray<readonly [string, string]>): string {
  const cells = rows
    .filter(([, value]) => value.trim() !== '')
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#6b5d52;vertical-align:top;white-space:nowrap;">${escapeHtml(label)}</td>` +
        `<td style="padding:6px 0;vertical-align:top;white-space:pre-line;">${escapeHtml(value)}</td></tr>`
    )
    .join('');
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%;font-size:14px;line-height:1.5;">${cells}</table>`;
}

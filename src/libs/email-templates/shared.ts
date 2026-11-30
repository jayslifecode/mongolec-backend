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

export type EmailLayoutBrand = 'rally' | 'mec';

export interface EmailLayoutOptions {
  preheading: string;
  bodyHtml: string;
  brand?: EmailLayoutBrand;
}

const BRAND_HEADER: Record<EmailLayoutBrand, string> = {
  rally: 'RALLY <span style="color:#e05e28;">FOR</span> RANGERS',
  mec: 'MONGOL <span style="color:#e05e28;">ECOLOGY</span> CENTER',
};

const BRAND_FOOTER: Record<EmailLayoutBrand, string> = {
  rally: 'Rally for Rangers &middot; rallyforrangers.org',
  mec: 'Mongol Ecology Center &middot; mongolec.org',
};

export function renderEmailLayout({ preheading, bodyHtml, brand = 'rally' }: EmailLayoutOptions): string {
  return `<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  </head>
  <body style="margin:0;padding:0;background-color:#f5f0e8;font-family:Arial,Helvetica,sans-serif;color:#1a110a;">
    <div style="display:none;max-height:0;overflow:hidden;">${escapeHtml(preheading)}</div>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f5f0e8;padding:24px 0;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:4px;overflow:hidden;">
            <tr>
              <td style="background-color:#1a110a;padding:28px 32px;">
                <span style="color:#f5f0e8;font-size:20px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;">
                  ${BRAND_HEADER[brand]}
                </span>
              </td>
            </tr>
            <tr>
              <td style="padding:32px;font-size:15px;line-height:1.6;color:#1a110a;">
                ${bodyHtml}
              </td>
            </tr>
            <tr>
              <td style="padding:20px 32px;background-color:#ebe3d6;font-size:12px;color:#2a1f1a;">
                ${BRAND_FOOTER[brand]}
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
  return `<a href="${escapeHtml(href)}" style="display:inline-block;margin-top:16px;padding:12px 24px;background-color:#e05e28;color:#ffffff;text-decoration:none;font-weight:bold;border-radius:4px;">${escapeHtml(label)}</a>`;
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

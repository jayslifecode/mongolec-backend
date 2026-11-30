import { Router, Request, Response } from 'express';
import { prisma } from '@/database/prisma';
import { brandForTenant } from '@/libs/email';
import { escapeHtml } from '@/libs/email-templates/shared';
import { verifyUnsubscribeToken } from '@/libs/email-campaigns/unsubscribe-token';
import { rateLimit } from '@/middleware/rateLimit.middleware';
import { createLogger } from '@/utils/logger';

const logger = createLogger('EMAIL_UNSUBSCRIBE');

const BRAND_NAMES = { rally: 'Rally for Rangers', mec: 'Mongol Ecology Center' } as const;

function page(res: Response, status: number, brandName: string, heading: string, bodyHtml: string): void {
  res
    .status(status)
    .type('html')
    .send(`<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta name="robots" content="noindex" /><title>${escapeHtml(heading)}</title></head>
<body style="margin:0;background:#f5f0e8;font-family:Arial,Helvetica,sans-serif;color:#1a110a;">
<div style="max-width:480px;margin:48px auto;background:#fff;border-radius:4px;overflow:hidden;">
<div style="background:#1a110a;color:#f5f0e8;padding:24px 32px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;">${escapeHtml(brandName)}</div>
<div style="padding:32px;line-height:1.6;"><h1 style="font-size:20px;margin:0 0 16px;">${escapeHtml(heading)}</h1>${bodyHtml}</div>
</div></body></html>`);
}

async function brandNameFor(tenantId: string): Promise<string> {
  try {
    const tenant = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { slug: true } });
    return BRAND_NAMES[brandForTenant(tenant)];
  } catch {
    return BRAND_NAMES.rally;
  }
}

function tokenFrom(req: Request): string {
  const fromQuery = typeof req.query.t === 'string' ? req.query.t : '';
  const fromBody = typeof req.body?.t === 'string' ? req.body.t : '';
  return fromQuery || fromBody;
}

/** Verifies a token; 'error' when the server has no signing secret (already logged). */
function safeVerify(token: string): ReturnType<typeof verifyUnsubscribeToken> | 'error' {
  try {
    return verifyUnsubscribeToken(token);
  } catch {
    return 'error';
  }
}

/** GET only shows a confirmation button (link scanners open GET links); nothing changes. */
function showConfirmation(req: Request, res: Response): void {
  const token = tokenFrom(req);
  const subject = safeVerify(token);
  if (subject === 'error') {
    page(res, 500, BRAND_NAMES.rally, 'Something went wrong', '<p>We could not process this link just now. Please try again later.</p>');
    return;
  }
  if (!subject) {
    page(res, 400, BRAND_NAMES.rally, 'Invalid link', '<p>This unsubscribe link is not valid. Please use the link from the latest email.</p>');
    return;
  }
  brandNameFor(subject.tenantId).then(brandName =>
    page(
      res,
      200,
      brandName,
      'Unsubscribe',
      `<p>Stop emails from ${escapeHtml(brandName)} to <strong>${escapeHtml(subject.email)}</strong>?</p>
<form method="POST" action="/email/unsubscribe"><input type="hidden" name="t" value="${escapeHtml(token)}" />
<button type="submit" style="padding:12px 24px;background:#e05e28;color:#fff;border:0;border-radius:4px;font-weight:bold;font-size:15px;cursor:pointer;">Unsubscribe</button></form>`
    )
  );
}

/** POST (the page's form, or an RFC 8058 one-click request) records the opt-out. */
async function applyUnsubscribe(req: Request, res: Response): Promise<void> {
  const subject = safeVerify(tokenFrom(req));
  if (subject === 'error') {
    page(res, 500, BRAND_NAMES.rally, 'Something went wrong', '<p>We could not unsubscribe you just now. Please try again later.</p>');
    return;
  }
  if (!subject) {
    page(res, 400, BRAND_NAMES.rally, 'Invalid link', '<p>This unsubscribe link is not valid. Please use the link from the latest email.</p>');
    return;
  }

  try {
    const { tenantId, email } = subject;
    await prisma.emailOptOut.upsert({
      where: { tenantId_email: { tenantId, email } },
      create: { tenantId, email, source: 'unsubscribe-link' },
      update: {},
    });
    await prisma.newsletterSubscription.updateMany({
      where: { tenantId, email: { equals: email, mode: 'insensitive' } },
      data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() },
    });
    const brandName = await brandNameFor(tenantId);
    page(res, 200, brandName, "You're unsubscribed", `<p>${escapeHtml(email)} will no longer receive emails from ${escapeHtml(brandName)}.</p>`);
  } catch (error: unknown) {
    logger.error('Unsubscribe failed', error instanceof Error ? error : undefined);
    page(res, 500, BRAND_NAMES.rally, 'Something went wrong', '<p>We could not unsubscribe you just now. Please try again in a moment.</p>');
  }
}

const WINDOW_MS = 15 * 60 * 1000;
const MAX_REQUESTS_PER_WINDOW = 30;

export const emailUnsubscribeRouter = Router();
emailUnsubscribeRouter.use(
  rateLimit({ windowMs: WINDOW_MS, maxRequests: MAX_REQUESTS_PER_WINDOW, keyPrefix: 'email-unsubscribe' })
);
emailUnsubscribeRouter.get('/unsubscribe', showConfirmation);
emailUnsubscribeRouter.post('/unsubscribe', (req, res) => {
  applyUnsubscribe(req, res).catch((error: unknown) =>
    logger.error('Unsubscribe crashed', error instanceof Error ? error : undefined)
  );
});

const mockPrisma = {
  emailOptOut: { upsert: jest.fn() },
  newsletterSubscription: { updateMany: jest.fn() },
  tenant: { findUnique: jest.fn() },
};
jest.mock('@/database/prisma', () => ({
  get prisma() {
    return mockPrisma;
  },
}));

import express from 'express';
import request from 'supertest';
import { emailUnsubscribeRouter } from '@/routes/email-unsubscribe';
import { signUnsubscribeToken } from '@/libs/email-campaigns/unsubscribe-token';

function app() {
  const a = express();
  a.use(express.json());
  a.use(express.urlencoded({ extended: true }));
  a.use('/email', emailUnsubscribeRouter);
  return a;
}

describe('email unsubscribe route', () => {
  beforeEach(() => {
    mockPrisma.emailOptOut.upsert = jest.fn().mockResolvedValue({});
    mockPrisma.newsletterSubscription.updateMany = jest.fn().mockResolvedValue({ count: 1 });
    mockPrisma.tenant.findUnique = jest.fn().mockResolvedValue({ slug: 'rally-for-rangers' });
  });

  it('GET shows the confirmation button and changes nothing', async () => {
    const token = signUnsubscribeToken('t1', 'ann@x.com');
    const res = await request(app()).get(`/email/unsubscribe?t=${token}`);
    expect(res.status).toBe(200);
    expect(res.text).toContain('Unsubscribe');
    expect(res.text).toContain('ann@x.com');
    expect(mockPrisma.emailOptOut.upsert).not.toHaveBeenCalled();
    expect(mockPrisma.newsletterSubscription.updateMany).not.toHaveBeenCalled();
  });

  it('POST from the form opts the person out and unsubscribes the newsletter row', async () => {
    const token = signUnsubscribeToken('t1', 'ann@x.com');
    const res = await request(app()).post('/email/unsubscribe').type('form').send({ t: token });
    expect(res.status).toBe(200);
    expect(res.text).toContain('You&#39;re unsubscribed');
    expect(mockPrisma.emailOptOut.upsert.mock.calls[0][0]).toMatchObject({
      where: { tenantId_email: { tenantId: 't1', email: 'ann@x.com' } },
      create: { tenantId: 't1', email: 'ann@x.com' },
    });
    const update = mockPrisma.newsletterSubscription.updateMany.mock.calls[0][0];
    expect(update.where.tenantId).toBe('t1');
    expect(update.data.status).toBe('UNSUBSCRIBED');
    expect(update.data.unsubscribedAt).toBeInstanceOf(Date);
  });

  it('POST accepts an RFC 8058 one-click request (token in the query string)', async () => {
    const token = signUnsubscribeToken('t1', 'ann@x.com');
    const res = await request(app())
      .post(`/email/unsubscribe?t=${token}`)
      .type('form')
      .send('List-Unsubscribe=One-Click');
    expect(res.status).toBe(200);
    expect(mockPrisma.emailOptOut.upsert).toHaveBeenCalledTimes(1);
  });

  it('a forged token gets a 400 page and changes nothing', async () => {
    const forged = `${Buffer.from('t1:ann@x.com').toString('base64url')}.AAAA`;
    const get = await request(app()).get(`/email/unsubscribe?t=${forged}`);
    const post = await request(app()).post(`/email/unsubscribe?t=${forged}`);
    expect(get.status).toBe(400);
    expect(post.status).toBe(400);
    expect(mockPrisma.emailOptOut.upsert).not.toHaveBeenCalled();
  });

  it('returns a 500 page (not a crash) when no signing secret is configured', async () => {
    const original = process.env.JWT_SECRET;
    delete process.env.JWT_SECRET;
    delete process.env.UNSUBSCRIBE_SECRET;
    const res = await request(app()).get('/email/unsubscribe?t=a.b');
    process.env.JWT_SECRET = original;
    expect(res.status).toBe(500);
  });

  it('escapes the email shown on the page', async () => {
    const token = signUnsubscribeToken('t1', '<b>x</b>@x.com');
    const res = await request(app()).get(`/email/unsubscribe?t=${token}`);
    expect(res.text).not.toContain('<b>x</b>');
    expect(res.text).toContain('&lt;b&gt;');
  });
});

describe('email unsubscribe route rate limiting', () => {
  it('answers 429 once one IP exceeds the per-window limit', async () => {
    const token = signUnsubscribeToken('t1', 'rl@x.com');
    const server = app();
    let last = 200;
    for (let i = 0; i < 40 && last !== 429; i += 1) {
      last = (await request(server).get(`/email/unsubscribe?t=${token}`)).status;
    }
    expect(last).toBe(429);
  });
});

import {
  claimForSending,
  resumeInterruptedCampaigns,
  STALE_SENDING_MS,
} from '@/libs/email-campaigns/claim';

const NOW = new Date('2026-11-30T12:00:00Z');
const minutesAgo = (m: number) => new Date(NOW.getTime() - m * 60_000);

function prismaWith(count: number) {
  return { emailCampaign: { updateMany: jest.fn(async () => ({ count })) } };
}

describe('claimForSending', () => {
  it('claims a finished campaign only if it is still not SENDING (atomic)', async () => {
    const prisma = prismaWith(1);
    const ok = await claimForSending(prisma as any, { id: 'c1', status: 'PARTIAL', lastProgressAt: minutesAgo(5) }, { now: NOW });
    expect(ok).toBe(true);
    const args = prisma.emailCampaign.updateMany.mock.calls[0][0];
    expect(args.where).toEqual({ id: 'c1', status: { not: 'SENDING' } });
    expect(args.data).toMatchObject({ status: 'SENDING', completedAt: null, errorMessage: null });
  });

  it('bails when another caller got there first (count 0)', async () => {
    const ok = await claimForSending(prismaWith(0) as any, { id: 'c1', status: 'FAILED', lastProgressAt: minutesAgo(5) }, { now: NOW });
    expect(ok).toBe(false);
  });

  it('refuses a SENDING campaign with recent progress without touching the database', async () => {
    const prisma = prismaWith(1);
    const ok = await claimForSending(prisma as any, { id: 'c1', status: 'SENDING', lastProgressAt: minutesAgo(1) }, { now: NOW });
    expect(ok).toBe(false);
    expect(prisma.emailCampaign.updateMany).not.toHaveBeenCalled();
  });

  it('takes over a SENDING campaign stale for over 10 minutes, compare-and-swap on lastProgressAt', async () => {
    const stale = minutesAgo(11);
    const prisma = prismaWith(1);
    const ok = await claimForSending(prisma as any, { id: 'c1', status: 'SENDING', lastProgressAt: stale }, { now: NOW });
    expect(ok).toBe(true);
    expect(prisma.emailCampaign.updateMany.mock.calls[0][0].where).toEqual({
      id: 'c1',
      status: 'SENDING',
      lastProgressAt: stale,
    });
    expect(STALE_SENDING_MS).toBe(10 * 60 * 1000);
  });

  it('two concurrent claimers: only the one whose update matched a row wins', async () => {
    let remaining = 1;
    const prisma = { emailCampaign: { updateMany: jest.fn(async () => ({ count: remaining-- > 0 ? 1 : 0 })) } };
    const campaign = { id: 'c1', status: 'PARTIAL', lastProgressAt: minutesAgo(30) };
    const results = await Promise.all([
      claimForSending(prisma as any, campaign, { now: NOW }),
      claimForSending(prisma as any, campaign, { now: NOW }),
    ]);
    expect(results.filter(Boolean)).toHaveLength(1);
  });
});

describe('resumeInterruptedCampaigns', () => {
  it('claims every SENDING campaign at startup and runs each one', async () => {
    const ran: string[] = [];
    const prisma = {
      emailCampaign: {
        findMany: jest.fn(async () => [
          { id: 'a', status: 'SENDING', lastProgressAt: minutesAgo(1) },
          { id: 'b', status: 'SENDING', lastProgressAt: minutesAgo(2) },
        ]),
        updateMany: jest.fn(async () => ({ count: 1 })),
      },
    };
    const resumed = await resumeInterruptedCampaigns(prisma as any, async (_p, id) => {
      ran.push(id);
    });
    expect(prisma.emailCampaign.findMany.mock.calls[0][0].where).toEqual({ status: 'SENDING' });
    expect(ran).toEqual(['a', 'b']);
    expect(resumed).toBe(2);
  });

  it('skips campaigns another runner already claimed', async () => {
    const ran: string[] = [];
    const prisma = {
      emailCampaign: {
        findMany: jest.fn(async () => [{ id: 'a', status: 'SENDING', lastProgressAt: minutesAgo(1) }]),
        updateMany: jest.fn(async () => ({ count: 0 })),
      },
    };
    await resumeInterruptedCampaigns(prisma as any, async (_p, id) => {
      ran.push(id);
    });
    expect(ran).toEqual([]);
  });

  it('never throws, even when the lookup fails', async () => {
    const prisma = { emailCampaign: { findMany: jest.fn(async () => { throw new Error('db down'); }) } };
    await expect(resumeInterruptedCampaigns(prisma as any, async () => undefined)).resolves.toBe(0);
  });
});

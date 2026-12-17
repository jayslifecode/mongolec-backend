jest.mock('../src/libs/email', () => ({
  sendEmail: jest.fn(),
  getAdminNotifyEmail: jest.fn(),
}));

import { manualApplicationMutations } from '../src/graphql/resolvers/mutations/manual-application';
import { applicationMutations } from '../src/graphql/resolvers/mutations/application';
import { sendEmail, getAdminNotifyEmail } from '../src/libs/email';

const ADMIN = {
  id: 'admin-1',
  email: 'manager@example.com',
  firstName: 'Mia',
  lastName: 'Manager',
  roles: ['admin'],
  permissions: [],
};
const EDITOR = { id: 'editor-1', roles: ['editor'], permissions: ['rally:update'] };
const RALLY = {
  id: 'rally-ro',
  tenantId: 'tenant-1',
  slug: 'romania-2027',
  title: { en: 'Romania 2027' },
  maxParticipants: null as number | null,
};

const INPUT = {
  rallyId: 'rally-ro',
  firstName: '  Bill ',
  lastName: 'Marsh',
  email: ' Bill.Marsh@Example.com ',
  phone: ' +1 555 0100 ',
  country: '',
  approve: false,
};

function buildContext({
  user = ADMIN as any,
  rally = RALLY as any,
  existing = null as any,
  approvedCount = 0,
} = {}) {
  const ctx = {
    tenant: { id: 'tenant-1', slug: 'rally-for-rangers' },
    user,
    prisma: {
      rally: {
        findFirst: jest.fn().mockResolvedValue(rally),
        update: jest.fn().mockResolvedValue(rally),
      },
      rallyApplication: {
        findFirst: jest.fn().mockResolvedValue(existing),
        count: jest.fn().mockResolvedValue(approvedCount),
        create: jest
          .fn()
          .mockImplementation(({ data }: any) =>
            Promise.resolve({ id: 'app-new', acceptanceToken: null, ...data })
          ),
        update: jest
          .fn()
          .mockImplementation(({ data }: any) =>
            Promise.resolve({ id: 'app-new', tenantId: 'tenant-1', firstName: 'Bill', email: 'bill.marsh@example.com', ...data })
          ),
      },
      setting: { findUnique: jest.fn().mockResolvedValue(null) },
    } as any,
  } as any;
  ctx.prisma.$transaction = jest.fn((work: (tx: any) => unknown) => work(ctx.prisma));
  return ctx;
}

const add = (data: Record<string, unknown>, ctx = buildContext()) =>
  manualApplicationMutations.addApplicationManually(null, { data }, ctx);

beforeEach(() => {
  jest.clearAllMocks();
  (sendEmail as jest.Mock).mockResolvedValue({ sent: true, id: 'email-1' });
  (getAdminNotifyEmail as jest.Mock).mockReturnValue('info@mongolec.org');
});

describe('adding an application by hand (former riders who never fill in the form)', () => {
  it('adds the rider as pending, cleaned up, and emails nobody', async () => {
    const ctx = buildContext();
    const result = await add(INPUT, ctx);

    const [{ data }] = ctx.prisma.rallyApplication.create.mock.calls[0];
    expect(data).toEqual(
      expect.objectContaining({
        tenantId: 'tenant-1',
        rallyId: 'rally-ro',
        status: 'PENDING',
        firstName: 'Bill',
        lastName: 'Marsh',
        email: 'bill.marsh@example.com',
        phone: '+1 555 0100',
        country: '',
        selectedRallies: ['rally-ro'],
        source: 'Added by Mia Manager',
      })
    );
    expect(result.acceptanceEmailSent).toBe(false);
    expect(result.application.id).toBe('app-new');
    expect(ctx.prisma.rallyApplication.update).not.toHaveBeenCalled();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('approves at once and emails the acceptance letter link when asked', async () => {
    const ctx = buildContext();
    const result = await add({ ...INPUT, approve: true }, ctx);

    const [{ data }] = ctx.prisma.rallyApplication.update.mock.calls[0];
    expect(data.status).toBe('APPROVED');
    expect(data.acceptanceToken).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(ctx.prisma.rally.update).toHaveBeenCalledWith({
      where: { id: 'rally-ro' },
      data: { currentParticipants: { increment: 1 } },
    });
    expect(sendEmail).toHaveBeenCalledTimes(1);
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'bill.marsh@example.com',
        html: expect.stringContaining(`/acceptance/${data.acceptanceToken}`),
      })
    );
    expect(result.acceptanceEmailSent).toBe(true);
    expect(result.application.status).toBe('APPROVED');
  });

  it('says so when the acceptance email could not be sent (the rider stays approved)', async () => {
    (sendEmail as jest.Mock).mockResolvedValue({ sent: false, reason: 'Resend API error: 500' });
    const result = await add({ ...INPUT, approve: true });
    expect(result.application.status).toBe('APPROVED');
    expect(result.acceptanceEmailSent).toBe(false);
  });

  it('refuses a rider who already has an application for that rally', async () => {
    const ctx = buildContext({ existing: { id: 'app-old', deletedAt: null } });
    await expect(add(INPUT, ctx)).rejects.toThrow(
      'bill.marsh@example.com already has an application for Romania 2027.'
    );
    expect(ctx.prisma.rallyApplication.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          rallyId: 'rally-ro',
          email: { equals: 'bill.marsh@example.com', mode: 'insensitive' },
          tenantId: 'tenant-1',
        },
      })
    );
    expect(ctx.prisma.rallyApplication.create).not.toHaveBeenCalled();
  });

  it('adds and approves together: a failed approve leaves no pending application behind', async () => {
    const ctx = buildContext();
    ctx.prisma.rally.update.mockRejectedValue(new Error('connection reset'));
    await expect(add({ ...INPUT, approve: true }, ctx)).rejects.toThrow('connection reset');
    expect(ctx.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('explains when the earlier application was deleted', async () => {
    const ctx = buildContext({ existing: { id: 'app-old', deletedAt: new Date() } });
    await expect(add(INPUT, ctx)).rejects.toThrow('was deleted');
  });

  it('lists every problem with what was typed', async () => {
    const ctx = buildContext();
    await expect(
      add({ ...INPUT, firstName: ' ', email: 'bill', phone: 'x'.repeat(51) }, ctx)
    ).rejects.toThrow('First name is required. "bill" is not an email address. Phone can be at most 50 characters.');
    expect(ctx.prisma.rallyApplication.create).not.toHaveBeenCalled();
  });

  it('needs an email address', async () => {
    await expect(add({ ...INPUT, email: '  ' })).rejects.toThrow('Email is required.');
  });

  it('checks the rally has room before adding when approving', async () => {
    const ctx = buildContext({ rally: { ...RALLY, maxParticipants: 2 }, approvedCount: 2 });
    await expect(add({ ...INPUT, approve: true }, ctx)).rejects.toThrow('Rally is fully booked');
    expect(ctx.prisma.rallyApplication.create).not.toHaveBeenCalled();
  });

  it('only finds rallies of the request organisation', async () => {
    const ctx = buildContext({ rally: null });
    await expect(add(INPUT, ctx)).rejects.toThrow('Rally not found');
    expect(ctx.prisma.rally.findFirst).toHaveBeenCalledWith({
      where: { id: 'rally-ro', tenantId: 'tenant-1', deletedAt: null },
    });
  });

  it('is only for people who manage applications', async () => {
    await expect(add(INPUT, buildContext({ user: EDITOR }))).rejects.toThrow('Permission required');
    await expect(add(INPUT, buildContext({ user: null }))).rejects.toThrow('Authentication required');
  });
});

describe('approving a normal application still works the same way', () => {
  it('approves, counts the rider and emails the link', async () => {
    const ctx = buildContext({
      existing: {
        id: 'app-1',
        rallyId: 'rally-ro',
        tenantId: 'tenant-1',
        acceptanceToken: null,
        rally: RALLY,
      },
    });
    await applicationMutations.approveApplication(null, { id: 'app-1' }, ctx);
    const [{ data }] = ctx.prisma.rallyApplication.update.mock.calls[0];
    expect(data.status).toBe('APPROVED');
    expect(ctx.prisma.rally.update).toHaveBeenCalled();
  });
});

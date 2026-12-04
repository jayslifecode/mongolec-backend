import { rallyRiderMutations } from '../src/graphql/resolvers/mutations/rally-riders';

const RALLY = { id: 'rally-1', tenantId: 'tenant-1', startDate: new Date('2027-08-16T00:00:00Z'), deletedAt: null };
const MANAGER = { id: 'u1', roles: ['rally_manager'], permissions: ['rally:update'] };

function buildContext({ user = MANAGER as any, rally = RALLY as any, riders = ['p1', 'p2'] } = {}) {
  return {
    tenant: { id: 'tenant-1' },
    user,
    prisma: {
      rally: { findFirst: jest.fn().mockResolvedValue(rally) },
      participant: {
        findMany: jest.fn(({ where }: any) =>
          Promise.resolve(riders.filter((id) => where.id.in.includes(id)).map((id) => ({ id })))
        ),
      },
      participantRally: {
        createMany: jest.fn().mockResolvedValue({ count: 2 }),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
    },
  } as any;
}

describe('addRidersToRally', () => {
  it('links riders of the rally’s tenant with the rally year and the default role, skipping ones already on it', async () => {
    const context = buildContext();
    const result = await rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1', 'p2', 'p1'] }, context);

    expect(result).toBe(RALLY);
    expect(context.prisma.rally.findFirst.mock.calls[0][0].where).toEqual({ id: 'rally-1', tenantId: 'tenant-1', deletedAt: null });
    expect(context.prisma.participant.findMany.mock.calls[0][0].where).toEqual({
      id: { in: ['p1', 'p2'] },
      tenantId: 'tenant-1',
      deletedAt: null,
    });
    expect(context.prisma.participantRally.createMany).toHaveBeenCalledWith({
      data: [
        { participantId: 'p1', rallyId: 'rally-1', year: 2027, role: 'Rider' },
        { participantId: 'p2', rallyId: 'rally-1', year: 2027, role: 'Rider' },
      ],
      skipDuplicates: true,
    });
  });

  it('uses the role given, trimmed', async () => {
    const context = buildContext();
    await rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1'], role: '  Ride Leader ' }, context);
    expect(context.prisma.participantRally.createMany.mock.calls[0][0].data[0].role).toBe('Ride Leader');
  });

  it('refuses riders that are not in the rally’s organisation', async () => {
    const context = buildContext({ riders: ['p1'] });
    await expect(
      rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1', 'foreign'] }, context)
    ).rejects.toThrow('Some of these riders were not found.');
    expect(context.prisma.participantRally.createMany).not.toHaveBeenCalled();
  });

  it('refuses an unknown rally, an empty list and a role that is too long', async () => {
    await expect(
      rallyRiderMutations.addRidersToRally(null, { rallyId: 'x', participantIds: ['p1'] }, buildContext({ rally: null }))
    ).rejects.toThrow('Rally not found');
    await expect(rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: [] }, buildContext())).rejects.toThrow(
      'Choose at least one rider.'
    );
    await expect(
      rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1'], role: 'x'.repeat(61) }, buildContext())
    ).rejects.toThrow('The role must be 60 characters or fewer.');
  });

  it('needs rally:update', async () => {
    await expect(
      rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1'] }, buildContext({ user: null }))
    ).rejects.toThrow('Authentication required');
    const editor = { id: 'u2', roles: ['editor'], permissions: ['content:update'] };
    const context = buildContext({ user: editor });
    await expect(rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1'] }, context)).rejects.toThrow();
    expect(context.prisma.participantRally.createMany).not.toHaveBeenCalled();
  });

  it('lets a super admin reach a rally of another organisation, still only with that organisation’s riders', async () => {
    const context = buildContext({ user: { id: 's', roles: ['super_admin'], permissions: [] }, rally: { ...RALLY, tenantId: 'tenant-2' } });
    await rallyRiderMutations.addRidersToRally(null, { rallyId: 'rally-1', participantIds: ['p1'] }, context);
    expect(context.prisma.rally.findFirst.mock.calls[0][0].where).toEqual({ id: 'rally-1', deletedAt: null });
    expect(context.prisma.participant.findMany.mock.calls[0][0].where.tenantId).toBe('tenant-2');
  });
});

describe('removeRiderFromRally', () => {
  it('removes only that rider’s link to that rally', async () => {
    const context = buildContext();
    const result = await rallyRiderMutations.removeRiderFromRally(null, { rallyId: 'rally-1', participantId: 'p1' }, context);
    expect(result).toBe(RALLY);
    expect(context.prisma.participantRally.deleteMany).toHaveBeenCalledWith({ where: { rallyId: 'rally-1', participantId: 'p1' } });
  });

  it('refuses a rally of another organisation', async () => {
    const context = buildContext({ rally: null });
    await expect(rallyRiderMutations.removeRiderFromRally(null, { rallyId: 'rally-x', participantId: 'p1' }, context)).rejects.toThrow(
      'Rally not found'
    );
    expect(context.prisma.participantRally.deleteMany).not.toHaveBeenCalled();
  });
});

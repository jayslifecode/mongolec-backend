import { participantMutations } from '../src/graphql/resolvers/mutations/participant';

function buildContext(overrides: any = {}) {
  const prisma = {
    participant: {
      count: jest.fn().mockResolvedValue(0),
      // Distinguish the "does this participant exist" lookup (where.id set) from the
      // "is this slug already taken" lookup (where.slug set, no id) — the latter must
      // resolve to null or `uniqueSlug`'s collision loop never terminates.
      findFirst: jest.fn(({ where }: any) =>
        Promise.resolve(where?.slug !== undefined ? null : { id: 'rider-1' })
      ),
      findUnique: jest.fn().mockResolvedValue({ id: 'rider-1' }),
      create: jest.fn().mockResolvedValue({ id: 'rider-1' }),
      update: jest.fn().mockResolvedValue({ id: 'rider-1' }),
    },
    rally: {
      findMany: jest.fn().mockResolvedValue([{ id: 'rally-owned-1' }, { id: 'rally-owned-2' }]),
    },
    participantRally: {
      deleteMany: jest.fn().mockResolvedValue({ count: 0 }),
      create: jest.fn().mockResolvedValue({}),
    },
    $transaction: jest.fn(async (ops: any[]) => Promise.all(ops)),
  };
  return {
    tenant: { id: 'tenant-1' },
    user: {
      id: 'admin-1',
      tenantId: 'tenant-1',
      permissions: ['content:create', 'content:update', 'content:delete'],
      roles: [],
    },
    prisma,
    ...overrides,
  } as any;
}

describe('createParticipant', () => {
  it('rejects rallyIds that do not belong to the tenant', async () => {
    const context = buildContext();
    context.prisma.rally.findMany.mockResolvedValue([{ id: 'rally-owned-1' }]); // only one of two exists

    await expect(
      participantMutations.createParticipant(
        null,
        {
          input: {
            firstName: 'Jane',
            lastName: 'Doe',
            country: 'USA',
            photo: 'https://cdn.example.com/jane.jpg',
            rallyIds: ['rally-owned-1', 'rally-foreign'],
          },
        },
        context
      )
    ).rejects.toThrow(/rallyIds do not belong to this tenant/);

    expect(context.prisma.participant.create).not.toHaveBeenCalled();
  });

  it('creates the participant and links every valid rallyId atomically', async () => {
    const context = buildContext();

    await participantMutations.createParticipant(
      null,
      {
        input: {
          firstName: 'Jane',
          lastName: 'Doe',
          country: 'USA',
          photo: 'https://cdn.example.com/jane.jpg',
          rallyIds: ['rally-owned-1', 'rally-owned-2'],
        },
      },
      context
    );

    // One write creates the rider and its links together: a failure can never leave a rider
    // without links behind (a retry then made a duplicate), and nothing is deleted on create.
    expect(context.prisma.participant.create).toHaveBeenCalledTimes(1);
    expect(context.prisma.participant.create.mock.calls[0][0].data.rallies).toEqual({
      create: [{ rallyId: 'rally-owned-1' }, { rallyId: 'rally-owned-2' }],
    });
    expect(context.prisma.$transaction).not.toHaveBeenCalled();
    expect(context.prisma.participantRally.deleteMany).not.toHaveBeenCalled();
  });
});

describe('createParticipant requires a featured photo (round 4)', () => {
  it.each([undefined, null, '', '   '])('refuses photo %p', async photo => {
    const context = buildContext();
    await expect(
      participantMutations.createParticipant(
        null,
        { input: { firstName: 'Jane', lastName: 'Doe', country: 'USA', photo } as any },
        context
      )
    ).rejects.toThrow('A featured photo is required to create a rider.');
    expect(context.prisma.participant.create).not.toHaveBeenCalled();
  });
});

describe('updateParticipant', () => {
  it('rejects foreign rallyIds and leaves existing links untouched', async () => {
    const context = buildContext();
    context.prisma.rally.findMany.mockResolvedValue([]); // none owned

    await expect(
      participantMutations.updateParticipant(
        null,
        { id: 'rider-1', input: { rallyIds: ['rally-foreign'] } },
        context
      )
    ).rejects.toThrow(/rallyIds do not belong to this tenant/);

    expect(context.prisma.$transaction).not.toHaveBeenCalled();
  });

  it('only changes the links that were added or removed, keeping each kept link’s role and year', async () => {
    const context = buildContext();
    context.prisma.participantRally.findMany = jest
      .fn()
      .mockResolvedValue([{ rallyId: 'rally-owned-1' }, { rallyId: 'rally-dropped' }]);
    context.prisma.rally.findMany.mockResolvedValue([
      { id: 'rally-owned-1', startDate: new Date('2024-07-21T00:00:00Z') },
      { id: 'rally-owned-2', startDate: new Date('2027-08-16T00:00:00Z') },
    ]);

    await participantMutations.updateParticipant(
      null,
      { id: 'rider-1', input: { rallyIds: ['rally-owned-1', 'rally-owned-2'] } },
      context
    );

    expect(context.prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(context.prisma.participantRally.deleteMany).toHaveBeenCalledWith({
      where: { participantId: 'rider-1', rallyId: { in: ['rally-dropped'] } },
    });
    expect(context.prisma.participantRally.create).toHaveBeenCalledTimes(1);
    expect(context.prisma.participantRally.create).toHaveBeenCalledWith({
      data: { participantId: 'rider-1', rallyId: 'rally-owned-2', year: 2027 },
    });
  });

  it('leaves links alone when the rallies did not change', async () => {
    const context = buildContext();
    context.prisma.participantRally.findMany = jest.fn().mockResolvedValue([{ rallyId: 'rally-owned-1' }]);
    context.prisma.rally.findMany.mockResolvedValue([{ id: 'rally-owned-1', startDate: null }]);

    await participantMutations.updateParticipant(null, { id: 'rider-1', input: { rallyIds: ['rally-owned-1'] } }, context);

    expect(context.prisma.participantRally.deleteMany).not.toHaveBeenCalled();
    expect(context.prisma.participantRally.create).not.toHaveBeenCalled();
  });

  it('throws Participant not found for an unknown id', async () => {
    const context = buildContext();
    context.prisma.participant.findFirst.mockResolvedValue(null);

    await expect(
      participantMutations.updateParticipant(null, { id: 'missing', input: {} }, context)
    ).rejects.toThrow('Participant not found');
  });
});

import { teamMutations } from '@/graphql/resolvers/mutations/team';

jest.mock('@/middleware/submission-throttle', () => ({ assertSubmissionAllowed: async () => undefined }));
jest.mock('@/libs/email', () => ({ sendEmail: async () => ({ sent: true }), getAdminNotifyEmail: () => 'a@b.c' }));

const context = () =>
  ({ tenant: { id: 't1' }, prisma: { contactMessage: { create: jest.fn(async () => ({})) } }, req: { ip: '1.1.1.1' } }) as any;
const data = (email: string) => ({ name: 'Ann', email, subject: 'Hi', message: 'Hello' });

describe('submitContactMessage email validation', () => {
  it('rejects malformed addresses and addresses over 254 characters', async () => {
    for (const email of ['nope', 'a@b', `${'a'.repeat(250)}@x.com`]) {
      const ctx = context();
      await expect(teamMutations.submitContactMessage(null, { data: data(email) }, ctx)).rejects.toThrow(/email/i);
      expect(ctx.prisma.contactMessage.create).not.toHaveBeenCalled();
    }
  });

  it('accepts a normal address', async () => {
    const ctx = context();
    await expect(teamMutations.submitContactMessage(null, { data: data('ann@x.com') }, ctx)).resolves.toMatchObject({ success: true });
  });
});

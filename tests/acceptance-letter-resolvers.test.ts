jest.mock('../src/libs/email', () => ({
  sendEmail: jest.fn(),
  getAdminNotifyEmail: jest.fn(),
}));
jest.mock('../src/libs/acceptance/storage', () => ({
  uploadAcceptancePhoto: jest.fn(),
  deleteAcceptancePhoto: jest.fn(),
}));
jest.mock('../src/middleware/submission-throttle', () => ({
  assertSubmissionAllowed: jest.fn(),
}));

import { acceptanceMutations, acceptanceQueries } from '../src/graphql/resolvers/acceptance';
import { acceptanceLetterMutations, acceptanceLetterQueries } from '../src/graphql/resolvers/acceptance-letter';
import { DEFAULT_ACCEPTANCE_TEMPLATE, type AcceptanceLetterTemplate } from '../src/libs/acceptance/letter-template';
import { LETTER_SETTING_KEY } from '../src/libs/acceptance/letter-store';
import { sendEmail, getAdminNotifyEmail } from '../src/libs/email';
import { uploadAcceptancePhoto } from '../src/libs/acceptance/storage';

const TOKEN = 'B'.repeat(32);
const JPEG_B64 = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64');
const ADMIN = { id: 'admin-1', roles: ['admin'], permissions: [] };
const EDITOR = { id: 'editor-1', roles: ['editor'], permissions: ['rally:update'] };

const rally = {
  id: 'rally-1',
  slug: 'mongolia-2027',
  title: { en: 'Mongolia 2027' },
  location: { en: 'Mongolia' },
  startDate: new Date('2027-08-16T00:00:00Z'),
  endDate: new Date('2027-08-29T00:00:00Z'),
  acceptanceTerms: { currency: 'USD', deposit: 3000 },
};

function template(change: (t: AcceptanceLetterTemplate) => void = () => {}): AcceptanceLetterTemplate {
  const copy: AcceptanceLetterTemplate = JSON.parse(JSON.stringify(DEFAULT_ACCEPTANCE_TEMPLATE));
  change(copy);
  return copy;
}

function buildContext({
  saved = null as AcceptanceLetterTemplate | null,
  user = undefined as any,
  app = {
    id: 'app-1',
    tenantId: 'tenant-1',
    rallyId: 'rally-1',
    status: 'APPROVED',
    firstName: 'Peter',
    lastName: 'Schulert',
    email: 'peter@example.com',
    country: 'United States',
    acceptanceToken: TOKEN,
    rally,
    acceptance: null as null | { id: string },
  },
} = {}) {
  const updatedAt = new Date('2026-12-04T10:00:00Z');
  return {
    tenant: { id: 'tenant-1' },
    user,
    req: { ip: '1.2.3.4', headers: {} },
    prisma: {
      setting: {
        findUnique: jest.fn().mockResolvedValue(saved ? { value: saved, updatedAt } : null),
        upsert: jest.fn().mockImplementation(({ create }: any) => Promise.resolve({ value: create.value, updatedAt })),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      rally: { findFirst: jest.fn().mockResolvedValue(rally) },
      rallyApplication: { findFirst: jest.fn().mockResolvedValue(app) },
      rallyAcceptance: { create: jest.fn().mockResolvedValue({ id: 'acc-1' }) },
      participant: { findFirst: jest.fn().mockResolvedValue(null) },
    },
  } as any;
}

beforeEach(() => {
  (sendEmail as jest.Mock).mockResolvedValue({ sent: true });
  (getAdminNotifyEmail as jest.Mock).mockReturnValue('team@example.com');
  (uploadAcceptancePhoto as jest.Mock).mockResolvedValue('https://cdn.example.com/rfr/riders/acceptance/peter.jpg');
});

describe('the rider sees the letter the team wrote', () => {
  it('returns the default letter filled in for the rider and rally', async () => {
    const invite = await acceptanceQueries.getAcceptanceInvite(null, { token: TOKEN }, buildContext());
    expect(invite?.letter.letter.paragraphs[0]).toContain('Rally for Rangers – Mongolia 2027.');
    expect(invite?.letter.letter.paragraphs[2]).toContain('initial deposit of $3,000,');
    expect(invite?.letter.details.tshirtSize.enabled).toBe(true);
  });

  it('uses the saved letter, reading it from the tenant settings', async () => {
    const saved = template((t) => {
      t.letter.paragraphs = ['Dear {first_name}, welcome to {rally}!'];
    });
    const ctx = buildContext({ saved });
    const invite = await acceptanceQueries.getAcceptanceInvite(null, { token: TOKEN }, ctx);
    expect(invite?.letter.letter.paragraphs).toEqual(['Dear Peter, welcome to Mongolia 2027!']);
    expect(ctx.prisma.setting.findUnique).toHaveBeenCalledWith({
      where: { key_tenantId: { key: LETTER_SETTING_KEY, tenantId: 'tenant-1' } },
    });
  });
});

describe('submitAcceptance follows the saved form settings', () => {
  const saved = template((t) => {
    t.details.tshirtSize.enabled = false;
    t.details.shippingAddress.enabled = false;
    t.customQuestions = [
      { id: 'jacket', label: 'Jacket size', type: 'SINGLE_CHOICE', options: ['S', 'M'], required: true },
      { id: 'licence', label: 'International licence?', type: 'YES_NO', options: [], required: false },
    ];
  });
  const input = {
    token: TOKEN,
    firstName: 'Peter',
    lastName: 'Schulert',
    email: 'peter@example.com',
    agreedToCommitment: true,
    agreedToLiability: true,
    usePastPhotoAndBio: false,
    photo: { fileName: 'p.jpg', mimeType: 'image/jpeg', base64: JPEG_B64 },
    bio: 'I ride.',
    shippingAddress: null,
    tshirtSize: null,
    dietaryRestrictions: 'None',
    roomingPreference: 'TWIN',
  };

  it('stores switched-off fields empty and the custom answers with their labels', async () => {
    const ctx = buildContext({ saved });
    const result = await acceptanceMutations.submitAcceptance(
      null,
      { input: { ...input, customAnswers: { jacket: 'M', licence: true } } as any },
      ctx
    );
    expect(result.success).toBe(true);
    const { data } = ctx.prisma.rallyAcceptance.create.mock.calls[0][0];
    expect(data).toMatchObject({
      shippingAddress: {},
      tshirtSize: '',
      dietaryRestrictions: 'None',
      roomingPreference: 'TWIN',
      customAnswers: [
        { id: 'jacket', label: 'Jacket size', answer: 'M' },
        { id: 'licence', label: 'International licence?', answer: 'Yes' },
      ],
    });
  });

  it('refuses a missing required custom answer', async () => {
    const ctx = buildContext({ saved });
    await expect(acceptanceMutations.submitAcceptance(null, { input: input as any }, ctx)).rejects.toThrow(
      'Please answer "Jacket size".'
    );
    expect(ctx.prisma.rallyAcceptance.create).not.toHaveBeenCalled();
  });
});

describe('admin letter settings', () => {
  it('only application managers can read, preview, save or reset the letter', async () => {
    for (const user of [undefined, EDITOR]) {
      const ctx = buildContext({ user });
      await expect(acceptanceLetterQueries.getAcceptanceLetterTemplate(null, {}, ctx)).rejects.toThrow();
      await expect(acceptanceLetterQueries.previewAcceptanceLetter(null, { rallyId: 'rally-1' }, ctx)).rejects.toThrow();
      await expect(acceptanceLetterMutations.updateAcceptanceLetterTemplate(null, { template: template() }, ctx)).rejects.toThrow();
      await expect(acceptanceLetterMutations.resetAcceptanceLetterTemplate(null, {}, ctx)).rejects.toThrow();
      expect(ctx.prisma.setting.upsert).not.toHaveBeenCalled();
      expect(ctx.prisma.setting.deleteMany).not.toHaveBeenCalled();
    }
  });

  it('returns the default with its defaults until something is saved', async () => {
    const result = await acceptanceLetterQueries.getAcceptanceLetterTemplate(null, {}, buildContext({ user: ADMIN }));
    expect(result).toEqual({
      template: DEFAULT_ACCEPTANCE_TEMPLATE,
      defaults: DEFAULT_ACCEPTANCE_TEMPLATE,
      isDefault: true,
      updatedAt: null,
    });
  });

  it('saves a valid letter for this tenant', async () => {
    const ctx = buildContext({ user: ADMIN });
    const draft = template((t) => {
      t.letter.title = '  Welcome aboard ';
    });
    const result = await acceptanceLetterMutations.updateAcceptanceLetterTemplate(null, { template: draft }, ctx);
    expect(result.isDefault).toBe(false);
    expect(result.template.letter.title).toBe('Welcome aboard');
    const [{ where, create, update }] = ctx.prisma.setting.upsert.mock.calls[0];
    expect(where).toEqual({ key_tenantId: { key: LETTER_SETTING_KEY, tenantId: 'tenant-1' } });
    expect(create).toMatchObject({ key: LETTER_SETTING_KEY, tenantId: 'tenant-1', isPublic: false });
    expect(update.value.letter.title).toBe('Welcome aboard');
  });

  it('refuses an invalid letter with every problem in the message', async () => {
    const ctx = buildContext({ user: ADMIN });
    const draft = template((t) => {
      t.letter.paragraphs = [];
      t.commitment.items = [''];
    });
    await expect(acceptanceLetterMutations.updateAcceptanceLetterTemplate(null, { template: draft }, ctx)).rejects.toThrow(
      'The letter needs at least one paragraph. Commitment item 1 is empty.'
    );
    expect(ctx.prisma.setting.upsert).not.toHaveBeenCalled();
  });

  it('reset removes the saved letter', async () => {
    const ctx = buildContext({ user: ADMIN, saved: template() });
    const result = await acceptanceLetterMutations.resetAcceptanceLetterTemplate(null, {}, ctx);
    expect(result.isDefault).toBe(true);
    expect(ctx.prisma.setting.deleteMany).toHaveBeenCalledWith({ where: { key: LETTER_SETTING_KEY, tenantId: 'tenant-1' } });
  });

  it('previews an unsaved draft for a rally of this tenant', async () => {
    const ctx = buildContext({ user: ADMIN });
    const draft = template((t) => {
      t.letter.paragraphs = ['Hi {first_name}, see you in {location}.'];
    });
    const preview = await acceptanceLetterQueries.previewAcceptanceLetter(null, { rallyId: 'rally-1', template: draft }, ctx);
    expect(preview.letter.paragraphs).toEqual(['Hi Alex, see you in Mongolia.']);
    expect(ctx.prisma.rally.findFirst.mock.calls[0][0].where).toEqual({ id: 'rally-1', tenantId: 'tenant-1', deletedAt: null });
  });

  it('preview refuses a rally of another tenant', async () => {
    const ctx = buildContext({ user: ADMIN });
    ctx.prisma.rally.findFirst.mockResolvedValue(null);
    await expect(acceptanceLetterQueries.previewAcceptanceLetter(null, { rallyId: 'other' }, ctx)).rejects.toThrow('Rally not found');
  });
});

describe('resendAcceptanceInvite', () => {
  it('emails an approved rider their link again', async () => {
    const ctx = buildContext({ user: ADMIN });
    await expect(acceptanceLetterMutations.resendAcceptanceInvite(null, { applicationId: 'app-1' }, ctx)).resolves.toBe(true);
    const [email] = (sendEmail as jest.Mock).mock.calls[0];
    expect(email.to).toBe('peter@example.com');
    expect(email.html).toContain(`https://rallyforrangers.org/acceptance/${TOKEN}`);
  });

  it('refuses once the letter is in, for other statuses, and for non-managers', async () => {
    const done = buildContext({ user: ADMIN });
    done.prisma.rallyApplication.findFirst.mockResolvedValue({ status: 'APPROVED', acceptanceToken: TOKEN, acceptance: { id: 'a' }, rally });
    await expect(acceptanceLetterMutations.resendAcceptanceInvite(null, { applicationId: 'app-1' }, done)).rejects.toThrow(
      'already sent in their acceptance letter'
    );
    const pending = buildContext({ user: ADMIN });
    pending.prisma.rallyApplication.findFirst.mockResolvedValue({ status: 'PENDING', acceptanceToken: null, acceptance: null, rally });
    await expect(acceptanceLetterMutations.resendAcceptanceInvite(null, { applicationId: 'app-1' }, pending)).rejects.toThrow(
      'Only approved applications'
    );
    await expect(
      acceptanceLetterMutations.resendAcceptanceInvite(null, { applicationId: 'app-1' }, buildContext({ user: EDITOR }))
    ).rejects.toThrow();
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('tells the admin when the email could not be sent', async () => {
    (sendEmail as jest.Mock).mockResolvedValue({ sent: false, reason: 'not configured' });
    await expect(
      acceptanceLetterMutations.resendAcceptanceInvite(null, { applicationId: 'app-1' }, buildContext({ user: ADMIN }))
    ).rejects.toThrow('The email could not be sent.');
  });
});

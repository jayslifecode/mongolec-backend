jest.mock('../src/libs/email', () => ({
  sendEmail: jest.fn(),
  getAdminNotifyEmail: jest.fn(),
}));

import {
  applicationEmailMutations,
  applicationEmailQueries,
} from '../src/graphql/resolvers/application-emails';
import {
  APPLICATION_EMAILS_SETTING_KEY,
  DEFAULT_APPLICATION_EMAIL_SETTINGS,
  type ApplicationEmailSettings,
} from '../src/libs/application-emails/email-settings';
import { teamAlertRecipients } from '../src/libs/application-emails/settings-store';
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

const application = {
  id: 'app-1',
  tenantId: 'tenant-1',
  firstName: 'Peter',
  lastName: 'Schulert',
  email: 'peter@example.com',
  phone: '+1 555 0100',
  country: 'United States',
  city: 'Boston',
  birthdate: new Date('1966-01-31T12:00:00Z'),
  address: { street: '1 Main St', state: 'MA', postalCode: '02140' },
  ridingVideoUrl: 'https://youtu.be/abc',
  motivation: { text: 'For the rangers' },
  rally: { id: 'rally-1', slug: 'mongolia-2027', title: { en: 'Mongolia 2027' } },
};

function settings(
  change: (s: ApplicationEmailSettings) => void = () => {}
): ApplicationEmailSettings {
  const copy: ApplicationEmailSettings = JSON.parse(
    JSON.stringify(DEFAULT_APPLICATION_EMAIL_SETTINGS)
  );
  change(copy);
  return copy;
}

function buildContext({
  saved = null as ApplicationEmailSettings | null,
  user = ADMIN as any,
  app = application as any,
} = {}) {
  const updatedAt = new Date('2026-12-07T10:00:00Z');
  return {
    tenant: { id: 'tenant-1', slug: 'rally-for-rangers' },
    user,
    prisma: {
      setting: {
        findUnique: jest.fn().mockResolvedValue(saved ? { value: saved, updatedAt } : null),
        upsert: jest
          .fn()
          .mockImplementation(({ create }: any) =>
            Promise.resolve({ value: create.value, updatedAt })
          ),
        deleteMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      rallyApplication: { findFirst: jest.fn().mockResolvedValue(app) },
    },
  } as any;
}

beforeEach(() => {
  jest.clearAllMocks();
  (sendEmail as jest.Mock).mockResolvedValue({ sent: true, id: 'email-1' });
  (getAdminNotifyEmail as jest.Mock).mockReturnValue('info@mongolec.org');
});

describe('reading and saving the application email settings', () => {
  it('returns the defaults and the fallback address when nothing is saved', async () => {
    const result = await applicationEmailQueries.getApplicationEmailSettings(
      null,
      {},
      buildContext()
    );
    expect(result.isDefault).toBe(true);
    expect(result.settings).toEqual(DEFAULT_APPLICATION_EMAIL_SETTINGS);
    expect(result.defaults).toEqual(DEFAULT_APPLICATION_EMAIL_SETTINGS);
    expect(result.fallbackRecipient).toBe('info@mongolec.org');
  });

  it('saves valid settings for the request organisation', async () => {
    const ctx = buildContext();
    const next = settings(s => {
      s.alertRecipients = ['Team@Example.com'];
    });
    const result = await applicationEmailMutations.updateApplicationEmailSettings(
      null,
      { settings: next },
      ctx
    );
    expect(result.isDefault).toBe(false);
    expect(result.settings.alertRecipients).toEqual(['team@example.com']);
    expect(ctx.prisma.setting.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { key_tenantId: { key: APPLICATION_EMAILS_SETTING_KEY, tenantId: 'tenant-1' } },
      })
    );
  });

  it('refuses invalid settings with the reasons', async () => {
    const bad = settings(s => {
      s.alertRecipients = ['nope'];
    });
    await expect(
      applicationEmailMutations.updateApplicationEmailSettings(
        null,
        { settings: bad },
        buildContext()
      )
    ).rejects.toThrow('"nope" is not an email address.');
  });

  it('restores the defaults', async () => {
    const ctx = buildContext({ saved: settings() });
    const result = await applicationEmailMutations.resetApplicationEmailSettings(null, {}, ctx);
    expect(result.isDefault).toBe(true);
    expect(ctx.prisma.setting.deleteMany).toHaveBeenCalledWith({
      where: { key: APPLICATION_EMAILS_SETTING_KEY, tenantId: 'tenant-1' },
    });
  });

  it('is only for people who manage applications', async () => {
    await expect(
      applicationEmailQueries.getApplicationEmailSettings(null, {}, buildContext({ user: EDITOR }))
    ).rejects.toThrow('Permission required');
    await expect(
      applicationEmailMutations.updateApplicationEmailSettings(
        null,
        { settings: settings() },
        buildContext({ user: null })
      )
    ).rejects.toThrow('Authentication required');
  });
});

describe('previewApplicationEmail', () => {
  it('renders an unsaved draft for a sample rider', async () => {
    const draft = settings(s => {
      s.applicationReceived.heading = 'Hello {first_name}, thanks for {rally}';
    });
    const preview = await applicationEmailQueries.previewApplicationEmail(
      null,
      { kind: 'APPLICATION_RECEIVED', settings: draft },
      buildContext()
    );
    expect(preview.subject).toBe('Your application for Mongolia 2027 has been received');
    expect(preview.html).toContain('Hello Alex, thanks for Mongolia 2027');
  });

  it('renders the saved acceptance link email when no draft is given', async () => {
    const preview = await applicationEmailQueries.previewApplicationEmail(
      null,
      { kind: 'ACCEPTANCE_INVITE' },
      buildContext()
    );
    expect(preview.html).toContain('Complete your acceptance letter');
  });
});

describe('sendApplicationToTeam', () => {
  it('emails the full application to every address, with the note and who sent it', async () => {
    const result = await applicationEmailMutations.sendApplicationToTeam(
      null,
      {
        applicationId: 'app-1',
        to: ['Bat@Example.com', 'sara@example.org'],
        note: 'Can you call him?',
      },
      buildContext()
    );

    expect(result.sentTo).toEqual(['bat@example.com', 'sara@example.org']);
    const email = (sendEmail as jest.Mock).mock.calls[0][0];
    expect(email.to).toEqual(['bat@example.com', 'sara@example.org']);
    expect(email.replyTo).toBe('manager@example.com');
    expect(email.subject).toBe('Rally application: Peter Schulert for Mongolia 2027');
    expect(email.html).toContain('Sent by Mia Manager');
    expect(email.html).toContain('Can you call him?');
    expect(email.html).toContain('peter@example.com');
    expect(email.html).toContain('1 Main St');
    expect(email.html).toContain('Jan 31, 1966');
    expect(email.html).toContain('https://youtu.be/abc');
  });

  it('looks the application up in the request organisation only', async () => {
    const ctx = buildContext();
    await applicationEmailMutations.sendApplicationToTeam(
      null,
      { applicationId: 'app-1', to: ['a@b.co'] },
      ctx
    );
    expect(ctx.prisma.rallyApplication.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'app-1', tenantId: 'tenant-1', deletedAt: null } })
    );
  });

  it('refuses bad addresses, too many addresses and a missing application', async () => {
    await expect(
      applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'app-1', to: ['nope'] },
        buildContext()
      )
    ).rejects.toThrow('"nope" is not an email address.');
    const many = Array.from({ length: 11 }, (_, i) => `p${i}@example.com`);
    await expect(
      applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'app-1', to: many },
        buildContext()
      )
    ).rejects.toThrow('Add at most 10 email addresses.');
    await expect(
      applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'x', to: ['a@b.co'] },
        buildContext({ app: null })
      )
    ).rejects.toThrow('Application not found');
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it('says so when the email could not be sent', async () => {
    (sendEmail as jest.Mock).mockResolvedValue({ sent: false, reason: 'Resend API error: 500' });
    await expect(
      applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'app-1', to: ['a@b.co'] },
        buildContext()
      )
    ).rejects.toThrow('The email could not be sent. Please try again.');
  });

  it('is only for people who manage applications', async () => {
    await expect(
      applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'app-1', to: ['a@b.co'] },
        buildContext({ user: EDITOR })
      )
    ).rejects.toThrow('Permission required');
  });
});

describe('teamAlertRecipients', () => {
  it('uses the saved addresses, or the fallback when there are none', () => {
    expect(teamAlertRecipients(settings(s => (s.alertRecipients = ['a@b.co', 'c@d.co'])))).toEqual([
      'a@b.co',
      'c@d.co',
    ]);
    expect(teamAlertRecipients(settings())).toEqual(['info@mongolec.org']);
  });
});

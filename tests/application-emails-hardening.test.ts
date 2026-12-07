jest.mock('../src/libs/email', () => ({
  sendEmail: jest.fn(),
  getAdminNotifyEmail: jest.fn(),
}));

import {
  applicationEmailMutations,
  SEND_TO_TEAM_LIMIT_PER_HOUR,
} from '../src/graphql/resolvers/application-emails';
import {
  DEFAULT_APPLICATION_EMAIL_SETTINGS,
  parseRecipientList,
  type ApplicationEmailSettings,
} from '../src/libs/application-emails/email-settings';
import { emailSettingsForSending } from '../src/libs/application-emails/settings-store';
import { sendTeamAlert } from '../src/libs/application-emails/team-alert';
import {
  adminApplicationNotificationEmail,
  applicationForTeamEmail,
} from '../src/libs/email-templates/application';
import { adminAcceptanceReceivedEmail } from '../src/libs/email-templates/acceptance';
import { sendEmail, getAdminNotifyEmail } from '../src/libs/email';

const settings = (
  change: (s: ApplicationEmailSettings) => void = () => {}
): ApplicationEmailSettings => {
  const copy: ApplicationEmailSettings = JSON.parse(
    JSON.stringify(DEFAULT_APPLICATION_EMAIL_SETTINGS)
  );
  change(copy);
  return copy;
};

function context({ saved = null as unknown, userId = 'admin-1' } = {}) {
  return {
    tenant: { id: 'tenant-1' },
    user: {
      id: userId,
      email: 'manager@example.com',
      firstName: 'Mia',
      lastName: 'Manager',
      roles: ['admin'],
      permissions: [],
    },
    prisma: {
      setting: {
        findUnique: jest
          .fn()
          .mockResolvedValue(saved ? { value: saved, updatedAt: new Date() } : null),
        upsert: jest
          .fn()
          .mockImplementation(({ create }: any) =>
            Promise.resolve({ value: create.value, updatedAt: new Date() })
          ),
        deleteMany: jest.fn(),
      },
      rallyApplication: {
        findFirst: jest.fn().mockResolvedValue({
          id: 'app-1',
          firstName: 'Peter',
          lastName: 'Schulert',
          email: 'peter@example.com',
          rally: { slug: 'mongolia-2027', title: { en: 'Mongolia 2027' } },
        }),
      },
    },
  } as any;
}

const flushPromises = () => new Promise(resolve => setImmediate(resolve));

beforeEach(() => {
  jest.clearAllMocks();
  (sendEmail as jest.Mock).mockResolvedValue({ sent: true });
  (getAdminNotifyEmail as jest.Mock).mockReturnValue('info@mongolec.org');
});

describe('a bad saved address cannot lose the team alerts', () => {
  it('sends the alert to the default team address when the saved addresses are refused', async () => {
    (sendEmail as jest.Mock).mockResolvedValueOnce({
      sent: false,
      reason: 'Resend API error: 422',
    });
    await sendTeamAlert(
      ['typo@gmial.con'],
      { subject: 'New rally application: A B', html: '<p>x</p>' },
      'a@b.co'
    );
    expect(sendEmail).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ to: ['info@mongolec.org'], subject: 'New rally application: A B' })
    );
  });

  it('does not send twice to the default address', async () => {
    (sendEmail as jest.Mock).mockResolvedValue({ sent: false, reason: 'down' });
    await sendTeamAlert(['info@mongolec.org'], { subject: 's', html: 'h' });
    expect(sendEmail).toHaveBeenCalledTimes(1);
  });

  it('refuses addresses without a real top-level domain', () => {
    expect(parseRecipientList(['a@b.c']).errors).toEqual(['"a@b.c" is not an email address.']);
    expect(parseRecipientList(['a@b.co']).errors).toEqual([]);
  });

  it('answers a huge list with one short message', () => {
    const many = Array.from({ length: 5000 }, (_, i) => `p${i}@example.com`);
    expect(parseRecipientList(many).errors).toEqual(['Add at most 10 email addresses.']);
  });
});

describe('team email subjects stay on one line', () => {
  const sneaky = {
    id: 'app-1',
    firstName: 'Eve\r\nBcc: x@y.zz',
    lastName: 'Doe',
    email: 'eve@example.com',
    rallyTitle: 'Mongolia 2027',
  };

  it('for the new-application alert, Send to team and acceptance received', () => {
    for (const subject of [
      adminApplicationNotificationEmail(sneaky).subject,
      applicationForTeamEmail(sneaky, { sentBy: 'Mia\nManager', note: null }).subject,
      adminAcceptanceReceivedEmail({ ...sneaky }).subject,
    ]) {
      expect(subject).not.toMatch(/[\r\n]/);
      expect(subject).toContain('Eve Bcc: x@y.zz Doe');
    }
  });
});

describe('stored settings are checked again before sending', () => {
  it('uses the default wording when the stored wording is not valid', async () => {
    const broken = settings(s => {
      s.acceptanceInvite.paragraphs = [];
      s.applicationReceived.heading = 'Hi {nickname}';
    });
    expect(await emailSettingsForSending(context({ saved: broken }).prisma, 'tenant-1')).toEqual(
      DEFAULT_APPLICATION_EMAIL_SETTINGS
    );
  });
});

describe('sendApplicationToTeam is limited per admin', () => {
  it(`allows ${SEND_TO_TEAM_LIMIT_PER_HOUR} sends an hour, then refuses`, async () => {
    const ctx = context({ userId: `limit-${Date.now()}` });
    for (let i = 0; i < SEND_TO_TEAM_LIMIT_PER_HOUR; i += 1) {
      await applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'app-1', to: ['a@b.co'] },
        ctx
      );
    }
    await expect(
      applicationEmailMutations.sendApplicationToTeam(
        null,
        { applicationId: 'app-1', to: ['a@b.co'] },
        ctx
      )
    ).rejects.toThrow('Too many');
  });
});

describe('changing the alert addresses is announced to the old ones', () => {
  it('tells the default address when alerts move away from it', async () => {
    const next = settings(s => (s.alertRecipients = ['new@example.org']));
    await applicationEmailMutations.updateApplicationEmailSettings(
      null,
      { settings: next },
      context()
    );
    await flushPromises();
    expect(sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: ['info@mongolec.org'],
        subject: 'Application alerts now go to new@example.org',
      })
    );
    expect((sendEmail as jest.Mock).mock.calls[0][0].html).toContain('Mia Manager');
  });

  it('tells the previously saved addresses, and says nothing when the addresses did not change', async () => {
    const before = settings(s => (s.alertRecipients = ['old@example.org']));
    await applicationEmailMutations.updateApplicationEmailSettings(
      null,
      { settings: settings(s => (s.alertRecipients = ['new@example.org', 'old@example.org'])) },
      context({ saved: before })
    );
    await flushPromises();
    expect(sendEmail).toHaveBeenCalledWith(expect.objectContaining({ to: ['old@example.org'] }));

    jest.clearAllMocks();
    await applicationEmailMutations.updateApplicationEmailSettings(
      null,
      { settings: before },
      context({ saved: before })
    );
    await flushPromises();
    expect(sendEmail).not.toHaveBeenCalled();
  });
});

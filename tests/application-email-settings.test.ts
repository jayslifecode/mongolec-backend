import {
  DEFAULT_APPLICATION_EMAIL_SETTINGS,
  mergeEmailSettingsWithDefaults,
  parseRecipientList,
  validateApplicationEmailSettings,
  type ApplicationEmailSettings,
} from '../src/libs/application-emails/email-settings';
import {
  renderAcceptanceInviteEmail,
  renderApplicationReceivedEmail,
} from '../src/libs/application-emails/email-render';

const clone = (): ApplicationEmailSettings =>
  JSON.parse(JSON.stringify(DEFAULT_APPLICATION_EMAIL_SETTINGS));

describe("default application emails keep today's wording", () => {
  it('"we received your application"', () => {
    const email = renderApplicationReceivedEmail(
      DEFAULT_APPLICATION_EMAIL_SETTINGS.applicationReceived,
      {
        firstName: 'Peter',
        lastName: 'Schulert',
        rallyTitle: 'Mongolia 2027',
      }
    );
    expect(email.subject).toBe('Your application for Mongolia 2027 has been received');
    expect(email.html).toContain('Thanks for applying, Peter!');
    expect(email.html).toContain('We&#39;ve received your application for Mongolia 2027.');
    expect(email.html).toContain(
      'Our team will review your submission and get back to you soon with next steps.'
    );
    expect(email.html).toContain('Ride with purpose,<br/>The Rally for Rangers Team');
  });

  it('the acceptance link email', () => {
    const email = renderAcceptanceInviteEmail(DEFAULT_APPLICATION_EMAIL_SETTINGS.acceptanceInvite, {
      firstName: 'Peter',
      rallyTitle: 'Mongolia 2027',
      acceptanceUrl: 'https://rallyforrangers.org/acceptance/abc',
    });
    expect(email.subject).toBe("You're selected for Rally for Rangers Mongolia 2027");
    expect(email.html).toContain('Congratulations, Peter!');
    expect(email.html).toContain('selected as a rider for Mongolia 2027.');
    expect(email.html).toContain('href="https://rallyforrangers.org/acceptance/abc"');
    expect(email.html).toContain('Complete your acceptance letter');
  });
});

describe('rendering edited emails', () => {
  it('escapes what the team typed and what the applicant typed, and keeps line breaks', () => {
    const text = {
      ...clone().applicationReceived,
      paragraphs: ['<script>x</script> for {rally}\nSee you soon'],
    };
    const email = renderApplicationReceivedEmail(text, {
      firstName: '<b>Al</b>',
      lastName: 'R',
      rallyTitle: 'Mongolia & Co',
    });
    expect(email.html).toContain(
      '&lt;script&gt;x&lt;/script&gt; for Mongolia &amp; Co<br/>See you soon'
    );
    expect(email.html).toContain('Thanks for applying, &lt;b&gt;Al&lt;/b&gt;!');
    expect(email.html).not.toContain('<script>');
  });

  it('fills the subject as plain text', () => {
    const text = { ...clone().applicationReceived, subject: '{first_name} {last_name}: {rally}' };
    expect(
      renderApplicationReceivedEmail(text, {
        firstName: 'Ann',
        lastName: 'Kim',
        rallyTitle: 'Peru 2026',
      }).subject
    ).toBe('Ann Kim: Peru 2026');
  });
});

describe('validateApplicationEmailSettings', () => {
  it('accepts the defaults', () => {
    expect(validateApplicationEmailSettings(clone()).errors).toEqual([]);
  });

  it('rejects something that is not settings', () => {
    expect(validateApplicationEmailSettings('hello').errors).toEqual([
      'The email settings are not in the expected format.',
    ]);
  });

  it('names a placeholder that the email cannot fill', () => {
    const settings = clone();
    settings.acceptanceInvite.paragraphs[0] = 'See you, {first_name} {last_name}, at {start_city}.';
    expect(validateApplicationEmailSettings(settings).errors).toEqual([
      'Acceptance link email paragraph 1 uses {last_name}, {start_city}. You can use {first_name}, {rally}.',
    ]);
  });

  it('checks required text, lengths and line breaks in the subject', () => {
    const settings = clone();
    settings.applicationReceived.subject = 'Hello\nthere';
    settings.applicationReceived.heading = '';
    settings.applicationReceived.paragraphs = ['ok', ' '];
    settings.acceptanceInvite.buttonLabel = 'x'.repeat(61);
    settings.acceptanceInvite.paragraphs = Array.from({ length: 11 }, () => 'p');
    const { errors } = validateApplicationEmailSettings(settings);
    expect(errors).toContain('Application received email subject must be one line.');
    expect(errors).toContain('Application received email heading is empty.');
    expect(errors).toContain('Application received email paragraph 2 is empty.');
    expect(errors).toContain('Acceptance link email button text is longer than 60 characters.');
    expect(errors).toContain('Acceptance link email can have at most 10 paragraphs.');
  });

  it('cleans the alert addresses: trimmed, lower-case, each once', () => {
    const settings = {
      ...clone(),
      alertRecipients: [' Team@Example.com ', 'team@example.com', 'boss@example.org'],
    };
    expect(validateApplicationEmailSettings(settings).settings?.alertRecipients).toEqual([
      'team@example.com',
      'boss@example.org',
    ]);
  });

  it('rejects a bad address and more than 10', () => {
    expect(
      validateApplicationEmailSettings({ ...clone(), alertRecipients: ['not-an-email'] }).errors
    ).toEqual(['"not-an-email" is not an email address.']);
    const many = Array.from({ length: 11 }, (_, i) => `p${i}@example.com`);
    expect(validateApplicationEmailSettings({ ...clone(), alertRecipients: many }).errors).toEqual([
      'Add at most 10 email addresses.',
    ]);
  });

  it('returns a trimmed copy without changing the input', () => {
    const settings = clone();
    settings.applicationReceived.heading = '  Hi {first_name}  ';
    const result = validateApplicationEmailSettings(settings);
    expect(result.settings?.applicationReceived.heading).toBe('Hi {first_name}');
    expect(settings.applicationReceived.heading).toBe('  Hi {first_name}  ');
  });
});

describe('parseRecipientList', () => {
  it('splits a typed list on commas, semicolons, spaces and new lines', () => {
    expect(parseRecipientList('a@x.com, b@y.org; c@z.net\nA@x.com').recipients).toEqual([
      'a@x.com',
      'b@y.org',
      'c@z.net',
    ]);
  });

  it('needs at least one address when asked to', () => {
    expect(parseRecipientList([], { min: 1 }).errors).toEqual(['Add at least one email address.']);
  });
});

describe('mergeEmailSettingsWithDefaults', () => {
  it('fills what a saved setting lacks from the defaults', () => {
    const merged = mergeEmailSettingsWithDefaults({ version: 1, alertRecipients: ['a@b.co'] });
    expect(merged.alertRecipients).toEqual(['a@b.co']);
    expect(merged.applicationReceived).toEqual(
      DEFAULT_APPLICATION_EMAIL_SETTINGS.applicationReceived
    );
    expect(merged.acceptanceInvite).toEqual(DEFAULT_APPLICATION_EMAIL_SETTINGS.acceptanceInvite);
  });

  it('falls back to the defaults for anything that is not an object', () => {
    expect(mergeEmailSettingsWithDefaults(null)).toEqual(DEFAULT_APPLICATION_EMAIL_SETTINGS);
  });
});

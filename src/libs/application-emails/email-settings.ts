/**
 * The tenant's application emails (2026-12-07): who gets the team alerts, and the wording of the
 * two automatic emails to applicants. Stored as JSON in `settings`; no row = these defaults, which
 * reproduce the wording the emails had before they were editable.
 */

export const APPLICATION_EMAILS_SETTING_KEY = 'rfr.application-emails';

export interface EditableEmail {
  subject: string;
  heading: string;
  paragraphs: string[];
  signOff: string;
}

export interface InviteEmailText extends EditableEmail {
  buttonLabel: string;
}

export interface ApplicationEmailSettings {
  version: 1;
  /** Who gets "new application" and "acceptance letter received"; empty = the default team address. */
  alertRecipients: string[];
  /** To the applicant when they apply. */
  applicationReceived: EditableEmail;
  /** To a rider when their application is approved, with their acceptance-letter link. */
  acceptanceInvite: InviteEmailText;
}

export type EditableEmailKey = 'applicationReceived' | 'acceptanceInvite';

const SIGN_OFF = 'Ride with purpose,\nThe Rally for Rangers Team';

export const DEFAULT_APPLICATION_EMAIL_SETTINGS: ApplicationEmailSettings = {
  version: 1,
  alertRecipients: [],
  applicationReceived: {
    subject: 'Your application for {rally} has been received',
    heading: 'Thanks for applying, {first_name}!',
    paragraphs: [
      "We've received your application for {rally}.",
      'Our team will review your submission and get back to you soon with next steps.',
    ],
    signOff: SIGN_OFF,
  },
  acceptanceInvite: {
    subject: "You're selected for Rally for Rangers {rally}",
    heading: 'Congratulations, {first_name}!',
    paragraphs: [
      'We are pleased to let you know you have been selected as a rider for {rally}.',
      'Please read and sign your Commitment Letter and Liability Agreement, and upload your photo and bio, within two weeks using your personal link below.',
    ],
    buttonLabel: 'Complete your acceptance letter',
    signOff: SIGN_OFF,
  },
};

/** Placeholders each email can fill. */
export const EMAIL_PLACEHOLDERS: Record<EditableEmailKey, readonly string[]> = {
  applicationReceived: ['first_name', 'last_name', 'rally'],
  acceptanceInvite: ['first_name', 'rally'],
};

const EMAIL_LABELS: Record<EditableEmailKey, string> = {
  applicationReceived: 'Application received email',
  acceptanceInvite: 'Acceptance link email',
};

export const MAX_RECIPIENTS = 10;
const LIMITS = {
  subject: 200,
  heading: 200,
  paragraph: 2000,
  paragraphs: 10,
  signOff: 300,
  buttonLabel: 60,
} as const;
/** user@domain.tld with a letters-only top-level domain of 2+ characters; no spaces or <>,; */
const EMAIL_ADDRESS = /^[^\s@,;<>]+@[^\s@,;<>]+\.[A-Za-z]{2,}$/;
/** Longer lists are refused before they are read, so the error stays short. */
const MAX_LIST_INPUT = 100;
/** `{first_name}`-style names; braces around anything else are ordinary text. */
export const PLACEHOLDER = /\{([a-z_]+)\}/g;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const asText = (value: unknown): string => (typeof value === 'string' ? value : '');

export interface RecipientList {
  recipients: string[];
  errors: string[];
}

/** Addresses from a list or typed text (commas, semicolons, spaces, new lines): trimmed, lower-case, each once. */
export function parseRecipientList(
  value: unknown,
  { min = 0, max = MAX_RECIPIENTS } = {}
): RecipientList {
  const items = Array.isArray(value)
    ? value
    : typeof value === 'string'
      ? value.split(/[\s,;]+/)
      : [];
  if (items.length > MAX_LIST_INPUT) {
    return { recipients: [], errors: [`Add at most ${max} email addresses.`] };
  }
  const recipients = [
    ...new Set(items.map(item => asText(item).trim().toLowerCase()).filter(Boolean)),
  ];
  const errors = recipients
    .filter(address => !EMAIL_ADDRESS.test(address))
    .map(address => `"${address}" is not an email address.`);
  if (recipients.length > max) errors.push(`Add at most ${max} email addresses.`);
  if (recipients.length < min) errors.push('Add at least one email address.');
  return { recipients, errors };
}

function unknownPlaceholders(text: string, allowed: readonly string[]): string[] {
  const used = [...text.matchAll(PLACEHOLDER)].map(match => match[1]);
  return [...new Set(used.filter(name => !allowed.includes(name)))];
}

interface FieldCheck {
  label: string;
  value: string;
  max: number;
  required: boolean;
  oneLine?: boolean;
}

function checkField(prefix: string, field: FieldCheck, allowed: readonly string[]): string[] {
  const errors: string[] = [];
  if (field.required && !field.value) errors.push(`${prefix} ${field.label} is empty.`);
  if (field.value.length > field.max)
    errors.push(`${prefix} ${field.label} is longer than ${field.max} characters.`);
  if (field.oneLine && /[\r\n]/.test(field.value))
    errors.push(`${prefix} ${field.label} must be one line.`);
  const unknown = unknownPlaceholders(field.value, allowed);
  if (unknown.length > 0) {
    const list = (names: readonly string[]) => names.map(name => `{${name}}`).join(', ');
    errors.push(`${prefix} ${field.label} uses ${list(unknown)}. You can use ${list(allowed)}.`);
  }
  return errors;
}

function cleanEmail(
  raw: unknown,
  key: EditableEmailKey
): { text: InviteEmailText; errors: string[] } {
  const source = isRecord(raw) ? raw : {};
  const prefix = EMAIL_LABELS[key];
  const allowed = EMAIL_PLACEHOLDERS[key];
  const paragraphs = Array.isArray(source.paragraphs)
    ? source.paragraphs.map(p => asText(p).trim())
    : [];
  const text: InviteEmailText = {
    subject: asText(source.subject).trim(),
    heading: asText(source.heading).trim(),
    paragraphs,
    signOff: asText(source.signOff).trim(),
    buttonLabel: asText(source.buttonLabel).trim(),
  };

  const errors = [
    ...checkField(
      prefix,
      { label: 'subject', value: text.subject, max: LIMITS.subject, required: true, oneLine: true },
      allowed
    ),
    ...checkField(
      prefix,
      { label: 'heading', value: text.heading, max: LIMITS.heading, required: true },
      allowed
    ),
    ...checkField(
      prefix,
      { label: 'sign-off', value: text.signOff, max: LIMITS.signOff, required: false },
      allowed
    ),
  ];
  if (paragraphs.length === 0) errors.push(`${prefix} needs at least one paragraph.`);
  if (paragraphs.length > LIMITS.paragraphs)
    errors.push(`${prefix} can have at most ${LIMITS.paragraphs} paragraphs.`);
  paragraphs.slice(0, LIMITS.paragraphs).forEach((value, i) => {
    errors.push(
      ...checkField(
        prefix,
        { label: `paragraph ${i + 1}`, value, max: LIMITS.paragraph, required: true },
        allowed
      )
    );
  });
  if (key === 'acceptanceInvite') {
    errors.push(
      ...checkField(
        prefix,
        { label: 'button text', value: text.buttonLabel, max: LIMITS.buttonLabel, required: true },
        allowed
      )
    );
  }
  return { text, errors };
}

function withoutButton({ buttonLabel: _unused, ...text }: InviteEmailText): EditableEmail {
  return text;
}

/** Checks settings from the admin; returns a trimmed copy when they are usable, else the reasons. */
export function validateApplicationEmailSettings(value: unknown): {
  settings?: ApplicationEmailSettings;
  errors: string[];
} {
  if (!isRecord(value)) return { errors: ['The email settings are not in the expected format.'] };
  const recipients = parseRecipientList(value.alertRecipients ?? []);
  const received = cleanEmail(value.applicationReceived, 'applicationReceived');
  const invite = cleanEmail(value.acceptanceInvite, 'acceptanceInvite');
  const errors = [...recipients.errors, ...received.errors, ...invite.errors];
  if (errors.length > 0) return { errors };
  return {
    settings: {
      version: 1,
      alertRecipients: recipients.recipients,
      applicationReceived: withoutButton(received.text),
      acceptanceInvite: invite.text,
    },
    errors: [],
  };
}

function mergeEmail<T extends EditableEmail>(fallback: T, saved: unknown): T {
  if (!isRecord(saved)) return fallback;
  const merged = { ...fallback };
  for (const key of Object.keys(fallback) as (keyof T)[]) {
    const value = saved[key as string];
    const expected = fallback[key];
    if (
      Array.isArray(expected)
        ? Array.isArray(value) && value.every(v => typeof v === 'string')
        : typeof value === typeof expected
    ) {
      merged[key] = value as T[keyof T];
    }
  }
  return merged;
}

/** A stored setting with anything missing or malformed taken from the defaults. */
export function mergeEmailSettingsWithDefaults(value: unknown): ApplicationEmailSettings {
  if (!isRecord(value)) return DEFAULT_APPLICATION_EMAIL_SETTINGS;
  const recipients = Array.isArray(value.alertRecipients)
    ? value.alertRecipients.filter((r): r is string => typeof r === 'string')
    : [];
  return {
    version: 1,
    alertRecipients: recipients,
    applicationReceived: mergeEmail(
      DEFAULT_APPLICATION_EMAIL_SETTINGS.applicationReceived,
      value.applicationReceived
    ),
    acceptanceInvite: mergeEmail(
      DEFAULT_APPLICATION_EMAIL_SETTINGS.acceptanceInvite,
      value.acceptanceInvite
    ),
  };
}

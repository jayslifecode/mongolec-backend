import { adminUrl, escapeHtml, readableAnswer, renderButton, renderDetailsTable, renderEmailLayout } from './shared';

export interface ApplicationEmailData {
  firstName: string;
  lastName: string;
  email: string;
  rallyTitle: string;
}

export interface EmailTemplate {
  subject: string;
  html: string;
}

/** What the team notification shows; the fields come straight from the saved application. */
export interface AdminApplicationEmailData extends ApplicationEmailData {
  id: string;
  phone?: string | null;
  country?: string | null;
  city?: string | null;
  isRider?: boolean | null;
  hasValidPassport?: boolean | null;
  hasMotorcycleLicense?: boolean | null;
  isMedicalProfessional?: boolean | null;
  medicalCertificationType?: string | null;
  ridingExperience?: unknown;
  motivation?: unknown;
  travelExperience?: unknown;
  howHeard?: string | null;
  emergencyContactFirstName?: string | null;
  emergencyContactLastName?: string | null;
  emergencyContactPhone?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactEmail?: string | null;
  birthdate?: Date | string | null;
  address?: unknown;
  dietaryRestrictions?: unknown;
  socialMediaLinks?: unknown;
  ridingVideoUrl?: string | null;
  futureLocations?: unknown;
}

function yesNo(value: boolean | null | undefined): string {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return '';
}

function joinParts(...parts: Array<string | null | undefined>): string {
  return parts.map(part => (part ?? '').trim()).filter(Boolean).join(' ');
}

/** "Jan 31, 1966"; birthdates are calendar days, read in UTC. */
function formatBirthdate(value: Date | string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

/** The website stores the address as { street, state, postalCode } next to city and country. */
function formatAddress(data: AdminApplicationEmailData): string {
  const address = (data.address && typeof data.address === 'object' ? data.address : {}) as Record<string, unknown>;
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  return [text(address.street), text(data.city), text(address.state), text(address.postalCode), text(data.country)]
    .filter(Boolean)
    .join(', ');
}

/** Every answer the team needs, in the order of the application form (empty rows are dropped). */
function applicationDetailRows(data: AdminApplicationEmailData): Array<readonly [string, string]> {
  const fullName = `${data.firstName} ${data.lastName}`.trim();
  const medical = data.isMedicalProfessional
    ? joinParts('Yes', data.medicalCertificationType ? `(${data.medicalCertificationType})` : '')
    : yesNo(data.isMedicalProfessional);
  const emergency = joinParts(
    data.emergencyContactFirstName,
    data.emergencyContactLastName,
    data.emergencyContactRelationship ? `(${data.emergencyContactRelationship})` : '',
    data.emergencyContactPhone ? `· ${data.emergencyContactPhone}` : '',
    data.emergencyContactEmail ? `· ${data.emergencyContactEmail}` : ''
  );
  return [
    ['Rally', data.rallyTitle],
    ['Applicant', fullName],
    ['Email', data.email],
    ['Phone', data.phone ?? ''],
    ['Birthdate', formatBirthdate(data.birthdate)],
    ['Address', formatAddress(data)],
    ['Joining as', data.isRider === false ? 'Supporter' : data.isRider ? 'Rider' : ''],
    ['Valid passport', yesNo(data.hasValidPassport)],
    ['Motorcycle licence', yesNo(data.hasMotorcycleLicense)],
    ['Medical professional', medical],
    ['Riding experience', readableAnswer(data.ridingExperience)],
    ['Riding video', data.ridingVideoUrl ?? ''],
    ['Why they want to ride', readableAnswer(data.motivation)],
    ['Travel experience', readableAnswer(data.travelExperience)],
    ['Dietary needs', readableAnswer(data.dietaryRestrictions)],
    ['Social media', readableAnswer(data.socialMediaLinks)],
    ['Future rallies of interest', readableAnswer(data.futureLocations)],
    ['Heard about us', data.howHeard ?? ''],
    ['Emergency contact', emergency],
  ];
}

export function adminApplicationNotificationEmail(data: AdminApplicationEmailData): EmailTemplate {
  const fullName = `${data.firstName} ${data.lastName}`.trim();
  return {
    subject: `New rally application: ${fullName} for ${data.rallyTitle}`,
    html: renderEmailLayout({
      preheading: `New application from ${fullName} for ${data.rallyTitle}`,
      bodyHtml: `
        <h1 style="font-size:20px;margin:0 0 16px;">New Rally Application</h1>
        ${renderDetailsTable(applicationDetailRows(data))}
        ${renderButton('Open the application', adminUrl(`/applications/${data.id}`))}
      `,
    }),
  };
}

export interface SentToTeamOptions {
  /** The admin who sent it, e.g. "Mia Manager". */
  sentBy: string;
  note?: string | null;
}

/** An application a team admin chose to email to colleagues (who may not use the admin). */
export function applicationForTeamEmail(data: AdminApplicationEmailData, { sentBy, note }: SentToTeamOptions): EmailTemplate {
  const fullName = `${data.firstName} ${data.lastName}`.trim();
  const trimmedNote = (note ?? '').trim();
  const noteHtml = trimmedNote
    ? `<p style="margin:0 0 16px;padding:12px 14px;background-color:#f5f0e8;border-radius:6px;white-space:pre-line;">${escapeHtml(trimmedNote)}</p>`
    : '';
  return {
    subject: `Rally application: ${fullName} for ${data.rallyTitle}`,
    html: renderEmailLayout({
      preheading: `${sentBy} shared ${fullName}'s application for ${data.rallyTitle}`,
      bodyHtml: `
        <h1 style="font-size:20px;margin:0 0 8px;">Rally Application</h1>
        <p style="margin:0 0 16px;color:#6b5d52;">Sent by ${escapeHtml(sentBy)} from the Rally for Rangers admin.</p>
        ${noteHtml}
        ${renderDetailsTable(applicationDetailRows(data))}
        ${renderButton('Open in the admin', adminUrl(`/applications/${data.id}`))}
      `,
    }),
  };
}

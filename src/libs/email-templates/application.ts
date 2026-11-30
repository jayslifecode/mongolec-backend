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

export function applicantConfirmationEmail(data: ApplicationEmailData): EmailTemplate {
  const rallyTitle = escapeHtml(data.rallyTitle);
  const firstName = escapeHtml(data.firstName);

  return {
    subject: `Your application for ${data.rallyTitle} has been received`,
    html: renderEmailLayout({
      preheading: `We received your application for ${data.rallyTitle}`,
      bodyHtml: `
        <h1 style="font-size:20px;margin:0 0 16px;">Thanks for applying, ${firstName}!</h1>
        <p>We've received your application for <strong>${rallyTitle}</strong>.</p>
        <p>Our team will review your submission and get back to you soon with next steps.</p>
        <p style="margin-top:24px;">Ride with purpose,<br/>The Rally for Rangers Team</p>
      `,
    }),
  };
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
}

function yesNo(value: boolean | null | undefined): string {
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return '';
}

function joinParts(...parts: Array<string | null | undefined>): string {
  return parts.map(part => (part ?? '').trim()).filter(Boolean).join(' ');
}

export function adminApplicationNotificationEmail(data: AdminApplicationEmailData): EmailTemplate {
  const fullName = `${data.firstName} ${data.lastName}`.trim();
  const location = [data.city, data.country].map(part => (part ?? '').trim()).filter(Boolean).join(', ');
  const medical = data.isMedicalProfessional
    ? joinParts('Yes', data.medicalCertificationType ? `(${data.medicalCertificationType})` : '')
    : yesNo(data.isMedicalProfessional);
  const emergency = joinParts(
    data.emergencyContactFirstName,
    data.emergencyContactLastName,
    data.emergencyContactRelationship ? `(${data.emergencyContactRelationship})` : '',
    data.emergencyContactPhone ? `· ${data.emergencyContactPhone}` : ''
  );

  return {
    subject: `New rally application: ${fullName} for ${data.rallyTitle}`,
    html: renderEmailLayout({
      preheading: `New application from ${fullName} for ${data.rallyTitle}`,
      bodyHtml: `
        <h1 style="font-size:20px;margin:0 0 16px;">New Rally Application</h1>
        ${renderDetailsTable([
          ['Rally', data.rallyTitle],
          ['Applicant', fullName],
          ['Email', data.email],
          ['Phone', data.phone ?? ''],
          ['From', location],
          ['Joining as', data.isRider === false ? 'Supporter' : data.isRider ? 'Rider' : ''],
          ['Valid passport', yesNo(data.hasValidPassport)],
          ['Motorcycle licence', yesNo(data.hasMotorcycleLicense)],
          ['Medical professional', medical],
          ['Riding experience', readableAnswer(data.ridingExperience)],
          ['Why they want to ride', readableAnswer(data.motivation)],
          ['Travel experience', readableAnswer(data.travelExperience)],
          ['Heard about us', data.howHeard ?? ''],
          ['Emergency contact', emergency],
        ])}
        ${renderButton('Open the application', adminUrl(`/applications/${data.id}`))}
      `,
    }),
  };
}

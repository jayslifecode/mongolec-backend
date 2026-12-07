import { escapeHtml, oneLine, renderEmailLayout } from './shared';
import type { EmailTemplate } from './application';

export interface AcceptanceReceivedEmailData {
  firstName: string;
  lastName: string;
  email: string;
  rallyTitle: string;
}

/** Sent to the team when a rider submits their acceptance letter. */
export function adminAcceptanceReceivedEmail(data: AcceptanceReceivedEmailData): EmailTemplate {
  const fullName = escapeHtml(`${data.firstName} ${data.lastName}`);
  const rallyTitle = escapeHtml(data.rallyTitle);
  const email = escapeHtml(data.email);

  return {
    subject: oneLine(`Acceptance letter received: ${data.firstName} ${data.lastName} (${data.rallyTitle})`),
    html: renderEmailLayout({
      preheading: oneLine(`${data.firstName} ${data.lastName} submitted their acceptance letter for ${data.rallyTitle}`),
      bodyHtml: `
        <h1 style="font-size:20px;margin:0 0 16px;">Acceptance Letter Received</h1>
        <p><strong>Rally:</strong> ${rallyTitle}</p>
        <p><strong>Rider:</strong> ${fullName}</p>
        <p><strong>Email:</strong> ${email}</p>
        <p style="margin-top:24px;">Review it on the application in the admin dashboard, then confirm the rider once the deposit is in.</p>
      `,
    }),
  };
}

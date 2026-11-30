import { escapeHtml, renderEmailLayout, type EmailLayoutBrand } from './shared';
import type { EmailTemplate } from './application';

export interface ContactReplyEmailData {
  subject: string;
  body: string;
  brand: EmailLayoutBrand;
  original: { name: string; subject: string; message: string; sentAt: Date };
}

/** Plain text to HTML: every character escaped first, then line breaks kept. */
function textToHtml(text: string): string {
  return escapeHtml(text).replace(/\r?\n/g, '<br/>');
}

/** The branded email an admin's reply goes out in, with the original message quoted below. */
export function contactReplyEmail(data: ContactReplyEmailData): EmailTemplate {
  const { original } = data;
  const sentOn = original.sentAt.toISOString().slice(0, 10);
  return {
    subject: data.subject.replace(/[\r\n]+/g, ' ').trim(),
    html: renderEmailLayout({
      brand: data.brand,
      preheading: data.subject,
      bodyHtml: `
        <p style="margin:0 0 24px;">${textToHtml(data.body)}</p>
        <div style="border-left:3px solid #e05e28;padding:4px 0 4px 16px;color:#6b5d52;font-size:14px;">
          <p style="margin:0 0 8px;">On ${escapeHtml(sentOn)}, ${escapeHtml(original.name)} wrote:</p>
          <p style="margin:0 0 8px;"><strong>${escapeHtml(original.subject)}</strong></p>
          <p style="margin:0;">${textToHtml(original.message)}</p>
        </div>
      `,
    }),
  };
}

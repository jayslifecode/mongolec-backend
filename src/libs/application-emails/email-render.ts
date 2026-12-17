import {
  escapeHtml,
  oneLine,
  renderButton,
  renderEmailLayout,
} from '@/libs/email-templates/shared';
import type { EmailTemplate } from '@/libs/email-templates/application';
import { PLACEHOLDER, type EditableEmail, type InviteEmailText } from './email-settings';
import { splitLinks } from './email-links';

/**
 * Turns the team's wording into the email: placeholders filled, everything escaped (the team's
 * text and the applicant's name are both plain text), line breaks kept. Web addresses in the
 * team's paragraphs and sign-off become links; links are found before the placeholders are
 * filled, so an applicant's name never turns into one.
 */

type Values = Record<string, string>;

function fill(text: string, values: Values): string {
  return text.replace(PLACEHOLDER, (whole, name: string) =>
    Object.hasOwn(values, name) ? values[name] : whole
  );
}

const toHtml = (text: string): string => escapeHtml(text).replace(/\r?\n/g, '<br/>');

const LINK_STYLE = 'color:#a8441c;';

/** HTML for a paragraph or sign-off: links kept, everything else escaped. */
function richHtml(text: string, values: Values): string {
  return splitLinks(text)
    .map(piece =>
      piece.kind === 'text'
        ? toHtml(fill(piece.text, values))
        : `<a href="${escapeHtml(piece.url)}" style="${LINK_STYLE}">${toHtml(fill(piece.label, values))}</a>`
    )
    .join('');
}

/** The same text as the reader sees it, for the inbox preview line. */
function plainText(text: string, values: Values): string {
  return splitLinks(text)
    .map(piece => fill(piece.kind === 'text' ? piece.text : piece.label, values))
    .join('');
}

function renderBody(text: EditableEmail, values: Values, extraHtml = ''): string {
  const paragraphs = text.paragraphs.map(p => `<p>${richHtml(p, values)}</p>`).join('\n');
  const signOff = text.signOff
    ? `<p style="margin-top:24px;">${richHtml(text.signOff, values)}</p>`
    : '';
  return `
        <h1 style="font-size:20px;margin:0 0 16px;">${toHtml(fill(text.heading, values))}</h1>
        ${paragraphs}
        ${extraHtml}
        ${signOff}
      `;
}

function render(text: EditableEmail, values: Values, extraHtml = ''): EmailTemplate {
  return {
    subject: oneLine(fill(text.subject, values)),
    html: renderEmailLayout({
      preheading: oneLine(plainText(text.paragraphs[0] ?? text.heading, values)),
      bodyHtml: renderBody(text, values, extraHtml),
    }),
  };
}

export interface ApplicationReceivedValues {
  firstName: string;
  lastName: string;
  rallyTitle: string;
}

/** To the applicant when they apply. */
export function renderApplicationReceivedEmail(
  text: EditableEmail,
  data: ApplicationReceivedValues
): EmailTemplate {
  return render(text, {
    first_name: data.firstName,
    last_name: data.lastName,
    rally: data.rallyTitle,
  });
}

export interface AcceptanceInviteValues {
  firstName: string;
  rallyTitle: string;
  acceptanceUrl: string;
}

/** To an approved rider: the wording plus the button to their private acceptance-letter link. */
export function renderAcceptanceInviteEmail(
  text: InviteEmailText,
  data: AcceptanceInviteValues
): EmailTemplate {
  const values = { first_name: data.firstName, rally: data.rallyTitle };
  return render(
    text,
    values,
    renderButton(oneLine(fill(text.buttonLabel, values)), data.acceptanceUrl)
  );
}

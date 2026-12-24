import type { AcceptanceLetterTemplate } from './letter-template';

/**
 * Fills an acceptance letter template for one rally and rider. Placeholders are `{name}`;
 * `[[ ... ]]` is an optional part that disappears when a placeholder inside has no value, and
 * `[[A||B]]` shows A when all of A's placeholders have values, otherwise B.
 */

export type LetterValues = Record<string, string | null>;

/** The rendered letter has the template's shape with every string filled in. */
export type RenderedAcceptanceLetter = AcceptanceLetterTemplate;

const PLACEHOLDER = /\{([a-z_]+)\}/g;
const OPTIONAL_PART = /\[\[([\s\S]*?)\]\]/g;

/** The placeholder names the admin can use. */
export const LETTER_PLACEHOLDERS = [
  'first_name',
  'rally',
  'year',
  'location',
  'start_city',
  'minimum_contribution',
  'deposit',
  'final_installment',
  'non_refundable',
  'final_payment_due',
] as const;

const KNOWN = new Set<string>(LETTER_PLACEHOLDERS);

function isKnown(name: string, values: LetterValues): boolean {
  return KNOWN.has(name) || Object.hasOwn(values, name);
}

function valueOf(name: string, values: LetterValues): string | null {
  return Object.hasOwn(values, name) ? values[name] : null;
}

function placeholdersIn(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER)].map((match) => match[1]);
}

/** True when every known placeholder in `text` has a value (unknown names don't count). */
function isComplete(text: string, values: LetterValues): boolean {
  return placeholdersIn(text).every((name) => !isKnown(name, values) || Boolean(valueOf(name, values)));
}

function substitute(text: string, values: LetterValues): string {
  return text.replace(PLACEHOLDER, (whole, name: string) => (isKnown(name, values) ? valueOf(name, values) ?? '' : whole));
}

export function fillPlaceholders(text: string, values: LetterValues): string {
  const resolved = text.replace(OPTIONAL_PART, (_whole, inner: string) => {
    const [preferred, fallback = ''] = inner.split('||');
    if (isComplete(preferred, values)) return preferred;
    return isComplete(fallback, values) ? fallback : '';
  });
  return substitute(resolved, values);
}

interface LetterRally {
  title: unknown;
  location: unknown;
  startDate: Date | string | null;
  acceptanceTerms?: unknown;
}

interface AcceptanceTerms {
  currency?: string | null;
  minimumContribution?: number | null;
  deposit?: number | null;
  nonRefundable?: number | null;
  finalPaymentDue?: string | null;
  startCity?: string | null;
}

function displayText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value && typeof value === 'object') return (value as { en?: string }).en ?? '';
  return '';
}

function money(amount: unknown, currency: string): string | null {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) return null;
  try {
    return new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
  } catch {
    return new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 }).format(amount);
  }
}

function longDate(value: unknown): string | null {
  if (typeof value !== 'string' || !value) return null;
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(date);
}

function startYear(startDate: Date | string | null): string | null {
  if (!startDate) return null;
  const year = new Date(startDate).getUTCFullYear();
  return Number.isNaN(year) ? null : String(year);
}

/** The placeholder values for a rally (and rider), amounts formatted as the letter shows them. */
export function letterValues(rally: LetterRally, firstName: string): LetterValues {
  const terms = (rally.acceptanceTerms && typeof rally.acceptanceTerms === 'object' ? rally.acceptanceTerms : {}) as AcceptanceTerms;
  const currency = terms.currency || 'USD';
  const minimum = terms.minimumContribution;
  const deposit = terms.deposit;
  // A deposit at or above the minimum leaves no final installment to mention.
  const finalInstallment =
    typeof minimum === 'number' && typeof deposit === 'number' && minimum - deposit > 0 ? minimum - deposit : null;
  return {
    first_name: firstName.trim() || null,
    rally: displayText(rally.title).trim() || null,
    year: startYear(rally.startDate),
    location: displayText(rally.location).trim() || null,
    start_city: terms.startCity?.trim() || null,
    minimum_contribution: money(minimum, currency),
    deposit: money(deposit, currency),
    final_installment: money(finalInstallment, currency),
    non_refundable: money(terms.nonRefundable, currency),
    final_payment_due: longDate(terms.finalPaymentDue),
  };
}


export function renderLetter(template: AcceptanceLetterTemplate, values: LetterValues): RenderedAcceptanceLetter {
  const fill = (text: string) => fillPlaceholders(text, values);
  const fillAll = (list: string[]) => list.map(fill);
  const { letter, commitment, liability, photoBio, details } = template;
  return {
    version: 1,
    letter: { title: fill(letter.title), paragraphs: fillAll(letter.paragraphs), signOff: fill(letter.signOff) },
    commitment: {
      intro: fill(commitment.intro),
      items: fillAll(commitment.items),
      payment: fillAll(commitment.payment),
      agreement: fill(commitment.agreement),
    },
    liability: {
      documentUrl: liability.documentUrl,
      agreementBefore: fill(liability.agreementBefore),
      linkText: fill(liability.linkText),
      agreementAfter: fill(liability.agreementAfter),
    },
    photoBio: { intro: fill(photoBio.intro), required: photoBio.required },
    details: {
      shippingAddress: { ...details.shippingAddress, label: fill(details.shippingAddress.label) },
      tshirtSize: { ...details.tshirtSize, label: fill(details.tshirtSize.label) },
      dietaryRestrictions: {
        ...details.dietaryRestrictions,
        label: fill(details.dietaryRestrictions.label),
        placeholder: fill(details.dietaryRestrictions.placeholder),
      },
      roomingPreference: {
        ...details.roomingPreference,
        label: fill(details.roomingPreference.label),
        options: details.roomingPreference.options.map((option) => ({
          ...option,
          label: fill(option.label),
          description: fill(option.description),
        })),
      },
      roommatePreference: { ...details.roommatePreference, label: fill(details.roommatePreference.label) },
      passport: { ...details.passport, label: fill(details.passport.label) },
      questions: { ...details.questions, label: fill(details.questions.label) },
    },
    customQuestions: template.customQuestions.map((question) => ({
      ...question,
      label: fill(question.label),
      ...(question.helpText && { helpText: fill(question.helpText) }),
    })),
  };
}

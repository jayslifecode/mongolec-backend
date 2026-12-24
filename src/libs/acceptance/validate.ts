import type { AcceptanceFileInput } from './files';
import { DEFAULT_ACCEPTANCE_TEMPLATE, type CustomQuestion, type DetailsConfig } from './letter-template';

export interface AcceptanceAddressInput {
  street: string;
  street2?: string | null;
  city: string;
  state?: string | null;
  postalCode?: string | null;
  country: string;
}

export type CustomAnswerValue = string | string[] | boolean;
export type CustomAnswersInput = Record<string, unknown>;

export interface SubmitAcceptanceInput {
  token: string;
  firstName: string;
  lastName: string;
  email: string;
  agreedToCommitment: boolean;
  agreedToLiability: boolean;
  usePastPhotoAndBio: boolean;
  photo?: AcceptanceFileInput | null;
  bio?: string | null;
  /** Null when the team switched the field off in the acceptance letter settings. */
  shippingAddress?: AcceptanceAddressInput | null;
  tshirtSize?: string | null;
  dietaryRestrictions?: string | null;
  roomingPreference?: string | null;
  roommatePreference?: string | null;
  passport?: AcceptanceFileInput | null;
  questions?: string | null;
  /** { [questionId]: string | string[] | boolean } for the letter's custom questions. */
  customAnswers?: CustomAnswersInput | null;
  honeypot?: string | null;
}

/** The parts of the acceptance letter settings that decide what the form asks. */
export interface AcceptanceFormConfig {
  photoBio: { required: boolean };
  details: DetailsConfig;
  customQuestions: CustomQuestion[];
}

export interface CustomAnswerSnapshot {
  id: string;
  label: string;
  answer: string;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_NAME = 100;
const MAX_EMAIL = 200;
const MAX_LINE = 200;
const MAX_TEXT = 5000;
const MAX_SHORT_ANSWER = 300;

function blank(value: string | null | undefined): boolean {
  return typeof value !== 'string' || !value.trim();
}

function tooLong(value: string | null | undefined, max: number): boolean {
  return (value ?? '').length > max;
}

function answersRecord(answers: unknown): Record<string, unknown> {
  return answers && typeof answers === 'object' && !Array.isArray(answers) ? (answers as Record<string, unknown>) : {};
}

/** The answer sent for a question; own keys only, so an id like "toString" never reads a built-in. */
function answerFor(answers: Record<string, unknown>, id: string): unknown {
  return Object.hasOwn(answers, id) ? answers[id] : undefined;
}

/** The error for one custom question's answer, or null when it is acceptable. */
function customAnswerError(question: CustomQuestion, value: unknown): string | null {
  const name = `"${question.label}"`;
  const isEmpty =
    value === undefined ||
    value === null ||
    (typeof value === 'string' && !value.trim()) ||
    (Array.isArray(value) && value.length === 0);
  if (isEmpty) return question.required ? `Please answer ${name}.` : null;

  switch (question.type) {
    case 'YES_NO':
      return typeof value === 'boolean' ? null : `Please answer ${name}.`;
    case 'SINGLE_CHOICE':
      return typeof value === 'string' && question.options.includes(value) ? null : `Please choose from the options for ${name}.`;
    case 'MULTI_CHOICE':
      return Array.isArray(value) && value.every((item) => typeof item === 'string' && question.options.includes(item))
        ? null
        : `Please choose from the options for ${name}.`;
    default: {
      if (typeof value !== 'string') return `Please answer ${name}.`;
      const max = question.type === 'SHORT_TEXT' ? MAX_SHORT_ANSWER : MAX_TEXT;
      return value.length > max ? `Your answer to ${name} must be ${max} characters or fewer.` : null;
    }
  }
}

function addressErrors(address: AcceptanceAddressInput | null | undefined): string[] {
  const value = address ?? ({} as Partial<AcceptanceAddressInput>);
  const errors: string[] = [];
  const add = (condition: boolean, message: string) => condition && errors.push(message);
  add(blank(value.street) || tooLong(value.street, MAX_LINE), 'Please enter your street address.');
  add(tooLong(value.street2, MAX_LINE), 'Street address line 2 is too long.');
  add(blank(value.city) || tooLong(value.city, MAX_LINE), 'Please enter your city.');
  add(tooLong(value.state, MAX_LINE) || tooLong(value.postalCode, MAX_LINE), 'State or postal code is too long.');
  add(blank(value.country) || tooLong(value.country, MAX_LINE), 'Please enter your country.');
  return errors;
}

function detailErrors(input: SubmitAcceptanceInput, details: DetailsConfig): string[] {
  const errors: string[] = [];
  const add = (condition: boolean, message: string) => condition && errors.push(message);

  if (details.shippingAddress.enabled) errors.push(...addressErrors(input.shippingAddress));
  if (details.tshirtSize.enabled) {
    add(!details.tshirtSize.options.includes(input.tshirtSize ?? ''), 'Please choose your T-shirt size.');
  }
  if (details.dietaryRestrictions.enabled) {
    add(
      blank(input.dietaryRestrictions) || tooLong(input.dietaryRestrictions, MAX_TEXT),
      'Please list any allergies or dietary restrictions (or "None").'
    );
  }
  if (details.roomingPreference.enabled) {
    const values = details.roomingPreference.options.map((option) => option.value);
    add(!values.includes(input.roomingPreference ?? ''), 'Please choose a rooming preference.');
  }
  add(tooLong(input.roommatePreference, MAX_LINE), 'Roommate preference must be 200 characters or fewer.');
  add(tooLong(input.questions, MAX_TEXT), 'Questions must be 5000 characters or fewer.');
  return errors;
}

/**
 * Returns user-facing messages for every problem in an acceptance submission (empty = valid).
 * `hasPastProfile`: we already hold a photo or bio for this rider, so "use my past photo and
 * bio" is allowed instead of uploading new ones. `letter`: which built-in fields are switched on,
 * their options, and the custom questions (defaults to the built-in letter).
 */
export function validateAcceptanceInput(
  input: SubmitAcceptanceInput,
  { hasPastProfile, letter = DEFAULT_ACCEPTANCE_TEMPLATE }: { hasPastProfile: boolean; letter?: AcceptanceFormConfig }
): string[] {
  const errors: string[] = [];
  const add = (condition: boolean, message: string) => {
    if (condition) errors.push(message);
  };

  add(blank(input.firstName) || tooLong(input.firstName, MAX_NAME), 'Please enter your first name.');
  add(blank(input.lastName) || tooLong(input.lastName, MAX_NAME), 'Please enter your last name.');
  add(!EMAIL_PATTERN.test((input.email ?? '').trim()) || tooLong(input.email, MAX_EMAIL), 'Please enter a valid email address.');
  add(input.agreedToCommitment !== true, 'Please agree to the Letter of Commitment.');
  add(input.agreedToLiability !== true, 'Please agree to the liability agreement.');

  // The team chooses in the letter whether the photo and bio are required (feedback 2026-12-17);
  // without a photo the roster shows a placeholder.
  if (input.usePastPhotoAndBio) {
    add(!hasPastProfile, "We don't have a past photo and bio for you yet. Please upload them.");
  } else if (letter.photoBio.required) {
    add(!input.photo, 'Please upload your photo.');
    add(blank(input.bio), 'Please write or paste your bio.');
  }
  add(tooLong(input.bio, MAX_TEXT), 'Your bio must be 5000 characters or fewer.');

  errors.push(...detailErrors(input, letter.details));

  const answers = answersRecord(input.customAnswers);
  for (const question of letter.customQuestions) {
    const error = customAnswerError(question, answerFor(answers, question.id));
    if (error) errors.push(error);
  }
  return errors;
}

function answerText(question: CustomQuestion, value: unknown): string {
  if (question.type === 'YES_NO') return value === true ? 'Yes' : value === false ? 'No' : '';
  if (Array.isArray(value)) return [...new Set(value.filter((item) => typeof item === 'string'))].join(', ');
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * What the rider answered, stored with each question's label at the time (the letter can change
 * later), in question order. Unanswered questions and unknown ids are left out.
 */
export function customAnswersSnapshot(questions: CustomQuestion[], answers: unknown): CustomAnswerSnapshot[] {
  const record = answersRecord(answers);
  return questions
    .map((question) => ({ id: question.id, label: question.label, answer: answerText(question, answerFor(record, question.id)) }))
    .filter((entry) => entry.answer !== '');
}

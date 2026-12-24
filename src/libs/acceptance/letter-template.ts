/**
 * The acceptance letter a rider fills in from their private link, as an editable template
 * (Rally for Rangers changes it once or twice a year). Stored per tenant in `settings`; the
 * default below is the wording the website used to hard-code. Placeholders like {rally} are
 * filled per rally and rider by letter-render.ts.
 */

export const QUESTION_TYPES = ['SHORT_TEXT', 'LONG_TEXT', 'SINGLE_CHOICE', 'MULTI_CHOICE', 'YES_NO'] as const;
export type QuestionType = (typeof QUESTION_TYPES)[number];

export interface CustomQuestion {
  id: string;
  label: string;
  helpText?: string;
  type: QuestionType;
  options: string[];
  required: boolean;
}

export interface ToggleField {
  enabled: boolean;
  label: string;
}

export interface RoomingOption {
  value: string;
  label: string;
  description: string;
}

export interface DetailsConfig {
  shippingAddress: ToggleField;
  tshirtSize: ToggleField & { options: string[] };
  dietaryRestrictions: ToggleField & { placeholder: string };
  roomingPreference: ToggleField & { options: RoomingOption[] };
  roommatePreference: ToggleField;
  passport: ToggleField;
  questions: ToggleField;
}

export interface AcceptanceLetterTemplate {
  version: 1;
  letter: { title: string; paragraphs: string[]; signOff: string };
  commitment: { intro: string; items: string[]; payment: string[]; agreement: string };
  liability: { documentUrl: string; agreementBefore: string; linkText: string; agreementAfter: string };
  /** `required`: riders must add a photo and bio (the team's switch, feedback 2026-12-17). */
  photoBio: { intro: string; required: boolean };
  details: DetailsConfig;
  customQuestions: CustomQuestion[];
}

export const DEFAULT_ACCEPTANCE_TEMPLATE: AcceptanceLetterTemplate = {
  version: 1,
  letter: {
    title: 'Acceptance Letter',
    paragraphs: [
      'Congratulations! On behalf of Rally for Rangers (RfR), a project of the Mongol Ecology Center (MEC), we are pleased to inform you of your selection as one of the riders in Rally for Rangers – {rally}.',
      'You and your fellow riders are truly outstanding in your dedication and interest in the success of our mission, providing much-needed motorcycles and other equipment to park rangers around the world. Each year, we have an exceptional group of applicants to choose from, and your demonstrated riding skill, fundraising ability, and commitment to the cause inspired us.',
      'In the next steps you will find your Commitment Letter and Liability Agreement. Please read them thoroughly and sign within two weeks of this selection notice. Once we receive your commitment letter and liability agreement, along with your initial deposit[[ of {deposit}]], your spot in this rally will be secured. If you are unable to commit, we need to know as soon as possible so that we can offer your spot to another rider.',
      'Please also upload your photo and bio to be posted on the RfR website. To see examples of previous rider photos and bios and to meet some of your fellow riders, visit our riders page.',
      'We will schedule our first rider call to go through lots of details and answer your questions.',
      'Again, congratulations on your selection, and thank you for joining us! Please let us know if we can be of any assistance between now and the call with your fellow riders. The MEC Board of Directors and staff members look forward to hosting you and sharing the experiences of this adventure together.',
    ],
    signOff: 'Sincerely,\nThe Rally for Rangers Team',
  },
  commitment: {
    intro:
      'I understand that in choosing to participate in Rally for Rangers {year}, I am committing myself to volunteer with Rally for Rangers (RfR) along with all the other participants of the Rally, and as a volunteer, I commit to:',
    items: [
      'Be supportive of the overall mission and goals of RfR and Mongol Ecology Center.',
      'Thoroughly review the {rally} Rider Handbook provided by RfR.',
      'Read and sign the RfR {rally} Liability & Policies Form.',
      'Fundraise for, or otherwise contribute, [[a minimum of {minimum_contribution}||the rally minimum,]] which includes the purchase of a new motorcycle, all in-country costs during the rally (except alcohol and gratuities), a premium lay-flat photo book of the rally, and rally administration.',
      'Make my own reservations and cover the cost of my own transportation both to and from [[{start_city}||the rally]].',
      'Understand that travel and lodging conditions in {location} are often challenging and unpredictable, and riders must be flexible and adaptable to changing conditions throughout the rally.',
      'Be physically (and in all other ways) capable and ready to travel in the off-road terrain of {location}.',
      'Offer any expertise that I may have to assist in the success of the Rally.',
      'Work with the rest of the team to communicate our basic goals to our most important audiences.',
      'Respond as quickly as possible when questions or requests are passed on to me by RfR staff.',
    ],
    payment: [
      '[[In order to hold my space on Rally for Rangers {year}, I will contribute a deposit of {deposit} within two weeks of my selection notice – and shall contribute the final installment of {final_installment} by {final_payment_due}.||In order to hold my space on Rally for Rangers {year}, I will contribute the deposit within two weeks of my selection notice.]]',
      'I understand and agree that [[{non_refundable}||part]] of my initial deposit is non-refundable (except for waiting list deposits) due to financial commitments for the procurement of motorcycles and in-country expenses. Additional deposits are 100% refundable if participation is canceled 60 days prior to the rally start date and 50% refundable with cancellations 30 days prior to the rally start date. There are no refunds for cancellations within 30 days of the start date.',
    ],
    agreement:
      'I have read and fully agree to this Letter of Commitment, and look forward to traveling with you and to assisting the RfR and its national park partners.',
  },
  liability: {
    documentUrl: '/documents/rfr-mec-release-of-liability-agreement.pdf',
    agreementBefore: 'By ticking this box I confirm that I have read the',
    linkText: 'RfR liability agreement',
    agreementAfter: ', that I understand it and that I agree to be bound by it.',
  },
  photoBio: {
    intro: 'Your photo and bio are posted on the Rally for Rangers website with your fellow riders.',
    required: false,
  },
  details: {
    shippingAddress: { enabled: true, label: 'Shipping address' },
    tshirtSize: { enabled: true, label: 'T-shirt size', options: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL'] },
    dietaryRestrictions: {
      enabled: true,
      label: 'Allergies or dietary restrictions',
      placeholder: 'e.g. vegetarian, nut allergy, or "None"',
    },
    roomingPreference: {
      enabled: true,
      label: 'Rooming preference',
      options: [
        { value: 'TWIN', label: 'Twin room', description: 'Separate twin beds, with a roommate, included in the rally fee' },
        { value: 'SINGLE', label: 'Single room', description: 'At your own expense' },
      ],
    },
    roommatePreference: { enabled: true, label: 'Preferred roommate' },
    passport: { enabled: true, label: 'Copy of your passport' },
    questions: { enabled: true, label: 'Any questions or concerns?' },
  },
  customQuestions: [],
};

const LIMITS = {
  title: 200,
  paragraph: 3000,
  paragraphs: 20,
  items: 30,
  label: 300,
  helpText: 500,
  option: 120,
  choiceOptions: 20,
  roomingOptions: 10,
  questions: 30,
  url: 500,
} as const;

const QUESTION_ID = /^[a-z0-9-]{1,40}$/;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);
const NESTED_OPTIONAL = /\[\[(?:(?!\]\])[\s\S])*?\[\[/;
const OPTIONAL_PART = /\[\[([\s\S]*?)\]\]/g;
const ROOMING_VALUE = /^[A-Z0-9_]{1,40}$/;

type Errors = string[];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function checkOptionalParts(errors: Errors, value: string, name: string): void {
  if (NESTED_OPTIONAL.test(value)) errors.push(`${name} has [[ ]] inside another [[ ]]; that is not supported.`);
  for (const match of value.matchAll(OPTIONAL_PART)) {
    if (match[1].split('||').length > 2) errors.push(`${name} has more than one || inside [[ ]].`);
  }
}

function checkText(errors: Errors, value: unknown, name: string, max: number, required = true): string {
  const trimmed = text(value);
  if (required && !trimmed) errors.push(`${name} is empty.`);
  if (trimmed.length > max) errors.push(`${name} is longer than ${max} characters.`);
  checkOptionalParts(errors, trimmed, name);
  return trimmed;
}

function checkList(errors: Errors, value: unknown, name: string, max: number, maxEach: number): string[] {
  const list = Array.isArray(value) ? value : [];
  if (list.length > max) errors.push(`${name}: at most ${max} entries.`);
  return list.map((item, index) => checkText(errors, item, `${name} ${index + 1}`, maxEach));
}

const DEFAULT_DETAILS = DEFAULT_ACCEPTANCE_TEMPLATE.details;

/**
 * Problems in a switched-off Details field are not reported (the rider never sees it, and the
 * admin hides its inputs); its blank label or options fall back to the defaults instead.
 */
function errorsFor(errors: Errors, enabled: boolean): Errors {
  return enabled ? errors : [];
}

function checkToggle(errors: Errors, value: unknown, name: string, key: keyof DetailsConfig): ToggleField {
  const field = isRecord(value) ? value : {};
  const enabled = field.enabled !== false;
  const label = checkText(errorsFor(errors, enabled), field.label, `${name} label`, LIMITS.label);
  return { enabled, label: (label || DEFAULT_DETAILS[key].label).slice(0, LIMITS.label) };
}

function checkDocumentUrl(errors: Errors, value: unknown): string {
  const url = text(value);
  const isSitePath = url.startsWith('/') && !url.startsWith('//');
  const isHttps = /^https:\/\/[^/]/i.test(url);
  // Browsers turn "/\\x" and "/<tab>/x" into protocol-relative links, so no backslash or whitespace anywhere.
  if ((!isSitePath && !isHttps) || /[\s\\]/.test(url)) {
    errors.push('The liability document link must start with https:// or /.');
  }
  if (url.length > LIMITS.url) errors.push(`The liability document link is longer than ${LIMITS.url} characters.`);
  return url;
}

function checkRoomingOptions(errors: Errors, value: unknown, enabled: boolean): RoomingOption[] {
  const found = errorsFor(errors, enabled);
  const options = (Array.isArray(value) ? value : []).map((option, index) => {
    const entry = isRecord(option) ? option : {};
    const optionValue = text(entry.value);
    if (!ROOMING_VALUE.test(optionValue)) found.push(`Rooming option ${index + 1} has an invalid value.`);
    return {
      value: optionValue,
      label: checkText(found, entry.label, `Rooming option ${index + 1}`, LIMITS.option),
      description: checkText(found, entry.description, `Rooming option ${index + 1} description`, LIMITS.label, false),
    };
  });
  if (options.length > LIMITS.roomingOptions) found.push(`Rooming preference: at most ${LIMITS.roomingOptions} options.`);
  const seen = new Set<string>();
  for (const option of options) {
    if (seen.has(option.value)) found.push(`Two rooming options share the value "${option.value}".`);
    seen.add(option.value);
  }
  if (enabled) {
    if (options.length === 0) errors.push('Rooming preference needs at least one option.');
    return options;
  }
  const usable = options.filter((option) => ROOMING_VALUE.test(option.value) && option.label);
  return usable.length > 0 ? usable : DEFAULT_DETAILS.roomingPreference.options;
}

function checkDetails(errors: Errors, value: unknown): DetailsConfig {
  const details = isRecord(value) ? value : {};
  const tshirt = isRecord(details.tshirtSize) ? details.tshirtSize : {};
  const dietary = isRecord(details.dietaryRestrictions) ? details.dietaryRestrictions : {};
  const rooming = isRecord(details.roomingPreference) ? details.roomingPreference : {};

  const tshirtField = checkToggle(errors, tshirt, 'T-shirt size', 'tshirtSize');
  const sizes = checkList(errorsFor(errors, tshirtField.enabled), tshirt.options, 'T-shirt size option', LIMITS.choiceOptions, LIMITS.option);
  if (tshirtField.enabled && sizes.length === 0) errors.push('T-shirt size needs at least one option.');
  const usableSizes = sizes.filter(Boolean);

  const roomingField = checkToggle(errors, rooming, 'Rooming preference', 'roomingPreference');
  const dietaryField = checkToggle(errors, dietary, 'Dietary restrictions', 'dietaryRestrictions');

  return {
    shippingAddress: checkToggle(errors, details.shippingAddress, 'Shipping address', 'shippingAddress'),
    tshirtSize: {
      ...tshirtField,
      options: tshirtField.enabled ? sizes : usableSizes.length > 0 ? usableSizes : DEFAULT_DETAILS.tshirtSize.options,
    },
    dietaryRestrictions: {
      ...dietaryField,
      placeholder: checkText(errorsFor(errors, dietaryField.enabled), dietary.placeholder, 'Dietary restrictions placeholder', LIMITS.label, false),
    },
    roomingPreference: { ...roomingField, options: checkRoomingOptions(errors, rooming.options, roomingField.enabled) },
    roommatePreference: checkToggle(errors, details.roommatePreference, 'Preferred roommate', 'roommatePreference'),
    passport: checkToggle(errors, details.passport, 'Passport', 'passport'),
    questions: checkToggle(errors, details.questions, 'Questions', 'questions'),
  };
}

function checkQuestions(errors: Errors, value: unknown): CustomQuestion[] {
  const list = Array.isArray(value) ? value : [];
  if (list.length > LIMITS.questions) errors.push(`At most ${LIMITS.questions} questions.`);
  const ids = new Set<string>();
  return list.map((item, index) => {
    const entry = isRecord(item) ? item : {};
    const label = checkText(errors, entry.label, `Question ${index + 1}`, LIMITS.label);
    const name = label ? `Question "${label}"` : `Question ${index + 1}`;
    const id = text(entry.id);
    if (!QUESTION_ID.test(id) || RESERVED_IDS.has(id)) errors.push(`${name} has an invalid id.`);
    else if (ids.has(id)) errors.push(`Two questions share the id "${id}".`);
    ids.add(id);
    const type = entry.type as QuestionType;
    if (!QUESTION_TYPES.includes(type)) errors.push(`${name} has an unknown type.`);
    const isChoice = type === 'SINGLE_CHOICE' || type === 'MULTI_CHOICE';
    const options = isChoice ? checkList(errors, entry.options, `${name} option`, LIMITS.choiceOptions, LIMITS.option) : [];
    if (isChoice && options.length < 2) errors.push(`${name} needs at least 2 options.`);
    if (new Set(options).size !== options.length) errors.push(`${name} has the same option twice.`);
    const helpText = checkText(errors, entry.helpText, `${name} help text`, LIMITS.helpText, false);
    return { id, label, ...(helpText && { helpText }), type, options, required: entry.required === true };
  });
}

/**
 * Checks a template sent by the admin and returns a trimmed copy. Every problem is reported
 * as a sentence the team can act on; `template` is only set when there are none.
 */
export function validateLetterTemplate(value: unknown): { template?: AcceptanceLetterTemplate; errors: string[] } {
  if (!isRecord(value)) return { errors: ['The acceptance letter is not in the expected format.'] };
  const errors: Errors = [];
  const letter = isRecord(value.letter) ? value.letter : {};
  const commitment = isRecord(value.commitment) ? value.commitment : {};
  const liability = isRecord(value.liability) ? value.liability : {};
  const photoBio = isRecord(value.photoBio) ? value.photoBio : {};

  const paragraphs = checkList(errors, letter.paragraphs, 'Letter paragraph', LIMITS.paragraphs, LIMITS.paragraph);
  if (paragraphs.length === 0) errors.push('The letter needs at least one paragraph.');

  const template: AcceptanceLetterTemplate = {
    version: 1,
    letter: {
      title: checkText(errors, letter.title, 'Letter title', LIMITS.title),
      paragraphs,
      signOff: checkText(errors, letter.signOff, 'Sign-off', LIMITS.label),
    },
    commitment: {
      intro: checkText(errors, commitment.intro, 'Commitment introduction', LIMITS.paragraph),
      items: checkList(errors, commitment.items, 'Commitment item', LIMITS.items, LIMITS.paragraph),
      payment: checkList(errors, commitment.payment, 'Payment paragraph', LIMITS.paragraphs, LIMITS.paragraph),
      agreement: checkText(errors, commitment.agreement, 'Commitment agreement', LIMITS.paragraph),
    },
    liability: {
      documentUrl: checkDocumentUrl(errors, liability.documentUrl),
      agreementBefore: checkText(errors, liability.agreementBefore, 'Liability agreement text', LIMITS.paragraph),
      linkText: checkText(errors, liability.linkText, 'Liability link text', LIMITS.label),
      // Keeps its leading space: it is printed straight after the link (default ", that I understand…").
      agreementAfter: checkText(errors, liability.agreementAfter, 'Liability agreement ending', LIMITS.paragraph, false)
        ? (liability.agreementAfter as string).trimEnd()
        : '',
    },
    photoBio: {
      intro: checkText(errors, photoBio.intro, 'Photo & bio introduction', LIMITS.paragraph, false),
      required: photoBio.required === true,
    },
    details: checkDetails(errors, value.details),
    customQuestions: checkQuestions(errors, value.customQuestions),
  };

  return errors.length > 0 ? { errors: [...new Set(errors)] } : { template, errors: [] };
}

/**
 * A saved template with any section it lacks taken from the defaults, so templates saved before
 * a new section existed keep working.
 */
export function mergeWithDefaults(saved: unknown): AcceptanceLetterTemplate {
  if (!isRecord(saved)) return DEFAULT_ACCEPTANCE_TEMPLATE;
  const section = <K extends keyof AcceptanceLetterTemplate>(key: K): AcceptanceLetterTemplate[K] => {
    const fallback: unknown = DEFAULT_ACCEPTANCE_TEMPLATE[key];
    const value = saved[key];
    return (isRecord(fallback) && isRecord(value) ? { ...fallback, ...value } : fallback) as AcceptanceLetterTemplate[K];
  };
  const details = isRecord(saved.details) ? saved.details : {};
  const mergedDetails = Object.fromEntries(
    Object.entries(DEFAULT_ACCEPTANCE_TEMPLATE.details).map(([key, fallback]) => [
      key,
      isRecord(details[key]) ? { ...fallback, ...(details[key] as object) } : fallback,
    ])
  ) as unknown as DetailsConfig;

  return {
    version: 1,
    letter: section('letter'),
    commitment: section('commitment'),
    liability: section('liability'),
    photoBio: section('photoBio'),
    details: mergedDetails,
    customQuestions: Array.isArray(saved.customQuestions) ? (saved.customQuestions as CustomQuestion[]) : [],
  };
}

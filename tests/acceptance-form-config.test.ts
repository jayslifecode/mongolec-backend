import { validateAcceptanceInput, customAnswersSnapshot, type SubmitAcceptanceInput } from '../src/libs/acceptance/validate';
import { DEFAULT_ACCEPTANCE_TEMPLATE, type AcceptanceLetterTemplate, type CustomQuestion } from '../src/libs/acceptance/letter-template';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10]);

function validInput(overrides: Partial<SubmitAcceptanceInput> = {}): SubmitAcceptanceInput {
  return {
    token: 'tok',
    firstName: 'Jane',
    lastName: 'Doe',
    email: 'jane@example.com',
    agreedToCommitment: true,
    agreedToLiability: true,
    usePastPhotoAndBio: false,
    photo: { fileName: 'me.jpg', mimeType: 'image/jpeg', base64: JPEG.toString('base64') },
    bio: 'I ride.',
    shippingAddress: { street: '1 Main St', city: 'Ulaanbaatar', country: 'Mongolia' },
    tshirtSize: 'M',
    dietaryRestrictions: 'None',
    roomingPreference: 'TWIN',
    ...overrides,
  };
}

const QUESTIONS: CustomQuestion[] = [
  { id: 'jacket', label: 'Jacket size', type: 'SINGLE_CHOICE', options: ['S', 'M', 'L'], required: true },
  { id: 'gear', label: 'Gear you bring', type: 'MULTI_CHOICE', options: ['Helmet', 'Boots'], required: false },
  { id: 'licence', label: 'Do you hold an international licence?', type: 'YES_NO', options: [], required: true },
  { id: 'note', label: 'Anything else?', type: 'LONG_TEXT', options: [], required: false },
];

function letter(change: (template: AcceptanceLetterTemplate) => void = () => {}): AcceptanceLetterTemplate {
  const template: AcceptanceLetterTemplate = JSON.parse(JSON.stringify(DEFAULT_ACCEPTANCE_TEMPLATE));
  change(template);
  return template;
}

describe('acceptance form follows the letter settings', () => {
  it('does not ask for built-in fields the team switched off', () => {
    const template = letter((t) => {
      t.details.shippingAddress.enabled = false;
      t.details.tshirtSize.enabled = false;
      t.details.dietaryRestrictions.enabled = false;
      t.details.roomingPreference.enabled = false;
    });
    const input = validInput({ shippingAddress: null, tshirtSize: null, dietaryRestrictions: null, roomingPreference: null });
    expect(validateAcceptanceInput(input, { hasPastProfile: false, letter: template })).toEqual([]);
  });

  it('still requires enabled built-in fields', () => {
    const input = validInput({ shippingAddress: null, tshirtSize: null, roomingPreference: null });
    expect(validateAcceptanceInput(input, { hasPastProfile: false, letter: letter() })).toEqual([
      'Please enter your street address.',
      'Please enter your city.',
      'Please enter your country.',
      'Please choose your T-shirt size.',
      'Please choose a rooming preference.',
    ]);
  });

  it('only accepts the T-shirt sizes and rooming options the team set', () => {
    const template = letter((t) => {
      t.details.tshirtSize.options = ['Small', 'Large'];
      t.details.roomingPreference.options = [{ value: 'TENT', label: 'Tent', description: '' }];
    });
    expect(validateAcceptanceInput(validInput({ tshirtSize: 'M', roomingPreference: 'TWIN' }), { hasPastProfile: false, letter: template })).toEqual([
      'Please choose your T-shirt size.',
      'Please choose a rooming preference.',
    ]);
    expect(
      validateAcceptanceInput(validInput({ tshirtSize: 'Large', roomingPreference: 'TENT' }), { hasPastProfile: false, letter: template })
    ).toEqual([]);
  });

  it('checks answers to the custom questions', () => {
    const template = letter((t) => {
      t.customQuestions = QUESTIONS;
    });
    const missing = validInput({ customAnswers: { gear: ['Helmet', 'Parachute'], note: 'x'.repeat(5001) } });
    expect(validateAcceptanceInput(missing, { hasPastProfile: false, letter: template })).toEqual([
      'Please answer "Jacket size".',
      'Please choose from the options for "Gear you bring".',
      'Please answer "Do you hold an international licence?".',
      'Your answer to "Anything else?" must be 5000 characters or fewer.',
    ]);
    const answered = validInput({ customAnswers: { jacket: 'M', gear: ['Boots'], licence: false } });
    expect(validateAcceptanceInput(answered, { hasPastProfile: false, letter: template })).toEqual([]);
  });

  it('refuses answers that are not plain values', () => {
    const template = letter((t) => {
      t.customQuestions = QUESTIONS;
    });
    const odd = validInput({ customAnswers: { jacket: { $ne: 1 }, licence: 'yes' } as never });
    expect(validateAcceptanceInput(odd, { hasPastProfile: false, letter: template })).toEqual([
      'Please choose from the options for "Jacket size".',
      'Please answer "Do you hold an international licence?".',
    ]);
    expect(validateAcceptanceInput(validInput({ customAnswers: ['x'] as never }), { hasPastProfile: false, letter: template })).toContain(
      'Please answer "Jacket size".'
    );
  });
});

describe('customAnswersSnapshot', () => {
  it('keeps each question label with a readable answer, in question order, skipping unknown ids', () => {
    expect(
      customAnswersSnapshot(QUESTIONS, { licence: true, jacket: ' M ', gear: ['Helmet', 'Boots'], note: '  ', hacker: 'x' })
    ).toEqual([
      { id: 'jacket', label: 'Jacket size', answer: 'M' },
      { id: 'gear', label: 'Gear you bring', answer: 'Helmet, Boots' },
      { id: 'licence', label: 'Do you hold an international licence?', answer: 'Yes' },
    ]);
  });

  it('is empty without questions or answers', () => {
    expect(customAnswersSnapshot([], { a: 'b' })).toEqual([]);
    expect(customAnswersSnapshot(QUESTIONS, null)).toEqual([]);
  });
});

describe('review follow-ups (2026-12-04)', () => {
  it('an optional question whose id matches an object built-in is not "unanswered"', () => {
    const template = letter((t) => {
      t.customQuestions = [{ id: 'toString', label: 'Q', type: 'SHORT_TEXT', options: [], required: false }];
    });
    expect(validateAcceptanceInput(validInput({ customAnswers: {} }), { hasPastProfile: false, letter: template })).toEqual([]);
    expect(customAnswersSnapshot(template.customQuestions, {})).toEqual([]);
  });

  it('stores each multiple-choice option once', () => {
    expect(customAnswersSnapshot(QUESTIONS, { gear: ['Boots', 'Boots', 'Helmet'] })).toEqual([
      { id: 'gear', label: 'Gear you bring', answer: 'Boots, Helmet' },
    ]);
  });
});

import {
  DEFAULT_ACCEPTANCE_TEMPLATE,
  mergeWithDefaults,
  validateLetterTemplate,
  type AcceptanceLetterTemplate,
} from '../src/libs/acceptance/letter-template';
import { fillPlaceholders, letterValues, renderLetter } from '../src/libs/acceptance/letter-render';

const clone = (): AcceptanceLetterTemplate => JSON.parse(JSON.stringify(DEFAULT_ACCEPTANCE_TEMPLATE));

const MONGOLIA_2027 = {
  title: { en: 'Mongolia 2027' },
  location: { en: 'Mongolia' },
  startDate: new Date('2027-08-16T00:00:00Z'),
  acceptanceTerms: {
    currency: 'USD',
    minimumContribution: 11000,
    deposit: 3000,
    nonRefundable: 1000,
    finalPaymentDue: '2027-06-01',
    startCity: 'Ulaanbaatar',
  },
};

describe('fillPlaceholders', () => {
  const values = { rally: 'Mongolia 2027', deposit: '$3,000', start_city: null };

  it('replaces known placeholders and leaves unknown ones as typed', () => {
    expect(fillPlaceholders('Welcome to {rally}, {nickname}!', values)).toBe('Welcome to Mongolia 2027, {nickname}!');
  });

  it('keeps an optional part when its placeholders have values', () => {
    expect(fillPlaceholders('your deposit[[ of {deposit}]].', values)).toBe('your deposit of $3,000.');
  });

  it('drops an optional part when a placeholder inside has no value', () => {
    expect(fillPlaceholders('to and from [[{start_city}]].', values)).toBe('to and from .');
    expect(fillPlaceholders('fee[[ of {final_installment}]].', values)).toBe('fee.');
  });

  it('picks the fallback of [[A||B]] when A lacks a value', () => {
    expect(fillPlaceholders('from [[{start_city}||the rally]]', values)).toBe('from the rally');
    expect(fillPlaceholders('in [[{rally}||somewhere]]', values)).toBe('in Mongolia 2027');
  });

  it('renders a missing placeholder outside brackets as empty text', () => {
    expect(fillPlaceholders('City: {start_city}.', values)).toBe('City: .');
  });
});

describe('renderLetter with the default template', () => {
  it('fills the rally amounts into the letter and commitment', () => {
    const letter = renderLetter(DEFAULT_ACCEPTANCE_TEMPLATE, letterValues(MONGOLIA_2027, 'Peter'));
    expect(letter.letter.paragraphs[0]).toContain('one of the riders in Rally for Rangers – Mongolia 2027.');
    expect(letter.letter.paragraphs[2]).toContain('your initial deposit of $3,000, your spot');
    expect(letter.commitment.intro).toContain('Rally for Rangers 2027,');
    expect(letter.commitment.items.join(' ')).toContain('a minimum of $11,000 which includes');
    expect(letter.commitment.items.join(' ')).toContain('both to and from Ulaanbaatar.');
    expect(letter.commitment.payment[0]).toBe(
      'In order to hold my space on Rally for Rangers 2027, I will contribute a deposit of $3,000 within two weeks of my selection notice – and shall contribute the final installment of $8,000 by June 1, 2027.'
    );
    expect(letter.commitment.payment[1]).toMatch(/^I understand and agree that \$1,000 of my initial deposit/);
  });

  it('reads naturally when the rally has no amounts', () => {
    const letter = renderLetter(
      DEFAULT_ACCEPTANCE_TEMPLATE,
      letterValues({ ...MONGOLIA_2027, acceptanceTerms: null }, 'Peter')
    );
    expect(letter.letter.paragraphs[2]).toContain('your initial deposit, your spot');
    expect(letter.commitment.items.join(' ')).toContain('contribute, the rally minimum, which includes');
    expect(letter.commitment.items.join(' ')).toContain('both to and from the rally.');
    expect(letter.commitment.payment[0]).toBe(
      'In order to hold my space on Rally for Rangers 2027, I will contribute the deposit within two weeks of my selection notice.'
    );
    expect(letter.commitment.payment[1]).toMatch(/^I understand and agree that part of my initial deposit/);
  });

  it('keeps the form settings and custom questions, with question text filled in', () => {
    const template = clone();
    template.customQuestions = [
      { id: 'jacket', label: 'Jacket size for {rally}', type: 'SINGLE_CHOICE', options: ['S', 'M'], required: true },
    ];
    const letter = renderLetter(template, letterValues(MONGOLIA_2027, 'Peter'));
    expect(letter.details.tshirtSize.options).toEqual(['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL']);
    expect(letter.customQuestions[0].label).toBe('Jacket size for Mongolia 2027');
    expect(letter.customQuestions[0].options).toEqual(['S', 'M']);
  });
});

describe('validateLetterTemplate', () => {
  it('accepts the default template', () => {
    expect(validateLetterTemplate(clone()).errors).toEqual([]);
  });

  it('rejects something that is not a template', () => {
    expect(validateLetterTemplate('hello').errors).toEqual(['The acceptance letter is not in the expected format.']);
  });

  it('names an empty paragraph and an empty commitment item', () => {
    const template = clone();
    template.letter.paragraphs[1] = '  ';
    template.commitment.items[2] = '';
    const { errors } = validateLetterTemplate(template);
    expect(errors).toContain('Letter paragraph 2 is empty.');
    expect(errors).toContain('Commitment item 3 is empty.');
  });

  it('needs at least one letter paragraph', () => {
    const template = clone();
    template.letter.paragraphs = [];
    expect(validateLetterTemplate(template).errors).toContain('The letter needs at least one paragraph.');
  });

  it('checks choice questions, ids and duplicates', () => {
    const template = clone();
    template.customQuestions = [
      { id: 'jacket', label: 'Jacket size', type: 'SINGLE_CHOICE', options: ['S'], required: true },
      { id: 'jacket', label: 'Second', type: 'SHORT_TEXT', options: [], required: false },
      { id: 'Bad Id!', label: 'Third', type: 'YES_NO', options: [], required: false },
      { id: 'kind', label: 'Kind', type: 'DROPDOWN' as never, options: [], required: false },
    ];
    const { errors } = validateLetterTemplate(template);
    expect(errors).toContain('Question "Jacket size" needs at least 2 options.');
    expect(errors).toContain('Two questions share the id "jacket".');
    expect(errors).toContain('Question "Third" has an invalid id.');
    expect(errors).toContain('Question "Kind" has an unknown type.');
  });

  it('only allows https links or site paths for the liability document', () => {
    const template = clone();
    template.liability.documentUrl = 'javascript:alert(1)';
    expect(validateLetterTemplate(template).errors).toContain(
      'The liability document link must start with https:// or /.'
    );
    template.liability.documentUrl = '//evil.example/doc.pdf';
    expect(validateLetterTemplate(template).errors).toContain(
      'The liability document link must start with https:// or /.'
    );
  });

  it('needs options for enabled built-in choices and unique rooming values', () => {
    const template = clone();
    template.details.tshirtSize.options = [];
    template.details.roomingPreference.options = [
      { value: 'TWIN', label: 'Twin', description: '' },
      { value: 'TWIN', label: 'Twin again', description: '' },
    ];
    const { errors } = validateLetterTemplate(template);
    expect(errors).toContain('T-shirt size needs at least one option.');
    expect(errors).toContain('Two rooming options share the value "TWIN".');
  });

  it('rejects text that is too long', () => {
    const template = clone();
    template.letter.paragraphs[0] = 'x'.repeat(3001);
    expect(validateLetterTemplate(template).errors).toContain('Letter paragraph 1 is longer than 3000 characters.');
  });

  it('returns a trimmed copy without changing the input', () => {
    const template = clone();
    template.letter.title = '  Welcome  ';
    const result = validateLetterTemplate(template);
    expect(result.template?.letter.title).toBe('Welcome');
    expect(template.letter.title).toBe('  Welcome  ');
  });
});

describe('mergeWithDefaults', () => {
  it('fills sections a saved template lacks from the defaults', () => {
    const saved = { version: 1, letter: { title: 'Hi', paragraphs: ['One'], signOff: 'Bye' } };
    const merged = mergeWithDefaults(saved);
    expect(merged.letter.paragraphs).toEqual(['One']);
    expect(merged.commitment).toEqual(DEFAULT_ACCEPTANCE_TEMPLATE.commitment);
    expect(merged.details.passport).toEqual(DEFAULT_ACCEPTANCE_TEMPLATE.details.passport);
    expect(merged.customQuestions).toEqual([]);
  });

  it('falls back to the defaults for anything that is not an object', () => {
    expect(mergeWithDefaults(null)).toEqual(DEFAULT_ACCEPTANCE_TEMPLATE);
    expect(mergeWithDefaults('x')).toEqual(DEFAULT_ACCEPTANCE_TEMPLATE);
  });
});

describe('review follow-ups (2026-12-04)', () => {
  it('never reads object built-ins as placeholders', () => {
    expect(fillPlaceholders('a {constructor} b {__proto__}', { rally: 'X' })).toBe('a {constructor} b {__proto__}');
  });

  it('treats a deposit above the minimum as no final installment', () => {
    const values = letterValues({ ...MONGOLIA_2027, acceptanceTerms: { minimumContribution: 1000, deposit: 3000 } }, 'P');
    expect(values.final_installment).toBeNull();
  });

  it('rejects nested optional parts and more than one alternative', () => {
    const template = clone();
    template.letter.paragraphs = ['x [[a {deposit} [[b]] c]] y', 'p [[A||B||C]] q'];
    const { errors } = validateLetterTemplate(template);
    expect(errors).toContain('Letter paragraph 1 has [[ ]] inside another [[ ]]; that is not supported.');
    expect(errors).toContain('Letter paragraph 2 has more than one || inside [[ ]].');
  });

  it('rejects reserved question ids', () => {
    const template = clone();
    template.customQuestions = [{ id: 'constructor', label: 'Constructor', type: 'SHORT_TEXT', options: [], required: false }];
    expect(validateLetterTemplate(template).errors).toContain('Question "Constructor" has an invalid id.');
  });

  it('does not check labels or options of fields that are switched off, using the defaults instead', () => {
    const template = clone();
    template.details.shippingAddress = { enabled: false, label: '' };
    template.details.tshirtSize = { enabled: false, label: '', options: [''] };
    template.details.roomingPreference = { enabled: false, label: '', options: [] };
    const result = validateLetterTemplate(template);
    expect(result.errors).toEqual([]);
    expect(result.template?.details.shippingAddress).toEqual({ enabled: false, label: 'Shipping address' });
    expect(result.template?.details.tshirtSize.options).toEqual(DEFAULT_ACCEPTANCE_TEMPLATE.details.tshirtSize.options);
    expect(result.template?.details.roomingPreference.options).toEqual(DEFAULT_ACCEPTANCE_TEMPLATE.details.roomingPreference.options);
  });

  it('keeps the leading space of the text after the liability link', () => {
    const template = clone();
    template.liability.agreementAfter = ' and that I agree to it. ';
    expect(validateLetterTemplate(template).template?.liability.agreementAfter).toBe(' and that I agree to it.');
  });

  it('refuses site paths with backslashes or whitespace', () => {
    for (const url of ['/\\evil.example', '/\t/evil.example', '/docs/a b.pdf']) {
      const template = clone();
      template.liability.documentUrl = url;
      expect(validateLetterTemplate(template).errors).toContain('The liability document link must start with https:// or /.');
    }
  });
});

describe('photo and bio switch (feedback 2026-12-17)', () => {
  it('leaves the photo and bio optional by default', () => {
    expect(DEFAULT_ACCEPTANCE_TEMPLATE.photoBio.required).toBe(false);
  });

  it('keeps the switch when the team saves the letter, and treats anything but true as off', () => {
    const template = clone();
    template.photoBio = { ...template.photoBio, required: true };
    expect(validateLetterTemplate(template).template?.photoBio.required).toBe(true);
    const notBoolean = { ...clone(), photoBio: { intro: 'Hi', required: 'yes' } };
    expect(validateLetterTemplate(notBoolean).template?.photoBio.required).toBe(false);
  });

  it('reads a letter saved before the switch existed as optional', () => {
    const merged = mergeWithDefaults({
      version: 1,
      photoBio: { intro: 'Your photo goes on the site.' },
    });
    expect(merged.photoBio).toEqual({ intro: 'Your photo goes on the site.', required: false });
  });

  it('sends the switch to the rider with the rendered letter', () => {
    const template = clone();
    template.photoBio = { ...template.photoBio, required: true };
    const letter = renderLetter(template, letterValues(MONGOLIA_2027, 'Peter'));
    expect(letter.photoBio.required).toBe(true);
  });
});

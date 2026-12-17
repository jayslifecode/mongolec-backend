import {
  renderAcceptanceInviteEmail,
  renderApplicationReceivedEmail,
} from '../src/libs/application-emails/email-render';
import { DEFAULT_APPLICATION_EMAIL_SETTINGS } from '../src/libs/application-emails/email-settings';

const LINK_STYLE = 'style="color:#a8441c;"';
const values = { firstName: 'Alex', lastName: 'Rider', rallyTitle: 'Romania 2027' };

function received(paragraphs: string[], signOff = 'The team') {
  return renderApplicationReceivedEmail(
    { ...DEFAULT_APPLICATION_EMAIL_SETTINGS.applicationReceived, paragraphs, signOff },
    values
  ).html;
}

describe('links in the editable application emails', () => {
  it('turns a pasted web address into a link, leaving the full stop after it outside', () => {
    const html = received(['The packing list is at https://rallyforrangers.org/packing.']);
    expect(html).toContain(
      `The packing list is at <a href="https://rallyforrangers.org/packing" ${LINK_STYLE}>https://rallyforrangers.org/packing</a>.`
    );
  });

  it('shows the chosen words for [words](address)', () => {
    const html = received(['Pay on the [Payment page](https://pay.example.com/r?id=1&x=2) by May.']);
    expect(html).toContain(
      `Pay on the <a href="https://pay.example.com/r?id=1&amp;x=2" ${LINK_STYLE}>Payment page</a> by May.`
    );
  });

  it('fills placeholders in the link words', () => {
    const html = received(['See [{rally} details](https://rallyforrangers.org/rallies/romania-2027)']);
    expect(html).toContain(`${LINK_STYLE}>Romania 2027 details</a>`);
  });

  it('never makes a link out of the applicant name', () => {
    const html = renderApplicationReceivedEmail(
      { ...DEFAULT_APPLICATION_EMAIL_SETTINGS.applicationReceived, paragraphs: ['Hi {first_name}'] },
      { ...values, firstName: 'https://evil.example' }
    ).html;
    expect(html).toContain('Hi https://evil.example');
    expect(html).not.toContain('href="https://evil.example"');
  });

  it('only links web addresses and keeps everything else escaped', () => {
    const html = received(['<b>[Click](javascript:alert(1))</b>']);
    expect(html).not.toContain('href="javascript');
    expect(html).toContain('&lt;b&gt;[Click](javascript:alert(1))&lt;/b&gt;');
  });

  it('keeps line breaks around links and links the sign-off too', () => {
    const html = received(['Line one\nhttps://a.example.org'], 'Questions? https://rallyforrangers.org/contact');
    expect(html).toContain(`Line one<br/><a href="https://a.example.org" ${LINK_STYLE}>https://a.example.org</a>`);
    expect(html).toContain(`<a href="https://rallyforrangers.org/contact" ${LINK_STYLE}>`);
  });

  it('shows the link words in the inbox preview line, not the brackets', () => {
    const html = received(['Pay on the [Payment page](https://pay.example.com) by May.']);
    expect(html).toContain('Pay on the Payment page by May.');
    expect(html).not.toContain('[Payment page]');
  });

  it('works in the acceptance letter email as well', () => {
    const html = renderAcceptanceInviteEmail(
      {
        ...DEFAULT_APPLICATION_EMAIL_SETTINGS.acceptanceInvite,
        paragraphs: ['Read the [rider guide](https://rallyforrangers.org/guide) first.'],
      },
      { firstName: 'Alex', rallyTitle: 'Romania 2027', acceptanceUrl: 'https://rallyforrangers.org/acceptance/t' }
    ).html;
    expect(html).toContain(`<a href="https://rallyforrangers.org/guide" ${LINK_STYLE}>rider guide</a>`);
  });
});

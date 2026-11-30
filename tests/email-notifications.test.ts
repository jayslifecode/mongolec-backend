import { renderEmailLayout, readableAnswer, adminUrl } from '../src/libs/email-templates/shared';
import {
  adminMerchOrderEmail,
  adminMerchOrderPaidEmail,
  formatMoney,
  type MerchOrderEmailData,
} from '../src/libs/email-templates/merch-order';
import {
  adminApplicationNotificationEmail,
  type AdminApplicationEmailData,
} from '../src/libs/email-templates/application';

const ORDER: MerchOrderEmailData = {
  id: 'order-1',
  orderNumber: 'MEC-20261130-ABC123',
  customerName: 'Bat <Erdene>',
  phone: '99001122',
  email: 'bat@example.com',
  address: 'UB, Khan-Uul, 15th khoroo',
  deliveryMethod: 'DELIVERY',
  notes: 'Call before delivery',
  status: 'AWAITING_PAYMENT',
  subtotal: 130000,
  discountTotal: 10000,
  total: 130000,
  currency: 'MNT',
  createdAt: new Date('2026-11-30T04:05:00.000Z'),
  items: [
    { name: 'Snow Leopard Tee', variantName: 'L / Black', quantity: 2, unitPrice: 45000 },
    { name: 'Ranger Cap', variantName: null, quantity: 1, unitPrice: 40000 },
  ],
};

describe('shared email helpers', () => {
  it('brands the layout: Rally for Rangers by default, Mongol Ecology Center for merch', () => {
    const rally = renderEmailLayout({ preheading: 'x', bodyHtml: '<p>x</p>' });
    const mec = renderEmailLayout({ preheading: 'x', bodyHtml: '<p>x</p>', brand: 'mec' });
    expect(rally).toContain('rallyforrangers.org');
    expect(mec).toContain('MONGOL');
    expect(mec).toContain('mongolec.org');
    expect(mec).not.toContain('rallyforrangers.org');
  });

  it('shows each brand\'s hosted logo with alt text, and the office in the footer', () => {
    const rally = renderEmailLayout({ preheading: 'x', bodyHtml: '<p>x</p>' });
    const mec = renderEmailLayout({ preheading: 'x', bodyHtml: '<p>x</p>', brand: 'mec' });
    expect(rally).toContain('src="https://rallyforrangers.org/rally-for-rangers-logo-320.png"');
    expect(rally).toContain('alt="Rally for Rangers"');
    expect(mec).toContain('src="https://merch.mongolec.org/brand/mec-logo-en-white.png"');
    expect(mec).toContain('alt="Mongol Ecology Center"');
    expect(rally).toContain('Ulaanbaatar, Mongolia');
    expect(mec).toContain('info@mongolec.org');
  });

  it('turns stored form answers (strings, {description} objects, lists) into readable text', () => {
    expect(readableAnswer('  Loves the steppe ')).toBe('Loves the steppe');
    expect(readableAnswer({ description: 'Ten years off-road' })).toBe('Ten years off-road');
    expect(readableAnswer({ years: 10, terrain: 'gravel' })).toBe('Years: 10 · Terrain: gravel');
    expect(readableAnswer(['Peru', 'Laos'])).toBe('Peru, Laos');
    expect(readableAnswer(null)).toBe('');
  });

  it('builds admin links on admin.mongolec.org unless ADMIN_URL is set', () => {
    const saved = process.env.ADMIN_URL;
    delete process.env.ADMIN_URL;
    expect(adminUrl('/applications/a1')).toBe('https://admin.mongolec.org/applications/a1');
    process.env.ADMIN_URL = 'https://admin.example.org/';
    expect(adminUrl('/merch/orders')).toBe('https://admin.example.org/merch/orders');
    process.env.ADMIN_URL = saved;
  });
});

describe('formatMoney', () => {
  it('shows tugrik with the ₮ sign and thousands separators', () => {
    expect(formatMoney(130000, 'MNT')).toBe('₮130,000');
  });

  it('shows other currencies with their code', () => {
    expect(formatMoney(49.5, 'USD')).toBe('49.50 USD');
  });
});

describe('adminMerchOrderEmail', () => {
  const email = adminMerchOrderEmail(ORDER);

  it('names the order, total and payment state in the subject', () => {
    expect(email.subject).toBe('New merch order MEC-20261130-ABC123 · ₮130,000 · awaiting payment');
  });

  it('lists the customer, delivery and every item with size and quantity', () => {
    for (const text of [
      'MEC-20261130-ABC123',
      '99001122',
      'bat@example.com',
      'UB, Khan-Uul, 15th khoroo',
      'Call before delivery',
      'Snow Leopard Tee',
      'L / Black',
      '₮90,000',
      'Ranger Cap',
      '₮40,000',
      '₮10,000',
    ]) {
      expect(email.html).toContain(text);
    }
  });

  it('escapes customer-entered text', () => {
    expect(email.html).toContain('Bat &lt;Erdene&gt;');
    expect(email.html).not.toContain('Bat <Erdene>');
  });

  it('shows the order time in Ulaanbaatar time and links to the admin orders page', () => {
    expect(email.html).toContain('30 Nov 2026, 12:05');
    expect(email.html).toContain('https://admin.mongolec.org/merch/orders');
  });

  it('says office pickup instead of an address for pickup orders', () => {
    const pickup = adminMerchOrderEmail({ ...ORDER, deliveryMethod: 'PICKUP', address: 'Office pickup' });
    expect(pickup.html).toContain('Office pickup');
  });
});

describe('adminMerchOrderPaidEmail', () => {
  it('says the payment arrived, with the order number and total', () => {
    const email = adminMerchOrderPaidEmail({ ...ORDER, status: 'PAID' });
    expect(email.subject).toBe('Payment received: merch order MEC-20261130-ABC123 · ₮130,000');
    expect(email.html).toContain('Snow Leopard Tee');
  });
});

describe('adminApplicationNotificationEmail', () => {
  const data: AdminApplicationEmailData = {
    id: 'app-1',
    firstName: 'Anna',
    lastName: 'Kim',
    email: 'anna@example.com',
    rallyTitle: 'Mongolia 2027',
    phone: '+1 555 0100',
    country: 'USA',
    city: 'Denver',
    isRider: true,
    hasValidPassport: true,
    hasMotorcycleLicense: true,
    isMedicalProfessional: false,
    ridingExperience: { description: '15 years, mostly dirt' },
    motivation: { description: 'Protect wildlife' },
    howHeard: 'A friend',
    emergencyContactFirstName: 'Sam',
    emergencyContactLastName: 'Kim',
    emergencyContactPhone: '+1 555 0101',
    emergencyContactRelationship: 'Brother',
  };
  const email = adminApplicationNotificationEmail(data);

  it('names the applicant and rally in the subject', () => {
    expect(email.subject).toBe('New rally application: Anna Kim for Mongolia 2027');
  });

  it('includes contact details, rider answers, emergency contact and a link to the application', () => {
    for (const text of [
      'anna@example.com',
      '+1 555 0100',
      'Denver, USA',
      'Rider',
      '15 years, mostly dirt',
      'Protect wildlife',
      'A friend',
      'Sam Kim',
      'Brother',
      'https://admin.mongolec.org/applications/app-1',
    ]) {
      expect(email.html).toContain(text);
    }
  });
});

describe('newsletterWelcomeEmail and brandForTenant', () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { newsletterWelcomeEmail } = require('../src/libs/email-templates/newsletter');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { brandForTenant } = require('../src/libs/email');

  it('welcomes Rally for Rangers subscribers as Rally for Rangers', () => {
    const email = newsletterWelcomeEmail({ firstName: 'Anna' }, 'rally');
    expect(email.subject).toBe('Welcome to Rally for Rangers');
  });

  it('welcomes merch-shop subscribers as the Mongol Ecology Center, never as Rally for Rangers', () => {
    const email = newsletterWelcomeEmail({ firstName: 'Bat' }, 'mec');
    expect(email.subject).toBe('Welcome to the Mongol Ecology Center');
    expect(email.html).not.toContain('Rally for Rangers');
  });

  it('picks the brand from the tenant slug (Rally for Rangers when unknown)', () => {
    expect(brandForTenant({ slug: 'rally-for-rangers' })).toBe('rally');
    expect(brandForTenant({ slug: 'mec' })).toBe('mec');
    expect(brandForTenant(undefined)).toBe('rally');
  });
});

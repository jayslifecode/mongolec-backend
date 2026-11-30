import { escapeHtml, renderEmailLayout, type EmailLayoutBrand } from './shared';
import type { EmailTemplate } from './application';

export interface NewsletterEmailData {
  firstName?: string | null;
}

/** Welcome email in the brand of the site the person subscribed on. */
export function newsletterWelcomeEmail(
  data: NewsletterEmailData,
  brand: EmailLayoutBrand = 'rally'
): EmailTemplate {
  const greetingName = data.firstName ? escapeHtml(data.firstName) : 'there';

  if (brand === 'mec') {
    return {
      subject: 'Welcome to the Mongol Ecology Center',
      html: renderEmailLayout({
        brand: 'mec',
        preheading: "You're subscribed to Mongol Ecology Center updates",
        bodyHtml: `
          <h1 style="font-size:20px;margin:0 0 16px;">Welcome, ${greetingName}!</h1>
          <p>Thanks for subscribing to Mongol Ecology Center updates.</p>
          <p>You'll hear about new merchandise, our conservation work in Mongolia's protected areas, and ways to get involved.</p>
          <p style="margin-top:24px;">With thanks,<br/>The Mongol Ecology Center Team</p>
        `,
      }),
    };
  }

  return {
    subject: 'Welcome to Rally for Rangers',
    html: renderEmailLayout({
      preheading: "You're subscribed to Rally for Rangers updates",
      bodyHtml: `
        <h1 style="font-size:20px;margin:0 0 16px;">Welcome, ${greetingName}!</h1>
        <p>Thanks for subscribing to the Rally for Rangers newsletter.</p>
        <p>You'll be the first to hear about upcoming rallies, ranger stories, and ways to get involved.</p>
        <p style="margin-top:24px;">Ride with purpose,<br/>The Rally for Rangers Team</p>
      `,
    }),
  };
}

# Email campaigns & contact replies — spec (2026-11-30)

Owner-approved plan. Two codebases build against this contract in parallel:
**mongolec-backend** (Apollo + Prisma 5, jest) and **mongolec-admin** (Next.js 16, Apollo v4, shadcn, zod 4, vitest).

## Goal
Organisation admins send designed emails (made in **Resend's template editor**, no in-house editor) to their own people:
newsletter subscribers, rally applicants, merch customers, contact-form senders, or everyone. A super admin can target
any organisation or all of them. Admins can reply to contact-form messages from the admin. Every bulk email carries a
working unsubscribe link.

## Facts this relies on
- Resend account "mongolec", sending domain **mongolec.org** (verified). Senders already exist in `src/libs/email.ts`:
  `senderFor(brand)` → "Rally for Rangers <info@mongolec.org>" / "Mongol Ecology Center <info@mongolec.org>",
  `brandForTenant({slug})`. Free plan: **100 emails/day, 3,000/month**, API rate limit **10 req/s**, batch **≤100 emails/call**.
- Resend API (verify against https://resend.com/docs before coding; note anything that differs):
  `GET /templates` (list: id, name, alias, status draft|published), `GET /templates/{id}` (html, subject, variables),
  `POST /emails/batch` — each item may carry `template: { id, variables }` plus `from`, `to`, `subject` (overrides template),
  `headers`. Variables use triple braces `{{{NAME}}}`; FIRST_NAME, LAST_NAME, EMAIL, RESEND_UNSUBSCRIBE_URL are reserved.
- Listing/reading templates needs a **Full access** API key; the production key `RESEND_API_KEY` is sending-only.
  Use a second env var **`RESEND_TEMPLATES_API_KEY`** (full access) only for the two template reads; fall back to
  `RESEND_API_KEY`. Pass it through deploy.yml + the generated `docker-compose.email.yml` like the other email vars.
- Our template variables (documented for template designers in the admin UI):
  `{{{RECIPIENT_NAME}}}` (first name, or "there") and `{{{UNSUBSCRIBE_LINK}}}` (required).

## Data model (backend) — additive SQL in `migrations/add-email-campaigns.sql` + Prisma models
| Table | Columns |
|---|---|
| `email_campaigns` | id (cuid), tenantId (nullable = all organisations), templateId, templateName, subject, audience (enum), status (enum), recipientCount, sentCount, failedCount, skippedCount, sentById → users, createdAt, completedAt, errorMessage |
| `email_campaign_recipients` | id, campaignId → email_campaigns ON DELETE CASCADE, email, firstName, tenantId, status (PENDING/SENT/FAILED/SKIPPED), resendId, error, sentAt; index (campaignId, status) |
| `email_opt_outs` | id, tenantId, email (lower-case), source, createdAt; UNIQUE (tenantId, email) |
| `contact_message_replies` | id, messageId → contact_messages ON DELETE CASCADE, tenantId, subject, body (text), sentById → users, resendId, createdAt |

Enums: `EmailAudience { NEWSLETTER APPLICANTS CUSTOMERS CONTACTS EVERYONE }`,
`EmailCampaignStatus { SENDING SENT PARTIAL FAILED }`, `EmailRecipientStatus { PENDING SENT FAILED SKIPPED }`.
The migration must be idempotent (`IF NOT EXISTS`, `DO $$ … duplicate_object` for enums) and touch no existing table except
adding FKs to them.

## Audiences (per organisation; dedupe by lower-cased email within an organisation)
- NEWSLETTER: `newsletter_subscriptions` status ACTIVE, not deleted.
- APPLICANTS: `rally_applications` not deleted; optional `rallyId`, `applicationStatus` filters.
- CUSTOMERS: distinct non-null `merch_orders.email`.
- CONTACTS: `contact_messages` senders.
- EVERYONE: union of the four; `sources` lists where each person came from.
- People in `email_opt_outs` for that organisation are returned with `optedOut: true` and are never sent to.
- First name: newsletter firstName / application firstName / first word of order customerName / contact name.

## Permissions & tenancy
- Templates, recipients, campaigns: `newsletter:manage` (admin, super_admin, rally_manager have it).
  Contact replies: `content:update` (same as `changeContactMessageStatus`).
- Non-super-admins always work in **their own** tenant (`context.user.tenantId`); `tenantId` / `allTenants` from them
  are rejected with a clear error. Super admin: `tenantId` picks one organisation, `allTenants: true` means all,
  neither means their request tenant.
- `sendEmailCampaign` re-resolves the audience server-side and sends only to `emails` that are in it and not opted out
  (others become SKIPPED) — the client list is a selection, never trusted.

## GraphQL contract (exact)
```graphql
enum EmailAudience { NEWSLETTER APPLICANTS CUSTOMERS CONTACTS EVERYONE }
enum EmailCampaignStatus { SENDING SENT PARTIAL FAILED }
enum EmailRecipientStatus { PENDING SENT FAILED SKIPPED }

type EmailTemplateSummary { id: ID! name: String! alias: String status: String! updatedAt: DateTime }
type EmailTemplateDetail {
  id: ID! name: String! subject: String html: String!
  variables: [String!]!
  hasUnsubscribeLink: Boolean!   # html contains UNSUBSCRIBE_LINK
}

input EmailAudienceFilter {
  audience: EmailAudience!
  tenantId: ID            # super admin only
  allTenants: Boolean     # super admin only
  rallyId: ID             # APPLICANTS only
  applicationStatus: ApplicationStatus  # APPLICANTS only
  search: String          # email or name, case-insensitive
}
type EmailRecipient {
  email: String! firstName: String lastName: String
  tenantId: ID! tenantName: String
  sources: [EmailAudience!]!
  optedOut: Boolean!
}
type EmailRecipientList { recipients: [EmailRecipient!]! total: Int! optedOutCount: Int! }

input SendEmailCampaignInput {
  templateId: ID!
  subject: String        # overrides the template subject; required when the template has none
  filter: EmailAudienceFilter!
  emails: [String!]!     # the admin's selection (1..2000)
}

type EmailCampaignRecipientRow { email: String! firstName: String status: EmailRecipientStatus! error: String sentAt: DateTime }
type EmailCampaign {
  id: ID! templateId: ID! templateName: String! subject: String!
  audience: EmailAudience! tenantId: ID tenantName: String
  status: EmailCampaignStatus!
  recipientCount: Int! sentCount: Int! failedCount: Int! skippedCount: Int!
  sentBy: User createdAt: DateTime! completedAt: DateTime errorMessage: String
  recipients(status: EmailRecipientStatus): [EmailCampaignRecipientRow!]!
}
type PaginatedEmailCampaigns { campaigns: [EmailCampaign!]! pagination: PaginationInfo! }

type ContactMessageReply { id: ID! subject: String! body: String! sentBy: User createdAt: DateTime! }
extend type ContactMessage { replies: [ContactMessageReply!]! }

extend type Query {
  emailTemplates: [EmailTemplateSummary!]!        # published templates only
  emailTemplate(id: ID!): EmailTemplateDetail
  emailRecipients(filter: EmailAudienceFilter!): EmailRecipientList!
  emailCampaigns(page: Int, limit: Int): PaginatedEmailCampaigns!   # own tenant (super admin: all)
  emailCampaign(id: ID!): EmailCampaign
}
extend type Mutation {
  sendEmailCampaign(input: SendEmailCampaignInput!): EmailCampaign!   # returns at once with status SENDING
  retryEmailCampaign(id: ID!): EmailCampaign!                         # re-sends PENDING + FAILED rows
  replyToContactMessage(id: ID!, subject: String!, body: String!): ContactMessage!
}
```

## Sending (backend)
- `sendEmailCampaign` validates (template published and `hasUnsubscribeLink`, subject present, ≥1 eligible recipient),
  writes the campaign + recipient rows, returns `SENDING`, then sends in the background (`setImmediate`), in batches of
  ≤100 via `POST /emails/batch`, ≤5 calls/second. Per email: `from` = `senderFor(brandForTenant(recipient tenant))`,
  `reply_to` = ADMIN_NOTIFY_EMAIL, `subject`, `template: { id, variables: { RECIPIENT_NAME, UNSUBSCRIBE_LINK } }`
  (only variables the template declares), headers `List-Unsubscribe: <url>` and
  `List-Unsubscribe-Post: List-Unsubscribe=One-Click`.
- Results update each row (SENT + resendId / FAILED + error). A daily-quota or rate-limit error stops the run and leaves
  the rest PENDING. Final status: SENT (all sent), PARTIAL (some sent, rest pending/failed), FAILED (none sent).
  `retryEmailCampaign` resumes. Nothing about sending can throw into the GraphQL response after it returned.
- Unsubscribe: token = base64url(`tenantId:email`) + "." + HMAC-SHA256 (secret: `JWT_SECRET`), URL
  `${PUBLIC_API_URL || 'https://api.mongolec.org'}/email/unsubscribe?t=<token>`.
  Express routes: `GET` shows a small branded page with an "Unsubscribe" button (GET never changes anything — link
  scanners); `POST` (form or RFC 8058 one-click) upserts `email_opt_outs` and sets that tenant's newsletter subscription
  to UNSUBSCRIBED (+ unsubscribedAt), then shows "You're unsubscribed". Invalid/forged tokens → 400 page.
- `replyToContactMessage`: tenant-checked like `changeContactMessageStatus`; sends one email (brand of the message's
  tenant, `to` = sender, `reply_to` = ADMIN_NOTIFY_EMAIL, body rendered in the existing branded layout with the
  original message quoted, newlines preserved, all user text escaped), stores the reply, sets status REPLIED. If the
  send fails, nothing is stored and the mutation errors with a readable message.

## Admin UI (mongolec-admin)
- Sidebar: an **Email** item (icon Mail) in the shared section every admin sees; pages enforce nothing themselves —
  the API scopes data. Page titles/labels in plain English; light + dark mode; keyboard accessible; phone width works.
- `/email` — history: date, template, subject, audience, organisation, sent / failed / skipped, status badge, sent by;
  "New email" button; a note: "Free plan: up to 100 emails a day. Unsent emails can be retried the next day."
- `/email/new` — one page, three steps:
  1. **Template**: cards of published templates; selecting shows a sandboxed preview (`<iframe srcdoc sandbox>`),
     the subject (editable), and an error if the template lacks `{{{UNSUBSCRIBE_LINK}}}` with a short "how to add it"
     note listing `{{{RECIPIENT_NAME}}}` and `{{{UNSUBSCRIBE_LINK}}}`. Link to resend.com/templates to design new ones.
  2. **Audience**: segmented choice of the five audiences; Applicants shows rally + status filters; super admin gets an
     organisation select incl. "All organisations". Recipients table with checkboxes (everyone eligible ticked by
     default), search, select all/none, count; opted-out people shown greyed with "Unsubscribed", not selectable.
  3. **Review & send**: summary (template, subject, audience, organisation, N recipients); warning when N > 100
     (free daily limit); confirm dialog; on success go to `/email/[id]`.
- `/email/[id]` — campaign detail: counts, status, per-recipient table with status filter, "Retry unsent" when there
  are PENDING/FAILED rows; poll every 3 s while SENDING.
- Contact messages page: on a message, a **Reply** panel (subject prefilled `Re: <subject>`, body textarea, Send), the
  list of earlier replies, status becomes Replied.

## Testing
- Backend (jest, TDD): audience resolution per audience incl. dedupe/opt-outs/tenant isolation (a rally_manager cannot
  read MEC people; super admin `allTenants`); permission checks; server re-validation of `emails`; batch splitting,
  quota stop → PARTIAL, retry; unsubscribe token sign/verify + forged token; GET does not unsubscribe, POST does;
  contact reply escaping + status; template list filtering to published. Full suite green, `tsc` clean.
- Admin (vitest + Playwright with mocked GraphQL): step flow, default selection, opted-out disabled, >100 warning,
  missing-unsubscribe error, retry button, reply panel. `tsc` clean, `next build` OK.

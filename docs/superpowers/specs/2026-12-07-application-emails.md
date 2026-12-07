# Application emails: team alert recipients, send to team, editable wording (2026-12-07)

Manager feedback: "How do I email a received application to a team member? Can every new application
come to us by email like before?" Owner decisions: the manager sets the alert addresses in the admin
(start: unchanged, info@mongolec.org); several addresses everywhere; make the wording of the automatic
applicant emails editable in the admin.

## Today
- Every new application already emails its full details to `getAdminNotifyEmail()` (env
  `ADMIN_NOTIFY_EMAIL`, unset on prod → info@mongolec.org). Same for "acceptance letter received".
- Applicant "we received your application" and the acceptance-link email are fixed HTML in
  `src/libs/email-templates/{application,acceptance}.ts`.

## Setting (per tenant, `settings` key `rfr.application-emails`; no row = defaults)
```ts
interface EditableEmail { subject: string; heading: string; paragraphs: string[]; signOff: string }
interface ApplicationEmailSettings {
  version: 1
  alertRecipients: string[]           // [] = fall back to getAdminNotifyEmail()
  applicationReceived: EditableEmail  // to the applicant on submit
  acceptanceInvite: EditableEmail & { buttonLabel: string } // to an approved rider (link button)
}
```
- Defaults reproduce today's wording (rally name no longer bold: text is plain).
- Placeholders: applicationReceived `{first_name} {last_name} {rally}`; acceptanceInvite `{first_name} {rally}`.
  Unknown `{name}` is an error naming the allowed ones. Text is plain (escaped); line breaks kept.
- Limits: subject/heading 1–200 chars, no line breaks in subject; 1–10 paragraphs of 1–2000 chars;
  sign-off ≤ 300; button 1–60; alert recipients ≤ 10 valid addresses, lower-cased, de-duplicated.
- Team alerts (new application, acceptance letter received) go to `alertRecipients` or the fallback.

## GraphQL (admin; `assertCanManageApplications`, request tenant)
```graphql
enum ApplicationEmailKind { APPLICATION_RECEIVED ACCEPTANCE_INVITE }
type ApplicationEmailSettingsResult { settings: JSON! defaults: JSON! isDefault: Boolean! updatedAt: DateTime fallbackRecipient: String! }
type EmailPreview { subject: String! html: String! }
type SendApplicationResult { sentTo: [String!]! }
getApplicationEmailSettings: ApplicationEmailSettingsResult!
previewApplicationEmail(kind: ApplicationEmailKind!, settings: JSON): EmailPreview!   # sample rider "Alex Rider", "Mongolia 2027"
updateApplicationEmailSettings(settings: JSON!): ApplicationEmailSettingsResult!
resetApplicationEmailSettings: ApplicationEmailSettingsResult!
sendApplicationToTeam(applicationId: ID!, to: [String!]!, note: String): SendApplicationResult!
```
- `sendApplicationToTeam`: 1–10 valid addresses, note ≤ 2000; tenant-scoped application; email = the full
  application (same table as the team alert, plus birthdate, address, dietary, social, video, emergency
  email) with "Sent by <admin name>" and the note; reply-to = the admin's email. Fails loudly if not sent.

## Safeguards (review follow-ups)
- The automatic new-application alert carries every answer (birthdate, address, video, dietary, social,
  future rallies, emergency email), like the old Jotform emails the manager asked for ("like before").
- A team alert refused for the saved addresses (one typo makes Resend refuse the email) is re-sent to
  `getAdminNotifyEmail()`; failures are logged as errors.
- Addresses need a letters-only TLD of 2+ characters; lists longer than 100 are refused unread.
- Subjects and preview lines are one line (applicant names may contain line breaks).
- Saved settings are validated again before sending; invalid ones fall back to the defaults.
- `sendApplicationToTeam`: 30 sends per admin per hour; recipients are logged.
- Changing (or resetting) the alert addresses emails the previous recipients where alerts go now.

## Admin
- New page **Application emails** (RFR section, next to Acceptance letter): alert recipients list,
  the two editable emails with a rendered preview (sandboxed iframe), Save / Restore defaults.
- Application detail: **Send to team** button → dialog (addresses, note) → toast with who got it.

## Not in scope
Merch, contact, nomination alerts keep `getAdminNotifyEmail()`. No new tables or migrations.

# Editable acceptance letter, rally rider list, team photo upload (2026-12-04)

Client feedback (Rally for Rangers), 2026-12-04:

1. The acceptance letter changes once or twice a year, so the team must be able to edit **everything**:
   wording, amounts and the form questions.
2. Team member create/edit in admin only has a photo URL box; it needs an upload.
3. The acceptance email link 404s: `RFR_SITE_URL` is unset on the server, so links point at
   `https://rally-for-rangers-website.vercel.app` (now DEPLOYMENT_NOT_FOUND). Default becomes
   `https://rallyforrangers.org`, and approved riders who got a dead link need a "Resend acceptance email".
4. Admin: add riders who already have a profile straight onto a rally (returning riders do not fill in the
   form), and remove them.
5. Website rally page, "Why this rally matters": long text makes the photo look small. Make the layout
   adapt to text length.
6. Mongolia 2027's edited description never shows: the website prints `impactOverview || description`
   and Mongolia 2027 has an impact overview. The section must show the description first.
7. Data: 8 new Mongolia 2027 applicants from the client's CSV become APPROVED applications (acceptance
   links ready, NO emails), and 6 returning riders are added to Mongolia 2027's rider list.

Backend ships first (it is additive); admin and website consume the contract below.

---

## Contract A: acceptance letter template

Stored per tenant in the existing `settings` table, key `rfr.acceptance-letter`, value = the template JSON.
When no row exists the built-in default applies (the current website wording, moved to the backend).

### Placeholders

Any template string may contain these. Unknown `{names}` are left as typed.

| Placeholder | Value |
| --- | --- |
| `{first_name}` | the rider's first name (empty in admin preview → "Alex") |
| `{rally}` | rally title, e.g. "Mongolia 2027" |
| `{year}` | rally start year, e.g. "2027" |
| `{location}` | rally location, e.g. "Mongolia" |
| `{start_city}` | `acceptanceTerms.startCity` |
| `{minimum_contribution}` | money, e.g. "$11,000" |
| `{deposit}` | money |
| `{final_installment}` | minimum − deposit, money |
| `{non_refundable}` | money |
| `{final_payment_due}` | long date, e.g. "June 1, 2027" |

**Optional parts:** text inside `[[ ... ]]` is removed when any placeholder inside it has no value for the
rally; otherwise the brackets are dropped and the text kept. Example: `your initial deposit[[ of {deposit}]].`
Alternatives: `[[A||B]]` renders A when all of A's placeholders have values, else B (B may be empty).

### Template shape (`AcceptanceLetterTemplate`, JSON)

```ts
type QuestionType = 'SHORT_TEXT' | 'LONG_TEXT' | 'SINGLE_CHOICE' | 'MULTI_CHOICE' | 'YES_NO'

interface CustomQuestion {
  id: string            // stable, [a-z0-9-]{1,40}; admin generates it, never changes it after save
  label: string         // ≤ 300 chars
  helpText?: string     // ≤ 500
  type: QuestionType
  options: string[]     // SINGLE_CHOICE / MULTI_CHOICE only: 2–20 options, each ≤ 120; [] otherwise
  required: boolean
}

interface AcceptanceLetterTemplate {
  version: 1
  letter: {
    title: string          // step 1 heading, default "Acceptance Letter"
    paragraphs: string[]   // 1–20, each ≤ 3000
    signOff: string        // default "Sincerely,\nThe Rally for Rangers Team" (\n = line break)
  }
  commitment: {
    intro: string          // paragraph before the list
    items: string[]        // 0–30 bullet points
    payment: string[]      // paragraphs after the list (deposit schedule, refund policy)
    agreement: string      // the "I agree to this Letter of Commitment" checkbox text
  }
  liability: {
    documentUrl: string    // https URL or site path starting with "/", default "/documents/rfr-mec-release-of-liability-agreement.pdf"
    agreementBefore: string // "By ticking this box I confirm that I have read the"
    linkText: string       // "RfR liability agreement"
    agreementAfter: string // ", that I understand it and that I agree to be bound by it."
  }
  photoBio: {
    intro: string          // paragraph at the top of step 3
  }
  details: {
    shippingAddress:     { enabled: boolean; label: string }
    tshirtSize:          { enabled: boolean; label: string; options: string[] }       // 1–20 options
    dietaryRestrictions: { enabled: boolean; label: string; placeholder: string }
    roomingPreference:   { enabled: boolean; label: string; options: { value: string; label: string; description: string }[] } // 1–10
    roommatePreference:  { enabled: boolean; label: string }
    passport:            { enabled: boolean; label: string }
    questions:           { enabled: boolean; label: string }
  }
  customQuestions: CustomQuestion[]   // 0–30, shown on the Details step after the built-in fields
}
```

Every string is plain text (no HTML). `\n` inside a paragraph is a line break. Built-in fields that are
enabled are required, except `roommatePreference`, `passport` and `questions`, which are always optional.
Rooming option `value`s are what gets stored (existing data uses `TWIN` / `SINGLE`); admin generates a
value from the label for new options (upper-case, non-alphanumerics → `_`) and never edits an existing one.

### Rendered letter (`RenderedAcceptanceLetter`, JSON)

The same shape with every string already filled in for one rally and rider (placeholders replaced,
`[[ ]]` resolved). Website and admin preview render this; neither substitutes placeholders itself.

### GraphQL

```graphql
type AcceptanceLetterTemplateResult {
  template: JSON!        # the saved template, or the default when none is saved
  defaults: JSON!        # the built-in default template (for "Restore defaults")
  isDefault: Boolean!
  updatedAt: DateTime    # null when isDefault
}

extend type AcceptanceInvite {
  letter: JSON!          # RenderedAcceptanceLetter for this rider and rally
}

extend type RallyAcceptance {
  customAnswers: JSON    # [{ id, label, answer }] snapshot at submit time; answer is display text
}

# SubmitAcceptanceInput changes (backward compatible):
#   shippingAddress: AcceptanceAddressInput     (was non-null; null/omitted when the field is disabled)
#   tshirtSize: String  dietaryRestrictions: String  roomingPreference: String   (were String!)
#   customAnswers: JSON   # { [questionId]: string | string[] | boolean }

extend type Query {
  getAcceptanceLetterTemplate: AcceptanceLetterTemplateResult!            # application managers
  previewAcceptanceLetter(rallyId: ID!, template: JSON): JSON!            # rendered; template = unsaved draft, else saved
}

extend type Mutation {
  updateAcceptanceLetterTemplate(template: JSON!): AcceptanceLetterTemplateResult!   # validates; errors are user-facing
  resetAcceptanceLetterTemplate: AcceptanceLetterTemplateResult!                    # deletes the saved row
  resendAcceptanceInvite(applicationId: ID!): Boolean!                              # APPROVED only; emails the link again
}
```

Validation errors come back as GraphQL errors whose message is user-facing, e.g.
`Commitment item 3 is empty.` or `Question "Jacket size" needs at least 2 options.`

Columns stored when a field is disabled: `shippingAddress` `{}`, `tshirtSize` `""`, `dietaryRestrictions`
`""`, `roomingPreference` `""`. New nullable column `rally_acceptances.customAnswers JSONB`
(migration `migrations/add-acceptance-custom-answers.sql`).

---

## Contract B: rally rider list

```graphql
extend type Mutation {
  # Links riders who already have a profile to the rally (year = rally start year, role default "Rider").
  # Already-linked riders are skipped. Requires rally:update (or super_admin). Returns the rally.
  addRidersToRally(rallyId: ID!, participantIds: [ID!]!, role: String): Rally!
  removeRiderFromRally(rallyId: ID!, participantId: ID!): Rally!
}
```

`Rally.participants: [RallyParticipantLink!]!` (`{ participant { id firstName lastName slug photo rallyCount }, year, role }`)
already exists. Also fixed: editing a rider's rallies (`updateParticipant.rallyIds`) used to delete and
recreate every link, wiping each link's `role` and `year`; now only added/removed links change.

---

## Admin (mongolec-admin)

- **Team member form:** photo upload (`SingleImageUpload`, as on the rider form) plus "Or paste an image link".
- **Rally detail page:** "Riders" section listing `rally.participants` (photo, name, role, rally count),
  "Add riders" dialog (search existing riders by name, multi-select, skips riders already on the rally,
  link to create a new rider), and a remove button with confirmation.
- **Acceptance letter page** (RFR section of the sidebar, visible to application managers): edit every
  field of the template, placeholder legend, `[[ ]]` help, list editors (add / remove / move up / down) for
  paragraphs, items and questions, built-in field toggles and options, custom question builder, "Preview"
  with a rally picker (calls `previewAcceptanceLetter` with the draft), Save, Restore defaults.
- **Application detail:** "Resend acceptance email" button for APPROVED applications whose letter is not
  in yet; acceptance panel shows `customAnswers`.

## Website (rally-for-rangers-website)

- `/acceptance/[token]` renders `invite.letter` (letter, commitment, liability, photo/bio intro, details
  fields per `details.*.enabled`, custom questions) and submits `customAnswers`.
- Rally page "Why this rally matters" shows `description` (falls back to `impactOverview`), with a layout
  that adapts to long text (photo stays beside the text while reading).

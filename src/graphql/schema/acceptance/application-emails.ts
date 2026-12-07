import gql from 'graphql-tag';

/**
 * Application emails (2026-12-07): who gets the team alerts, the wording of the two automatic
 * applicant emails, and emailing one application to colleagues. Admin only (application access).
 */
export const applicationEmailsSchema = gql`
  enum ApplicationEmailKind {
    APPLICATION_RECEIVED
    ACCEPTANCE_INVITE
  }

  type ApplicationEmailSettingsResult {
    # { version, alertRecipients, applicationReceived, acceptanceInvite }
    settings: JSON!
    defaults: JSON!
    isDefault: Boolean!
    updatedAt: DateTime
    # Where team alerts go while alertRecipients is empty
    fallbackRecipient: String!
  }

  type EmailPreview {
    subject: String!
    html: String!
  }

  type SendApplicationResult {
    sentTo: [String!]!
  }

  extend type Query {
    getApplicationEmailSettings: ApplicationEmailSettingsResult!
    previewApplicationEmail(kind: ApplicationEmailKind!, settings: JSON): EmailPreview!
  }

  extend type Mutation {
    updateApplicationEmailSettings(settings: JSON!): ApplicationEmailSettingsResult!
    resetApplicationEmailSettings: ApplicationEmailSettingsResult!
    sendApplicationToTeam(applicationId: ID!, to: [String!]!, note: String): SendApplicationResult!
  }
`;

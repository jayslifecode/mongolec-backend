import { gql } from 'graphql-tag';

export const emailSchema = gql`
  enum EmailAudience {
    NEWSLETTER
    APPLICANTS
    CUSTOMERS
    CONTACTS
    EVERYONE
  }
  enum EmailCampaignStatus {
    SENDING
    SENT
    PARTIAL
    FAILED
  }
  enum EmailRecipientStatus {
    PENDING
    SENT
    FAILED
    SKIPPED
  }

  type EmailTemplateSummary {
    id: ID!
    name: String!
    alias: String
    status: String!
    updatedAt: DateTime
  }
  type EmailTemplateDetail {
    id: ID!
    name: String!
    subject: String
    html: String!
    variables: [String!]!
    hasUnsubscribeLink: Boolean!
  }

  input EmailAudienceFilter {
    audience: EmailAudience!
    tenantId: ID
    allTenants: Boolean
    rallyId: ID
    applicationStatus: ApplicationStatus
    search: String
  }
  type EmailRecipient {
    email: String!
    firstName: String
    lastName: String
    tenantId: ID!
    tenantName: String
    sources: [EmailAudience!]!
    optedOut: Boolean!
  }
  type EmailRecipientList {
    recipients: [EmailRecipient!]!
    total: Int!
    optedOutCount: Int!
  }

  input SendEmailCampaignInput {
    templateId: ID!
    subject: String
    filter: EmailAudienceFilter!
    emails: [String!]!
  }

  type EmailCampaignRecipientRow {
    email: String!
    firstName: String
    status: EmailRecipientStatus!
    error: String
    sentAt: DateTime
  }
  type EmailCampaign {
    id: ID!
    templateId: ID!
    templateName: String!
    subject: String!
    audience: EmailAudience!
    tenantId: ID
    tenantName: String
    status: EmailCampaignStatus!
    recipientCount: Int!
    sentCount: Int!
    failedCount: Int!
    skippedCount: Int!
    sentBy: User
    createdAt: DateTime!
    completedAt: DateTime
    errorMessage: String
    recipients(status: EmailRecipientStatus): [EmailCampaignRecipientRow!]!
  }
  type PaginatedEmailCampaigns {
    campaigns: [EmailCampaign!]!
    pagination: PaginationInfo!
  }

  type ContactMessageReply {
    id: ID!
    subject: String!
    body: String!
    sentBy: User
    createdAt: DateTime!
  }
  extend type ContactMessage {
    replies: [ContactMessageReply!]!
  }

  extend type Query {
    emailTemplates: [EmailTemplateSummary!]!
    emailTemplate(id: ID!): EmailTemplateDetail
    emailRecipients(filter: EmailAudienceFilter!): EmailRecipientList!
    emailCampaigns(page: Int, limit: Int): PaginatedEmailCampaigns!
    emailCampaign(id: ID!): EmailCampaign
  }
  extend type Mutation {
    sendEmailCampaign(input: SendEmailCampaignInput!): EmailCampaign!
    retryEmailCampaign(id: ID!): EmailCampaign!
    replyToContactMessage(id: ID!, subject: String!, body: String!): ContactMessage!
  }
`;

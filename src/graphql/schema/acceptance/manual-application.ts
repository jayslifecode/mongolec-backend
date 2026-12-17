import gql from 'graphql-tag';

/**
 * Applications added by hand (2026-12-17): former riders who join without filling in the form.
 * Admin only (application access). `approve` approves at once and emails the acceptance letter link.
 */
export const manualApplicationSchema = gql`
  input ManualApplicationInput {
    rallyId: ID!
    firstName: String!
    lastName: String!
    email: String!
    phone: String
    country: String
    approve: Boolean!
  }

  type ManualApplicationResult {
    application: RallyApplication!
    # False when not approved, or when the acceptance email could not be sent
    acceptanceEmailSent: Boolean!
  }

  extend type Mutation {
    addApplicationManually(data: ManualApplicationInput!): ManualApplicationResult!
  }
`;

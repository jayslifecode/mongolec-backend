import { gql } from 'graphql-tag';

export const participantSchema = gql`
  enum RiderTier {
    RIDER
    RETURNING
    VETERAN
    LEGEND
  }

  type ParticipantRallyLink {
    rally: Rally!
    year: Int
    role: String
  }

  type RallyParticipantLink {
    participant: Participant!
    year: Int
    role: String
  }

  type Participant {
    id: ID!
    firstName: String!
    lastName: String!
    slug: String!
    honoraryTitle: String
    photo: String
    country: String!
    bio: String
    isActive: Boolean!
    displayOrder: Int!
    rallyYears: [Int!]!
    rallyCount: Int!
    tier: RiderTier!
    rallies: [ParticipantRallyLink!]!
    createdAt: DateTime!
    updatedAt: DateTime!
  }

  extend type Rally {
    participants: [RallyParticipantLink!]!
    participantCount: Int!
  }

  type PaginatedParticipants {
    participants: [Participant!]!
    pagination: PaginationInfo!
  }

  extend type Query {
    getParticipants(
      search: String
      tier: RiderTier
      limit: Int
      page: Int
      isActive: Boolean
    ): PaginatedParticipants!
    getParticipant(slug: String, id: ID): Participant
  }

  extend type Mutation {
    createParticipant(input: CreateParticipantInput!): Participant!
    updateParticipant(id: ID!, input: UpdateParticipantInput!): Participant!
    deleteParticipant(id: ID!): Boolean!
    # A rally's rider list: add riders who already have a profile (year = rally start year,
    # role defaults to "Rider"; riders already on the rally are skipped) or remove one.
    addRidersToRally(rallyId: ID!, participantIds: [ID!]!, role: String): Rally!
    removeRiderFromRally(rallyId: ID!, participantId: ID!): Rally!
  }

  input CreateParticipantInput {
    firstName: String!
    lastName: String!
    photo: String
    country: String!
    bio: String
    displayOrder: Int
    isActive: Boolean
    slug: String
    honoraryTitle: String
    rallyIds: [ID!]
  }

  input UpdateParticipantInput {
    firstName: String
    lastName: String
    photo: String
    country: String
    bio: String
    displayOrder: Int
    isActive: Boolean
    slug: String
    honoraryTitle: String
    rallyIds: [ID!]
  }
`;

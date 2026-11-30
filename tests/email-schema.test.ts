import { ApolloServer } from '@apollo/server';
import { Prisma } from '@prisma/client';
import { typeDefs } from '@/graphql/schema';
import { resolvers } from '@/graphql/resolvers';

describe('email campaigns schema', () => {
  it('serves the contract: queries and mutations resolve and enforce authentication', async () => {
    const server = new ApolloServer({ typeDefs, resolvers: resolvers as never });
    await server.start();
    const run = async (query: string) => {
      const response = await server.executeOperation({ query }, { contextValue: { prisma: {} } as never });
      return response.body.kind === 'single' ? response.body.singleResult : null;
    };
    const queries = [
      '{ emailTemplates { id name alias status updatedAt } }',
      '{ emailTemplate(id: "x") { id name subject html variables hasUnsubscribeLink } }',
      '{ emailRecipients(filter: {audience: EVERYONE, allTenants: true, applicationStatus: APPROVED}) { total optedOutCount recipients { email sources optedOut tenantName } } }',
      '{ emailCampaigns(page: 1, limit: 5) { campaigns { id status recipients(status: FAILED) { email } sentBy { id } } pagination { total } } }',
      '{ emailCampaign(id: "x") { id tenantName } }',
      'mutation { retryEmailCampaign(id: "x") { id } }',
      'mutation { replyToContactMessage(id: "x", subject: "s", body: "b") { id replies { id subject body sentBy { id } createdAt } } }',
      'mutation { sendEmailCampaign(input: {templateId: "t", filter: {audience: NEWSLETTER}, emails: ["a@b.c"]}) { id status } }',
    ];
    for (const query of queries) {
      const result = await run(query);
      expect(result?.errors?.[0]?.message).toMatch(/Authentication required/);
    }
    await server.stop();
  });

  it('has the Prisma models and enums the migration creates', () => {
    const models = Prisma.dmmf.datamodel.models.map(m => m.name);
    expect(models).toEqual(
      expect.arrayContaining(['EmailCampaign', 'EmailCampaignRecipient', 'EmailOptOut', 'ContactMessageReply'])
    );
    const enums = Prisma.dmmf.datamodel.enums.map(e => e.name);
    expect(enums).toEqual(expect.arrayContaining(['EmailAudience', 'EmailCampaignStatus', 'EmailRecipientStatus']));
  });
});

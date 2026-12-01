import { newsletterMutations } from '../src/graphql/resolvers/mutations/newsletter';
import { typeDefs } from '../src/graphql/schema';

describe('tokenless newsletter unsubscribe is removed', () => {
  it('is not a resolver', () => {
    expect((newsletterMutations as any).unsubscribeFromNewsletter).toBeUndefined();
  });
  it('is not in the schema', () => {
    expect(JSON.stringify(typeDefs)).not.toContain('unsubscribeFromNewsletter');
  });
});

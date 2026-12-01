import { GraphQLError, Kind } from 'graphql';
import type { DocumentNode, FragmentDefinitionNode, SelectionSetNode } from 'graphql';
import type { ApolloServerPlugin } from '@apollo/server';

/** Root fields that guess or reset credentials. Aliases do not hide them: we count field names. */
const AUTH_ROOT_FIELDS = new Set(['login', 'register', 'forgotPassword']);
const MAX_AUTH_ROOT_FIELDS = 1;

function countInSelectionSet(
  selectionSet: SelectionSetNode,
  fragments: ReadonlyMap<string, FragmentDefinitionNode>,
  visited: Set<string>
): number {
  let total = 0;
  for (const selection of selectionSet.selections) {
    if (selection.kind === Kind.FIELD) {
      if (AUTH_ROOT_FIELDS.has(selection.name.value)) total += 1;
    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
      total += countInSelectionSet(selection.selectionSet, fragments, visited);
    } else if (!visited.has(selection.name.value)) {
      const fragment = fragments.get(selection.name.value);
      if (fragment) {
        // A fragment spread twice counts twice, so only guard against cycles on the current path.
        const path = new Set(visited).add(selection.name.value);
        total += countInSelectionSet(fragment.selectionSet, fragments, path);
      }
    }
  }
  return total;
}

/** Number of login/register/forgotPassword root fields in the document, counting aliases. */
export function countAuthRootFields(document: DocumentNode): number {
  const fragments = new Map<string, FragmentDefinitionNode>();
  for (const definition of document.definitions) {
    if (definition.kind === Kind.FRAGMENT_DEFINITION) {
      fragments.set(definition.name.value, definition);
    }
  }
  return document.definitions.reduce(
    (sum, definition) =>
      definition.kind === Kind.OPERATION_DEFINITION
        ? sum + countInSelectionSet(definition.selectionSet, fragments, new Set())
        : sum,
    0
  );
}

/**
 * Rejects a request that batches several login/register/forgotPassword calls into one
 * document (via aliases), which would bypass any per-request throttle.
 */
export function authRootFieldLimitPlugin(): ApolloServerPlugin {
  return {
    async requestDidStart() {
      return {
        async didResolveOperation(requestContext) {
          if (countAuthRootFields(requestContext.document) > MAX_AUTH_ROOT_FIELDS) {
            throw new GraphQLError(
              'A request may contain at most one login, register or forgotPassword operation.',
              { extensions: { code: 'BAD_USER_INPUT' } }
            );
          }
        },
      };
    },
  };
}

import { GraphQLError } from 'graphql';
import { publicGraphQLError } from '../src/utils/format-graphql-error';
import { AppError, ErrorType } from '../src/types';

const base = { message: 'x', path: ['createStory'], locations: [{ line: 1, column: 1 }] };

function wrap(originalError: Error | undefined, extensions: Record<string, unknown> = {}) {
  return new GraphQLError(originalError?.message ?? 'Variable "$d" got invalid value', {
    originalError,
    extensions,
  });
}

describe('publicGraphQLError (production)', () => {
  it('shows our own errors with their type', () => {
    const error = wrap(
      new AppError('A featured photo is required', ErrorType.VALIDATION_ERROR, 400)
    );
    expect(publicGraphQLError({ ...base, message: error.message }, error, true)).toMatchObject({
      message: 'A featured photo is required',
      code: ErrorType.VALIDATION_ERROR,
    });
  });

  it('shows deliberate plain messages such as "Story with this slug already exists"', () => {
    const error = wrap(new Error('Story with this slug already exists'));
    expect(publicGraphQLError({ ...base, message: error.message }, error, true).message).toBe(
      'Story with this slug already exists'
    );
  });

  it('shows input validation errors so the admin learns which field is wrong', () => {
    const error = wrap(undefined, { code: 'BAD_USER_INPUT' });
    const shown = publicGraphQLError(
      { ...base, message: error.message, extensions: { code: 'BAD_USER_INPUT' } },
      error,
      true
    );
    expect(shown.message).toMatch(/invalid value/);
    expect(shown.code).toBe('BAD_USER_INPUT');
  });

  it('shows query validation errors even when Apollo attaches an internal error object', () => {
    class ValidationError extends GraphQLError {}
    const inner = new ValidationError('Cannot query field "rooming" on type "RallyAcceptance".');
    const error = wrap(inner, { code: 'GRAPHQL_VALIDATION_FAILED' });
    const shown = publicGraphQLError(
      { ...base, message: inner.message, extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } },
      error,
      true
    );
    expect(shown.message).toBe('Cannot query field "rooming" on type "RallyAcceptance".');
    expect(shown.code).toBe('GRAPHQL_VALIDATION_FAILED');
  });

  it('shows a GraphQLError a resolver throws on purpose, e.g. "A tenant with this slug already exists"', () => {
    // graphql-js wraps a thrown GraphQLError (no path yet) as the originalError of a new one.
    const error = wrap(new GraphQLError('A tenant with this slug already exists'));
    expect(publicGraphQLError({ ...base, message: error.message }, error, true).message).toBe(
      'A tenant with this slug already exists'
    );
  });

  it('still hides a GraphQLError that wraps a database or programming error', () => {
    const dbFailure = new GraphQLError('connect ECONNREFUSED 10.0.0.5:5432', {
      originalError: new TypeError('boom'),
    });
    const error = wrap(dbFailure);
    expect(publicGraphQLError({ ...base, message: error.message }, error, true).message).toBe(
      'Internal server error'
    );
  });

  it('hides programming and database errors', () => {
    const typeError = wrap(new TypeError("Cannot read properties of undefined (reading 'id')"));
    expect(
      publicGraphQLError({ ...base, message: typeError.message }, typeError, true).message
    ).toBe('Internal server error');
    class PrismaClientKnownRequestError extends Error {}
    const dbError = wrap(
      new PrismaClientKnownRequestError('Invalid `prisma.x.update()` invocation')
    );
    expect(publicGraphQLError({ ...base, message: dbError.message }, dbError, true).message).toBe(
      'Internal server error'
    );
  });

  it('shows everything outside production', () => {
    const typeError = wrap(new TypeError('boom'));
    expect(publicGraphQLError({ ...base, message: 'boom' }, typeError, false).message).toBe('boom');
  });
});

/** How an admin is named in emails and records: their name, else their email. */
export function userDisplayName(user: {
  firstName?: string | null;
  lastName?: string | null;
  email?: string | null;
}): string {
  return (
    [user.firstName, user.lastName].filter(Boolean).join(' ').trim() || user.email || 'A team admin'
  );
}

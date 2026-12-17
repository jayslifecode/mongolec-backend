import { parseRecipientList } from '@/libs/application-emails/email-settings';

/**
 * Applications added by hand (feedback 2026-12-17): former riders who tell the team they are coming
 * never fill in the form, but need an application to get the acceptance letter. Only the name,
 * email and rally are needed; the acceptance letter collects the rest from the rider.
 */

export interface ManualApplicationFields {
  rallyId: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  country: string;
}

const LIMITS = { name: 100, phone: 50, country: 100 } as const;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

function lengthProblem(label: string, value: string, max: number, isRequired: boolean): string | null {
  if (isRequired && !value) return `${label} is required.`;
  if (value.length > max) return `${label} can be at most ${max} characters.`;
  return null;
}

function emailProblems(email: string): string[] {
  if (!email) return ['Email is required.'];
  return parseRecipientList([email], { min: 1, max: 1 }).errors;
}

/** What was typed, cleaned up (trimmed, email lower-case), or every problem with it. */
export function parseManualApplication(input: Record<string, unknown>): {
  fields: ManualApplicationFields | null;
  errors: string[];
} {
  const fields: ManualApplicationFields = {
    rallyId: text(input.rallyId),
    firstName: text(input.firstName),
    lastName: text(input.lastName),
    email: text(input.email).toLowerCase(),
    phone: text(input.phone),
    country: text(input.country),
  };
  const errors = [
    fields.rallyId ? null : 'Choose a rally.',
    lengthProblem('First name', fields.firstName, LIMITS.name, true),
    lengthProblem('Last name', fields.lastName, LIMITS.name, true),
    ...emailProblems(fields.email),
    lengthProblem('Phone', fields.phone, LIMITS.phone, false),
    lengthProblem('Country', fields.country, LIMITS.country, false),
  ].filter((problem): problem is string => problem !== null);
  return { fields: errors.length === 0 ? fields : null, errors };
}

/**
 * The application row. The form's required answers the rider never gave are left empty; `source`
 * records who added it, so the team can tell it apart from a submitted form.
 */
export function manualApplicationData(
  fields: ManualApplicationFields,
  tenantId: string,
  addedBy: string
): Record<string, unknown> {
  return {
    ...fields,
    tenantId,
    status: 'PENDING',
    city: '',
    emergencyContactFirstName: '',
    emergencyContactLastName: '',
    emergencyContactPhone: '',
    emergencyContactEmail: '',
    emergencyContactRelationship: '',
    motivation: {},
    travelExperience: {},
    selectedRallies: [fields.rallyId],
    source: `Added by ${addedBy}`,
  };
}

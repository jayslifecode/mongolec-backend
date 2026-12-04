/**
 * Reads the client's Jotform export of rally applications (CSV, usually Windows-1252 from
 * Excel) and maps each row to a RallyApplication, in the same JSON shapes the website's apply
 * form stores. Pure functions; the importer script does the database work.
 */

/** RFC 4180 CSV: quoted fields may hold commas, doubled quotes and line breaks. */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"') {
      quoted = true;
    } else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}

/** Excel saves CSV as Windows-1252 unless told otherwise; UTF-8 files are read as UTF-8. */
export function decodeCsvBytes(bytes: Uint8Array): string {
  const utf8 = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
  if (!utf8.includes('�')) return utf8.replace(/^﻿/, '');
  return new TextDecoder('windows-1252').decode(bytes);
}

export interface CsvApplicationRow {
  submittedAt: Date | null;
  firstName: string;
  lastName: string;
  street: string;
  street2: string;
  city: string;
  state: string;
  postalCode: string;
  rallyChoice: string;
  birthdate: Date | null;
  futureLocations: string;
  phone: string;
  email: string;
  hasValidPassport: boolean;
  motivation: string;
  travelExperience: string;
  dietary: string;
  socialMedia: string;
  hasMotorcycleLicense: boolean | null;
  ridingExperience: string;
  ridingVideo: string;
  isMedicalProfessional: boolean | null;
  howHeard: string;
  emergencyFirstName: string;
  emergencyLastName: string;
  emergencyPhone: string;
  emergencyEmail: string;
  emergencyRelationship: string;
  agreedToTerms: boolean;
  ipAddress: string;
}

/** Column order of the "Rally for Rangers application" Jotform export. */
const COLUMNS = [
  'submittedAt', 'firstName', 'lastName', 'street', 'street2', 'city', 'state', 'postalCode', 'rallyChoice',
  'birthdate', 'futureLocations', 'phone', 'email', 'passport', 'motivation', 'travelExperience', 'dietary',
  'socialMedia', 'licence', 'ridingExperience', 'ridingVideo', 'medical', 'howHeard', 'emergencyFirstName',
  'emergencyLastName', 'emergencyPhone', 'emergencyEmail', 'emergencyRelationship', 'terms', 'ipAddress',
] as const;

const yes = (value: string) => /^\s*yes\b/i.test(value);
/** Jotform writes "Accepted" for the terms checkbox; anything negative or blank is not agreement. */
const agreed = (value: string) => /^\s*(accepted|i agree|agreed|yes)\b/i.test(value) && !/\bnot?\b/i.test(value);
const yesNo = (value: string): boolean | null => (/^\s*yes\b/i.test(value) ? true : /^\s*no\b/i.test(value) ? false : null);

/** "Oct 26, 2026" → that day at noon UTC (so no time zone moves it to another day). */
export function parseSubmissionDate(value: string): Date | null {
  const parsed = Date.parse(`${value.trim()} 12:00 UTC`);
  return value.trim() && !Number.isNaN(parsed) ? new Date(parsed) : null;
}

/** Birthdates typed by hand: 04/01/1960, 10/31/65, 11051967, "04 15 1963". */
export function parseBirthdate(value: string, now = new Date()): Date | null {
  const digits = value.trim().match(/^(\d{1,2})[\/\s.-]+(\d{1,2})[\/\s.-]+(\d{2,4})$/) ?? value.trim().match(/^(\d{2})(\d{2})(\d{4})$/);
  if (!digits) return null;
  const month = Number(digits[1]);
  const day = Number(digits[2]);
  let year = Number(digits[3]);
  if (digits[3].length === 2) year += year > now.getUTCFullYear() % 100 ? 1900 : 2000;
  const date = new Date(Date.UTC(year, month - 1, day, 12));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day && year > 1900 ? date : null;
}

/** Excel drops the leading zero of US ZIP codes (02111 → 2111). */
export function fixUsZip(value: string): string {
  const trimmed = value.trim();
  return /^\d{3,4}$/.test(trimmed) ? trimmed.padStart(5, '0') : trimmed;
}

export function readApplicationRows(rows: string[][]): CsvApplicationRow[] {
  const [, ...data] = rows; // first row is the header
  return data.map((cells) => {
    const get = (name: (typeof COLUMNS)[number]) => (cells[COLUMNS.indexOf(name)] ?? '').trim();
    return {
      submittedAt: parseSubmissionDate(get('submittedAt')),
      firstName: get('firstName'),
      lastName: get('lastName'),
      street: get('street'),
      street2: get('street2'),
      city: get('city'),
      state: get('state'),
      postalCode: fixUsZip(get('postalCode')),
      rallyChoice: get('rallyChoice'),
      birthdate: parseBirthdate(get('birthdate')),
      futureLocations: get('futureLocations'),
      phone: get('phone'),
      email: get('email').toLowerCase(),
      hasValidPassport: yes(get('passport')),
      motivation: get('motivation'),
      travelExperience: get('travelExperience'),
      dietary: get('dietary'),
      socialMedia: get('socialMedia'),
      hasMotorcycleLicense: yesNo(get('licence')),
      ridingExperience: get('ridingExperience'),
      ridingVideo: get('ridingVideo'),
      isMedicalProfessional: yesNo(get('medical')),
      howHeard: get('howHeard'),
      emergencyFirstName: get('emergencyFirstName'),
      emergencyLastName: get('emergencyLastName'),
      emergencyPhone: get('emergencyPhone'),
      emergencyEmail: get('emergencyEmail').toLowerCase(),
      emergencyRelationship: get('emergencyRelationship'),
      agreedToTerms: agreed(get('terms')),
      ipAddress: get('ipAddress'),
    };
  });
}

const firstUrl = (text: string): string | null => text.match(/https?:\/\/[^\s,]+/i)?.[0] ?? null;

/** The RallyApplication columns for one row (tenant, rally, status and token are added by the caller). */
export function toApplicationData(row: CsvApplicationRow, { rallyId, country }: { rallyId: string; country: string }) {
  const videoUrl = firstUrl(row.ridingVideo);
  const videoNote = row.ridingVideo && row.ridingVideo !== videoUrl ? `\n\nRiding video: ${row.ridingVideo}` : '';
  const locations = row.futureLocations
    .split(/\r?\n|,/)
    .map((location) => location.trim())
    .filter(Boolean);
  return {
    rallyId,
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phone: row.phone,
    country,
    city: row.city,
    address: { street: [row.street, row.street2].filter(Boolean).join(', '), state: row.state, postalCode: row.postalCode },
    birthdate: row.birthdate,
    hasValidPassport: row.hasValidPassport,
    isRider: true,
    hasMotorcycleLicense: row.hasMotorcycleLicense,
    ridingExperience: { description: `${row.ridingExperience}${videoNote}`.trim() },
    ridingVideoUrl: videoUrl,
    isMedicalProfessional: row.isMedicalProfessional,
    dietaryRestrictions: row.dietary ? { notes: row.dietary } : null,
    emergencyContactFirstName: row.emergencyFirstName,
    emergencyContactLastName: row.emergencyLastName,
    emergencyContactPhone: row.emergencyPhone,
    emergencyContactEmail: row.emergencyEmail,
    emergencyContactRelationship: row.emergencyRelationship,
    socialMediaLinks: row.socialMedia ? { links: row.socialMedia } : null,
    motivation: { text: row.motivation },
    travelExperience: { description: row.travelExperience },
    futureLocations: locations.length > 0 ? { locations, other: '' } : null,
    howHeard: row.howHeard || null,
    selectedRallies: { ids: [rallyId] },
    agreedToTerms: row.agreedToTerms,
    agreedToLiability: row.agreedToTerms,
    ipAddress: row.ipAddress || null,
    source: 'Jotform application (imported from the client sheet)',
    ...(row.submittedAt && { createdAt: row.submittedAt }),
  };
}

/** Rows with what the application needs to be usable; returns the problem, or null. */
export function rowProblem(row: CsvApplicationRow): string | null {
  if (!row.firstName || !row.lastName) return 'no name';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(row.email)) return 'no valid email';
  if (!row.phone) return 'no phone';
  return null;
}

/** The first row for each email (case-insensitive); later duplicates in the sheet are dropped. */
export function uniqueByEmail(rows: CsvApplicationRow[]): CsvApplicationRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = row.email.toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

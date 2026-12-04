import {
  decodeCsvBytes,
  fixUsZip,
  parseBirthdate,
  parseCsv,
  readApplicationRows,
  rowProblem,
  toApplicationData,
  uniqueByEmail,
} from '../scripts/rfr-import/lib/applications-csv';

const HEADER =
  'Submission Date,First Name,Last Name,Street Address,Street Address Line 2,City,State / Province,Postal / Zip Code,PLEASE SELECT ONE OF THE FOLLOWING,BIRTHDATE,Where next?,Phone Number,EMAIL,PASSPORT?,WHY?,TRAVEL,FOOD,SOCIAL,LICENSE?,RIDING,VIDEO,MEDICAL?,HOW?,First Name,Last Name,Phone,Email,Relationship,Terms,Submission IP,Submission ID,Last Update Date';
const ROW =
  '"Oct 9, 2026",Jane,Rider,1 Main St,Unit 2,Boston,MA,2140,"Mongolia - August, 2027 - $11,000",01/31/66,"Mongolia\nRomania",(617) 555-0100,Jane@Example.com,Yes,"For the ""rangers""",Lots,None,@jane,Yes,"Twenty years,\noff-road","see https://youtu.be/abc please",No,A friend,John,Rider,(617) 555-0101,john@example.com,Spouse,Accepted,1.2.3.4,6.6E+18,';

describe('applications CSV import', () => {
  it('parses quoted fields with commas, doubled quotes and line breaks', () => {
    const rows = parseCsv(`a,"b, c","say ""hi""","line\r\nbreak"\r\nx,y,,z\n\n`);
    expect(rows).toEqual([
      ['a', 'b, c', 'say "hi"', 'line\r\nbreak'],
      ['x', 'y', '', 'z'],
    ]);
  });

  it('reads Windows-1252 files from Excel, and UTF-8 as UTF-8', () => {
    expect(decodeCsvBytes(Uint8Array.from([0x93, 0x68, 0x69, 0x94]))).toBe('“hi”');
    expect(decodeCsvBytes(new TextEncoder().encode('﻿café'))).toBe('café');
  });

  it('understands hand-typed birthdates', () => {
    const now = new Date('2026-12-04T00:00:00Z');
    expect(parseBirthdate('04/01/1960', now)?.toISOString().slice(0, 10)).toBe('1960-04-01');
    expect(parseBirthdate('10/31/65', now)?.toISOString().slice(0, 10)).toBe('1965-10-31');
    expect(parseBirthdate('11051967', now)?.toISOString().slice(0, 10)).toBe('1967-11-05');
    expect(parseBirthdate('04 15 1963', now)?.toISOString().slice(0, 10)).toBe('1963-04-15');
    expect(parseBirthdate('31/31/1960', now)).toBeNull();
    expect(parseBirthdate('', now)).toBeNull();
  });

  it('puts back the leading zero Excel drops from US ZIP codes', () => {
    expect(fixUsZip('2111')).toBe('02111');
    expect(fixUsZip('37087')).toBe('37087');
    expect(fixUsZip('49506-4251')).toBe('49506-4251');
  });

  it('maps a row to an application in the website form’s shapes', () => {
    const [row] = readApplicationRows(parseCsv(`${HEADER}\n${ROW}\n`));
    expect(rowProblem(row)).toBeNull();
    const data = toApplicationData(row, { rallyId: 'rally-1', country: 'United States' });
    expect(data).toMatchObject({
      rallyId: 'rally-1',
      firstName: 'Jane',
      lastName: 'Rider',
      email: 'jane@example.com',
      country: 'United States',
      city: 'Boston',
      address: { street: '1 Main St, Unit 2', state: 'MA', postalCode: '02140' },
      hasValidPassport: true,
      isRider: true,
      hasMotorcycleLicense: true,
      isMedicalProfessional: false,
      ridingVideoUrl: 'https://youtu.be/abc',
      dietaryRestrictions: { notes: 'None' },
      motivation: { text: 'For the "rangers"' },
      futureLocations: { locations: ['Mongolia', 'Romania'], other: '' },
      emergencyContactFirstName: 'John',
      emergencyContactRelationship: 'Spouse',
      selectedRallies: { ids: ['rally-1'] },
      agreedToTerms: true,
      agreedToLiability: true,
      ipAddress: '1.2.3.4',
    });
    expect(data.ridingExperience.description).toBe('Twenty years,\noff-road\n\nRiding video: see https://youtu.be/abc please');
    expect(data.birthdate?.toISOString().slice(0, 10)).toBe('1966-01-31');
    expect(data.createdAt?.toISOString()).toBe('2026-10-09T12:00:00.000Z');
  });

  it('flags rows that cannot become an application', () => {
    const rows = readApplicationRows(parseCsv(`${HEADER}\n,Anna ,Kim ,,,,,,,,,,,,,,,,,,,,,,,,,,,,,\n`));
    expect(rows[0].firstName).toBe('Anna');
    expect(rowProblem(rows[0])).toBe('no valid email');
  });
});

describe('applications CSV import, review follow-ups', () => {
  it('only counts a clear yes to the terms', () => {
    const terms = (answer: string) =>
      readApplicationRows(parseCsv(`${HEADER}\n${ROW.replace(',Accepted,', `,${answer},`)}\n`))[0].agreedToTerms;
    expect(terms('Accepted')).toBe(true);
    expect(terms('I agree')).toBe(true);
    expect(terms('I do not agree')).toBe(false);
    expect(terms('Not accepted')).toBe(false);
    expect(terms('')).toBe(false);
  });

  it('keeps the first row per email when the sheet lists someone twice', () => {
    const rows = readApplicationRows(parseCsv(`${HEADER}\n${ROW}\n${ROW.replace('Jane,Rider', 'Janet,Rider').replace('Jane@Example.com', 'JANE@example.com')}\n`));
    expect(uniqueByEmail(rows).map((row) => row.firstName)).toEqual(['Jane']);
  });
});

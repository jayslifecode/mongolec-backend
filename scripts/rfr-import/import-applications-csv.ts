/**
 * Rally for Rangers — import applications from the client's Jotform CSV export (2026-12-04),
 * and optionally put returning riders straight on the rally's rider list.
 *
 * Only rows whose "PLEASE SELECT ONE OF THE FOLLOWING" answer matches --match are imported.
 * Applications that already exist for the rally (same email) are skipped. Imported applications
 * get an acceptance link; NO email is sent (admin can send it with "Resend acceptance email").
 *
 * Usage (dry run by default; nothing is written without --commit):
 *   npx ts-node -r dotenv/config scripts/rfr-import/import-applications-csv.ts \
 *     --csv "<file.csv>" --rally mongolia-2027 --match "mongolia.*2027" \
 *     [--status APPROVED] [--country "United States"] [--riders ali-sarraf,bill-marsh] [--commit]
 */
import { PrismaClient } from '@prisma/client';
import * as fs from 'fs';
import { generateAcceptanceToken } from '../../src/libs/acceptance/token';
import {
  decodeCsvBytes,
  parseCsv,
  readApplicationRows,
  rowProblem,
  toApplicationData,
  uniqueByEmail,
  type CsvApplicationRow,
} from './lib/applications-csv';

const TENANT_SLUG = 'rally-for-rangers';
const STATUSES = ['PENDING', 'APPROVED'] as const;
const RIDER_ROLE = 'Rider';

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const maskEmail = (email: string) => email.replace(/^(.).*@/, '$1…@');
const fullName = (row: CsvApplicationRow) => `${row.firstName} ${row.lastName}`.trim();

async function main(): Promise<void> {
  const csvPath = arg('csv');
  const rallySlug = arg('rally');
  const match = arg('match');
  const status = (arg('status') ?? 'APPROVED') as (typeof STATUSES)[number];
  const country = arg('country') ?? 'United States';
  const riderSlugs = (arg('riders') ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  const commit = process.argv.includes('--commit');
  if (!csvPath || !rallySlug || !match) throw new Error('Pass --csv, --rally and --match.');
  if (!STATUSES.includes(status)) throw new Error(`--status must be one of ${STATUSES.join(', ')}.`);

  const prisma = new PrismaClient();
  try {
    const tenant = await prisma.tenant.findFirst({ where: { slug: TENANT_SLUG } });
    if (!tenant) throw new Error(`Tenant ${TENANT_SLUG} not found.`);
    const rally = await prisma.rally.findFirst({ where: { slug: rallySlug, tenantId: tenant.id, deletedAt: null } });
    if (!rally) throw new Error(`Rally ${rallySlug} not found.`);
    const year = rally.startDate ? new Date(rally.startDate).getUTCFullYear() : null;

    const rows = readApplicationRows(parseCsv(decodeCsvBytes(fs.readFileSync(csvPath))));
    const pattern = new RegExp(match, 'i');
    console.log(`${commit ? 'COMMIT' : 'DRY RUN'}: ${rows.length} rows in the CSV, rally ${rally.slug}, status ${status}\n`);

    const toCreate: CsvApplicationRow[] = [];
    const firstPerEmail = new Set(uniqueByEmail(rows));
    for (const row of rows) {
      const name = fullName(row) || '(no name)';
      if (!pattern.test(row.rallyChoice)) {
        console.log(`  skip  ${name}: chose "${row.rallyChoice || 'no rally'}"`);
        continue;
      }
      const problem = rowProblem(row);
      if (problem) {
        console.log(`  skip  ${name}: ${problem}`);
        continue;
      }
      if (!firstPerEmail.has(row)) {
        console.log(`  skip  ${name}: same email as an earlier row`);
        continue;
      }
      const existing = await prisma.rallyApplication.findFirst({
        where: { email: { equals: row.email, mode: 'insensitive' }, rallyId: rally.id, tenantId: tenant.id },
        select: { id: true, status: true },
      });
      if (existing) {
        console.log(`  skip  ${name}: already applied (${existing.status})`);
        continue;
      }
      toCreate.push(row);
      console.log(`  add   ${name} <${maskEmail(row.email)}> submitted ${row.submittedAt?.toISOString().slice(0, 10) ?? '?'}`);
    }

    const riders = riderSlugs.length
      ? await prisma.participant.findMany({
          where: { slug: { in: riderSlugs }, tenantId: tenant.id, deletedAt: null },
          select: { id: true, slug: true, firstName: true, lastName: true, rallies: { where: { rallyId: rally.id }, select: { id: true } } },
        })
      : [];
    const missing = riderSlugs.filter((slug) => !riders.some((r) => r.slug === slug));
    if (missing.length) throw new Error(`Riders not found: ${missing.join(', ')}`);
    for (const rider of riders) {
      console.log(`  rider ${rider.firstName} ${rider.lastName} (${rider.slug}): ${rider.rallies.length ? 'already on the rally' : 'add to the rider list'}`);
    }
    const newRiders = riders.filter((r) => r.rallies.length === 0);

    console.log(`\n${toCreate.length} applications to create, ${newRiders.length} riders to add.`);
    if (!commit) {
      console.log('Dry run: nothing written. Re-run with --commit to apply.');
      return;
    }

    const now = new Date();
    await prisma.$transaction(
      async (tx) => {
      for (const row of toCreate) {
        await tx.rallyApplication.create({
          data: {
            ...toApplicationData(row, { rallyId: rally.id, country }),
            tenantId: tenant.id,
            status,
            ...(status === 'APPROVED' && {
              reviewedAt: now,
              reviewNotes: { note: 'Imported from the client sheet', type: 'approval' },
              acceptanceToken: generateAcceptanceToken(),
              acceptanceTokenCreatedAt: now,
            }),
          } as any,
        });
      }
      if (status === 'APPROVED' && toCreate.length > 0) {
        await tx.rally.update({ where: { id: rally.id }, data: { currentParticipants: { increment: toCreate.length } } });
      }
      if (newRiders.length > 0) {
        await tx.participantRally.createMany({
          data: newRiders.map((r) => ({ participantId: r.id, rallyId: rally.id, year, role: RIDER_ROLE })),
          skipDuplicates: true,
        });
      }
      },
      { timeout: 30_000 }
    );
    console.log(`Done: ${toCreate.length} applications created, ${newRiders.length} riders added.`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

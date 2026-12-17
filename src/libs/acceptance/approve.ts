import { generateAcceptanceToken } from './token';

/**
 * Approving an application (shared by Approve and by adding an application by hand): the private
 * acceptance-letter link is created once and kept, so a link already sent keeps working if the
 * application is approved again; the rider counts towards the rally's places.
 */

const COUNTED_STATUSES = ['APPROVED', 'CONFIRMED'];
export const RALLY_FULL = 'Rally is fully booked';

interface RallyPlaces {
  id: string;
  maxParticipants: number | null;
}

export async function assertRallyHasRoom(prisma: any, rally: RallyPlaces): Promise<void> {
  if (!rally.maxParticipants) return;
  const taken = await prisma.rallyApplication.count({
    where: { rallyId: rally.id, status: { in: COUNTED_STATUSES }, deletedAt: null },
  });
  if (taken >= rally.maxParticipants) throw new Error(RALLY_FULL);
}

interface Approvable {
  id: string;
  rallyId: string;
  acceptanceToken: string | null;
}

/** Marks the application approved (with its link) and counts the rider. Room is checked by the caller. */
export async function approveApplicationRecord(
  prisma: any,
  application: Approvable,
  reviewerId: string,
  notes?: string | null
): Promise<any> {
  const approved = await prisma.rallyApplication.update({
    where: { id: application.id },
    data: {
      status: 'APPROVED',
      reviewedAt: new Date(),
      reviewedBy: reviewerId,
      ...(notes && { reviewNotes: { note: notes, type: 'approval' } }),
      ...(!application.acceptanceToken && {
        acceptanceToken: generateAcceptanceToken(),
        acceptanceTokenCreatedAt: new Date(),
      }),
    },
  });
  await prisma.rally.update({
    where: { id: application.rallyId },
    data: { currentParticipants: { increment: 1 } },
  });
  return approved;
}

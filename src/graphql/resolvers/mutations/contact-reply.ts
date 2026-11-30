import { createLogger } from '@/utils/logger';
import { assertPermission } from '@/utils/permissions';
import type { GraphQLContext } from '@/types';
import { AppError, ErrorType } from '@/types';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { brandForTenant, getAdminNotifyEmail, sendEmail } from '@/libs/email';
import { contactReplyEmail } from '@/libs/email-templates/contact-reply';
import { isSuperAdmin } from '@/libs/email-campaigns/scope';
import { assertContactReplyAllowed } from '@/libs/email-campaigns/rate-limits';

const logger = createLogger('CONTACT_REPLY');
const MAX_SUBJECT_LENGTH = 200;
const MAX_BODY_LENGTH = 10000;
const MAX_REPLIES_PER_MESSAGE = 5;
const DOUBLE_SUBMIT_WINDOW_MS = 2 * 60 * 1000;

export const contactReplyMutations = {
  replyToContactMessage: async (
    _: unknown,
    { id, subject, body }: { id: string; subject: string; body: string },
    context: GraphQLContext
  ) => {
    assertPermission(context, 'content:update');
    const cleanSubject = subject.trim();
    const cleanBody = body.trim();
    if (!cleanSubject || !cleanBody) throw new ValidationError('Write a subject and a message.');
    if (cleanSubject.length > MAX_SUBJECT_LENGTH) throw new ValidationError('The subject is too long.');
    if (cleanBody.length > MAX_BODY_LENGTH) throw new ValidationError('The message is too long.');

    const user = context.user!;
    const message = await context.prisma.contactMessage.findFirst({
      where: { id, ...(isSuperAdmin(context) ? {} : { tenantId: user.tenantId }) },
      include: { tenant: { select: { slug: true } } },
    });
    if (!message) throw new NotFoundError('Contact message');

    assertContactReplyAllowed(user.id);
    const replyCount = await context.prisma.contactMessageReply.count({ where: { messageId: message.id } });
    if (replyCount >= MAX_REPLIES_PER_MESSAGE) {
      throw new ValidationError(`A message can have at most ${MAX_REPLIES_PER_MESSAGE} replies.`);
    }
    const duplicate = await context.prisma.contactMessageReply.findFirst({
      where: {
        messageId: message.id,
        body: cleanBody,
        createdAt: { gte: new Date(Date.now() - DOUBLE_SUBMIT_WINDOW_MS) },
      },
      select: { id: true },
    });
    if (duplicate) throw new ValidationError('This exact reply was already sent a moment ago.');

    const email = contactReplyEmail({
      subject: cleanSubject,
      body: cleanBody,
      brand: brandForTenant(message.tenant),
      original: {
        name: message.name,
        subject: message.subject,
        message: message.message,
        sentAt: message.createdAt,
      },
    });
    const result = await sendEmail({
      to: message.email,
      subject: email.subject,
      html: email.html,
      replyTo: getAdminNotifyEmail(),
      brand: brandForTenant(message.tenant),
    });
    if (!result.sent) {
      logger.error('Contact reply send failed', undefined, { messageId: message.id, reason: result.reason });
      throw new AppError(
        'The reply could not be sent because of an email service error. Nothing was saved; please try again.',
        ErrorType.INTERNAL_ERROR,
        502
      );
    }

    await context.prisma.contactMessageReply.create({
      data: {
        messageId: message.id,
        tenantId: message.tenantId,
        subject: email.subject,
        body: cleanBody,
        sentById: user.id,
        resendId: result.id ?? null,
      },
    });
    return context.prisma.contactMessage.update({ where: { id: message.id }, data: { status: 'REPLIED' } });
  },
};

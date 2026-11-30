import { assertPermission } from '@/utils/permissions';
import type { GraphQLContext } from '@/types';
import { AppError, ErrorType } from '@/types';
import { NotFoundError, ValidationError } from '@/utils/errors';
import { brandForTenant, getAdminNotifyEmail, sendEmail } from '@/libs/email';
import { contactReplyEmail } from '@/libs/email-templates/contact-reply';
import { isSuperAdmin } from '@/libs/email-campaigns/scope';

const MAX_SUBJECT_LENGTH = 200;
const MAX_BODY_LENGTH = 10000;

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
      throw new AppError(
        `The reply could not be sent (${result.reason ?? 'unknown error'}). Nothing was saved; please try again.`,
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

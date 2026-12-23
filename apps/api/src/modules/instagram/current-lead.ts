import { LeadStatus, Prisma } from '@/generated/prisma/client';

/**
 * The lead a conversation is about now: its latest one that wasn't deleted
 * or lost. Someone who writes again after that is a new enquiry.
 */
export const CURRENT_LEAD = {
  deletedAt: null,
  status: { not: LeadStatus.LOST },
} satisfies Prisma.LeadWhereInput;

export function currentLead(
  db: Prisma.TransactionClient,
  conversationId: string,
) {
  return db.lead.findFirst({
    where: { instagramConversationId: conversationId, ...CURRENT_LEAD },
    orderBy: { createdAt: 'desc' },
  });
}

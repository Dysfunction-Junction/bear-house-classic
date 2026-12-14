import { z } from 'zod';

export const InboundEmailSchema = z.object({
  to: z.string().trim().min(3).max(320),
  from: z.string().trim().max(320).optional().default(''),
  subject: z.string().max(300).optional().default(''),
  text: z.string().max(100_000).optional().default(''),
  messageId: z.string().trim().max(500).optional(),
});

export const InboxManageSchema = z.object({
  action: z.enum(['enable', 'disable', 'rotate']),
});

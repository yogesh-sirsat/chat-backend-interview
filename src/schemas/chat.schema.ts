import { z } from 'zod';

export const createChatBodySchema = z
  .object({
    userIds: z
      .tuple([
        z.string().uuid('userIds[0] must be a valid UUID'),
        z.string().uuid('userIds[1] must be a valid UUID'),
      ])
      .refine(([a, b]) => a !== b, {
        message: 'A 1:1 chat requires two distinct users',
      }),
  });

export const chatIdParamsSchema = z.object({
  chatId: z.string().uuid('chatId must be a valid UUID'),
});

export const messageReadParamsSchema = z.object({
  chatId: z.string().uuid('chatId must be a valid UUID'),
  messageId: z.string().trim().min(1, 'messageId is required').max(128),
});

export const sendMessageBodySchema = z.object({
  senderId: z.string().uuid('senderId must be a valid UUID'),
  content: z
    .string()
    .trim()
    .min(1, 'content cannot be empty')
    .max(4000, 'content must be at most 4000 characters'),
});

export const getMessagesQuerySchema = z
  .object({
    limit: z.coerce
      .number()
      .int('limit must be an integer')
      .min(1, 'limit must be at least 1')
      .max(100, 'limit must be at most 100')
      .default(50),
    before: z.string().trim().min(1).max(128).optional(),
    after: z.string().trim().min(1).max(128).optional(),
    userId: z.string().uuid('userId must be a valid UUID').optional(),
  })
  .refine((q) => !(q.before && q.after), {
    message: 'before and after cursors cannot be used together',
  });

export const markMessageReadBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
});

export const updateLastSeenBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
  messageId: z.string().trim().min(1, 'messageId is required').max(128),
});

export type CreateChatBody = z.infer<typeof createChatBodySchema>;
export type ChatIdParams = z.infer<typeof chatIdParamsSchema>;
export type MessageReadParams = z.infer<typeof messageReadParamsSchema>;
export type SendMessageBody = z.infer<typeof sendMessageBodySchema>;
export type GetMessagesQuery = z.infer<typeof getMessagesQuerySchema>;
export type MarkMessageReadBody = z.infer<typeof markMessageReadBodySchema>;
export type UpdateLastSeenBody = z.infer<typeof updateLastSeenBodySchema>;

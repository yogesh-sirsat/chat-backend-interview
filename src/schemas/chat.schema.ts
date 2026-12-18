import { z } from 'zod';

export const createChatBodySchema = z.object({
  userIds: z
    .tuple([
      z.string().uuid('userIds[0] must be a valid UUID'),
      z.string().uuid('userIds[1] must be a valid UUID'),
    ])
    .refine(([a, b]) => a !== b, {
      message: 'A 1:1 chat requires two distinct users',
    }),
});

export const createGroupChatBodySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'name is required')
      .max(100, 'name must be at most 100 characters'),
    creatorId: z.string().uuid('creatorId must be a valid UUID').optional(),
    userIds: z
      .array(z.string().uuid('Each userId must be a valid UUID'))
      .min(1, 'userIds must contain at least 1 user')
      .max(100, 'A group chat can have at most 100 initial members'),
  })
  .transform((data) => {
    const adminId = data.creatorId ?? data.userIds[0]!;
    const memberIds = Array.from(new Set([adminId, ...data.userIds]));
    return {
      name: data.name,
      creatorId: adminId,
      memberIds,
    };
  })
  .refine((data) => data.memberIds.length >= 2, {
    message: 'A group chat requires at least 2 distinct members',
    path: ['userIds'],
  });

export const updateGroupChatBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
  name: z
    .string()
    .trim()
    .min(1, 'name is required')
    .max(100, 'name must be at most 100 characters'),
});

export const addGroupMembersBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
  memberIds: z
    .array(z.string().uuid('Each memberId must be a valid UUID'))
    .min(1, 'At least one memberId is required')
    .max(50, 'Cannot add more than 50 members at once')
    .transform((ids) => Array.from(new Set(ids))),
});

export const groupMemberParamsSchema = z.object({
  chatId: z.string().uuid('chatId must be a valid UUID'),
  memberId: z.string().uuid('memberId must be a valid UUID'),
});

export const chatIdParamsSchema = z.object({
  chatId: z.string().uuid('chatId must be a valid UUID'),
});

export const messageParamsSchema = z.object({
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

export const editMessageBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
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

export const actorUserBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
});

export const optionalActorUserBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID').optional(),
});

export const optionalActorUserQuerySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID').optional(),
});

export const updateLastSeenBodySchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
  messageId: z.string().trim().min(1, 'messageId is required').max(128),
});

export type CreateChatBody = z.infer<typeof createChatBodySchema>;
export type CreateGroupChatBody = z.infer<typeof createGroupChatBodySchema>;
export type UpdateGroupChatBody = z.infer<typeof updateGroupChatBodySchema>;
export type AddGroupMembersBody = z.infer<typeof addGroupMembersBodySchema>;
export type GroupMemberParams = z.infer<typeof groupMemberParamsSchema>;
export type ChatIdParams = z.infer<typeof chatIdParamsSchema>;
export type MessageParams = z.infer<typeof messageParamsSchema>;
export type SendMessageBody = z.infer<typeof sendMessageBodySchema>;
export type EditMessageBody = z.infer<typeof editMessageBodySchema>;
export type GetMessagesQuery = z.infer<typeof getMessagesQuerySchema>;
export type ActorUserBody = z.infer<typeof actorUserBodySchema>;
export type UpdateLastSeenBody = z.infer<typeof updateLastSeenBodySchema>;

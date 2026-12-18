import { z } from 'zod';

export const createUserBodySchema = z.object({
  username: z.string().trim().min(1, 'username is required').max(64),
  displayName: z.string().trim().min(1, 'displayName is required').max(120),
});

export const userIdParamsSchema = z.object({
  userId: z.string().uuid('userId must be a valid UUID'),
});

export type CreateUserBody = z.infer<typeof createUserBodySchema>;
export type UserIdParams = z.infer<typeof userIdParamsSchema>;

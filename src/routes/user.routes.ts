import { Router } from 'express';
import type { UserController } from '../controllers/user.controller';
import { asyncHandler } from '../middleware/async-handler';
import { validate } from '../middleware/validate';
import { createUserBodySchema, userIdParamsSchema } from '../schemas/user.schema';

export function createUserRoutes(controller: UserController): Router {
  const router = Router();

  router.post(
    '/users',
    validate({ body: createUserBodySchema }),
    asyncHandler(controller.createUser),
  );

  router.get(
    '/users/:userId',
    validate({ params: userIdParamsSchema }),
    asyncHandler(controller.getUser),
  );

  router.get(
    '/user/:userId/chats',
    validate({ params: userIdParamsSchema }),
    asyncHandler(controller.listUserChats),
  );

  return router;
}

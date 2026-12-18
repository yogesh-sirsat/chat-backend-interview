import { Router } from 'express';
import type { ChatController } from '../controllers/chat.controller';
import { asyncHandler } from '../middleware/async-handler';
import { validate } from '../middleware/validate';
import {
  chatIdParamsSchema,
  createChatBodySchema,
  getMessagesQuerySchema,
  markMessageReadBodySchema,
  messageReadParamsSchema,
  sendMessageBodySchema,
  updateLastSeenBodySchema,
} from '../schemas/chat.schema';

export function createChatRoutes(controller: ChatController): Router {
  const router = Router();

  router.post(
    '/chat/create',
    validate({ body: createChatBodySchema }),
    asyncHandler(controller.createChat),
  );

  router.post(
    '/chat/:chatId/message/send',
    validate({ params: chatIdParamsSchema, body: sendMessageBodySchema }),
    asyncHandler(controller.sendMessage),
  );

  router.get(
    '/chat/:chatId/messages',
    validate({ params: chatIdParamsSchema, query: getMessagesQuerySchema }),
    asyncHandler(controller.getMessages),
  );

  router.post(
    '/chat/:chatId/message/:messageId/read',
    validate({ params: messageReadParamsSchema, body: markMessageReadBodySchema }),
    asyncHandler(controller.markMessageRead),
  );

  router.post(
    '/chat/:chatId/lastseen',
    validate({ params: chatIdParamsSchema, body: updateLastSeenBodySchema }),
    asyncHandler(controller.updateLastSeen),
  );

  return router;
}

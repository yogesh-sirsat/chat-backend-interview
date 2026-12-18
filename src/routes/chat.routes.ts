import { Router } from 'express';
import type { ChatController } from '../controllers/chat.controller';
import { asyncHandler } from '../middleware/async-handler';
import { validate } from '../middleware/validate';
import {
  actorUserBodySchema,
  addGroupMembersBodySchema,
  chatIdParamsSchema,
  createChatBodySchema,
  createGroupChatBodySchema,
  editMessageBodySchema,
  getMessagesQuerySchema,
  groupMemberParamsSchema,
  messageParamsSchema,
  optionalActorUserBodySchema,
  optionalActorUserQuerySchema,
  sendMessageBodySchema,
  updateGroupChatBodySchema,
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
    '/chat/group/create',
    validate({ body: createGroupChatBodySchema }),
    asyncHandler(controller.createGroupChat),
  );

  router.patch(
    '/chat/:chatId',
    validate({ params: chatIdParamsSchema, body: updateGroupChatBodySchema }),
    asyncHandler(controller.updateGroupChat),
  );

  router.post(
    '/chat/:chatId/members',
    validate({ params: chatIdParamsSchema, body: addGroupMembersBodySchema }),
    asyncHandler(controller.addGroupMembers),
  );

  router.delete(
    '/chat/:chatId/members/:memberId',
    validate({
      params: groupMemberParamsSchema,
      query: optionalActorUserQuerySchema,
      body: optionalActorUserBodySchema,
    }),
    asyncHandler(controller.removeGroupMember),
  );

  router.post(
    '/chat/:chatId/message/send',
    validate({ params: chatIdParamsSchema, body: sendMessageBodySchema }),
    asyncHandler(controller.sendMessage),
  );

  router.patch(
    '/chat/:chatId/message/:messageId',
    validate({ params: messageParamsSchema, body: editMessageBodySchema }),
    asyncHandler(controller.editMessage),
  );

  router.delete(
    '/chat/:chatId/message/:messageId',
    validate({
      params: messageParamsSchema,
      query: optionalActorUserQuerySchema,
      body: optionalActorUserBodySchema,
    }),
    asyncHandler(controller.deleteMessage),
  );

  router.get(
    '/chat/:chatId/messages',
    validate({ params: chatIdParamsSchema, query: getMessagesQuerySchema }),
    asyncHandler(controller.getMessages),
  );

  router.post(
    '/chat/:chatId/message/:messageId/read',
    validate({ params: messageParamsSchema, body: actorUserBodySchema }),
    asyncHandler(controller.markMessageRead),
  );

  router.post(
    '/chat/:chatId/lastseen',
    validate({ params: chatIdParamsSchema, body: updateLastSeenBodySchema }),
    asyncHandler(controller.updateLastSeen),
  );

  return router;
}

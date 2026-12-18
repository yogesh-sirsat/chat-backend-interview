import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  type ChatIdParams,
  type CreateChatBody,
  type GetMessagesQuery,
  type MarkMessageReadBody,
  type MessageReadParams,
  type SendMessageBody,
  type UpdateLastSeenBody,
} from '../schemas/chat.schema';
import type { ChatService } from '../services/chat.service';

const headerUserIdSchema = z.string().trim().uuid('x-user-id header must be a valid UUID');

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  createChat = async (req: Request, res: Response): Promise<void> => {
    const { userIds } = req.body as CreateChatBody;
    const result = await this.chatService.createDirectChat(userIds);
    res.status(result.created ? 201 : 200).json(result);
  };

  sendMessage = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const { senderId, content } = req.body as SendMessageBody;
    const message = await this.chatService.sendMessage({ chatId, senderId, content });
    res.status(201).json({ message });
  };

  getMessages = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const query = req.query as unknown as GetMessagesQuery;
    const rawHeaderUserId = req.header('x-user-id');
    const userId =
      query.userId ??
      (rawHeaderUserId !== undefined ? headerUserIdSchema.parse(rawHeaderUserId) : undefined);

    const page = await this.chatService.getMessages({
      chatId,
      limit: query.limit,
      before: query.before,
      after: query.after,
      userId,
    });
    res.status(200).json(page);
  };

  markMessageRead = async (req: Request, res: Response): Promise<void> => {
    const { chatId, messageId } = req.params as MessageReadParams;
    const { userId } = req.body as MarkMessageReadBody;
    const receipt = await this.chatService.markMessageRead({ chatId, messageId, userId });
    res.status(200).json({ receipt });
  };

  updateLastSeen = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const { userId, messageId } = req.body as UpdateLastSeenBody;
    const lastSeen = await this.chatService.updateLastSeen({ chatId, userId, messageId });
    res.status(200).json({ lastSeen });
  };
}

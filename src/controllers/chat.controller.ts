import type { Request, Response } from 'express';
import { z } from 'zod';
import { BadRequestError } from '../errors/app-error';
import type {
  ActorUserBody,
  AddGroupMembersBody,
  ChatIdParams,
  CreateChatBody,
  CreateGroupChatBody,
  EditMessageBody,
  GetMessagesQuery,
  GroupMemberParams,
  MessageParams,
  SendMessageBody,
  UpdateGroupChatBody,
  UpdateLastSeenBody,
} from '../schemas/chat.schema';
import type { ChatService } from '../services/chat.service';

const uuidSchema = z.string().trim().uuid('userId must be a valid UUID');

function resolveRequiredActorUserId(req: Request): string {
  const bodyUserId = (req.body as { userId?: string } | undefined)?.userId;
  const queryUserId = (req.query as { userId?: string } | undefined)?.userId;
  const headerUserId = req.header('x-user-id');

  const raw = bodyUserId ?? queryUserId ?? headerUserId;
  if (!raw) {
    throw new BadRequestError('userId is required (in body, query, or x-user-id header)');
  }
  return uuidSchema.parse(raw);
}

export class ChatController {
  constructor(private readonly chatService: ChatService) {}

  createChat = async (req: Request, res: Response): Promise<void> => {
    const { userIds } = req.body as CreateChatBody;
    const result = await this.chatService.createDirectChat(userIds);
    res.status(result.created ? 201 : 200).json(result);
  };

  createGroupChat = async (req: Request, res: Response): Promise<void> => {
    const { name, creatorId, memberIds } = req.body as CreateGroupChatBody;
    const chat = await this.chatService.createGroupChat({ name, creatorId, memberIds });
    res.status(201).json({ chat });
  };

  updateGroupChat = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const { userId, name } = req.body as UpdateGroupChatBody;
    const chat = await this.chatService.updateGroupName({ chatId, userId, name });
    res.status(200).json({ chat });
  };

  addGroupMembers = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const { userId, memberIds } = req.body as AddGroupMembersBody;
    const chat = await this.chatService.addGroupMembers({ chatId, userId, memberIds });
    res.status(200).json({ chat });
  };

  removeGroupMember = async (req: Request, res: Response): Promise<void> => {
    const { chatId, memberId } = req.params as GroupMemberParams;
    const userId = resolveRequiredActorUserId(req);
    const chat = await this.chatService.removeGroupMember({ chatId, userId, memberId });
    res.status(200).json({ chat });
  };

  sendMessage = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const { senderId, content } = req.body as SendMessageBody;
    const message = await this.chatService.sendMessage({ chatId, senderId, content });
    res.status(201).json({ message });
  };

  editMessage = async (req: Request, res: Response): Promise<void> => {
    const { chatId, messageId } = req.params as MessageParams;
    const { userId, content } = req.body as EditMessageBody;
    const message = await this.chatService.editMessage({ chatId, messageId, userId, content });
    res.status(200).json({ message });
  };

  deleteMessage = async (req: Request, res: Response): Promise<void> => {
    const { chatId, messageId } = req.params as MessageParams;
    const userId = resolveRequiredActorUserId(req);
    const message = await this.chatService.deleteMessage({ chatId, messageId, userId });
    res.status(200).json({ message });
  };

  getMessages = async (req: Request, res: Response): Promise<void> => {
    const { chatId } = req.params as ChatIdParams;
    const query = req.query as unknown as GetMessagesQuery;
    const rawHeaderUserId = req.header('x-user-id');
    const userId =
      query.userId ??
      (rawHeaderUserId !== undefined ? uuidSchema.parse(rawHeaderUserId) : undefined);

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
    const { chatId, messageId } = req.params as MessageParams;
    const { userId } = req.body as ActorUserBody;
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

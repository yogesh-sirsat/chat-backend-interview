import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/app-error';
import type { IChatRepository } from '../repositories/chat.repository';
import type { IMessageRepository } from '../repositories/firestore-chat.repository';
import type { IUserRepository } from '../repositories/user.repository';
import type {
  ChatMessage,
  ChatWithMembers,
  CreateDirectChatResult,
  LastSeenRecord,
  MessagePage,
  ReadReceipt,
} from '../types/chat.types';

export class ChatService {
  constructor(
    private readonly userRepo: IUserRepository,
    private readonly chatRepo: IChatRepository,
    private readonly messageRepo: IMessageRepository,
  ) {}

  async createDirectChat(userIds: [string, string]): Promise<CreateDirectChatResult> {
    const [userA, userB] = userIds;
    if (userA === userB) {
      throw new BadRequestError('A 1:1 chat requires two distinct users');
    }

    const existingUsers = await this.userRepo.findExistingIds([userA, userB]);
    const missing = [userA, userB].filter((id) => !existingUsers.has(id));
    if (missing.length > 0) {
      throw new NotFoundError(`User(s) not found: ${missing.join(', ')}`);
    }

    return this.chatRepo.findOrCreateDirectChat(userA, userB);
  }

  async sendMessage(input: {
    chatId: string;
    senderId: string;
    content: string;
  }): Promise<ChatMessage> {
    await this.assertChatMembership(input.chatId, input.senderId);
    return this.messageRepo.sendMessage(input);
  }

  async getMessages(input: {
    chatId: string;
    limit: number;
    before?: string;
    after?: string;
    userId?: string;
  }): Promise<MessagePage> {
    if (input.userId) {
      await this.assertChatMembership(input.chatId, input.userId);
    } else {
      await this.assertChatExists(input.chatId);
    }

    return this.messageRepo.getMessages({
      chatId: input.chatId,
      limit: input.limit,
      before: input.before,
      after: input.after,
    });
  }

  async markMessageRead(input: {
    chatId: string;
    messageId: string;
    userId: string;
  }): Promise<ReadReceipt> {
    await this.assertChatMembership(input.chatId, input.userId);
    return this.messageRepo.markMessageRead(input);
  }

  async updateLastSeen(input: {
    chatId: string;
    userId: string;
    messageId: string;
  }): Promise<LastSeenRecord> {
    await this.assertChatMembership(input.chatId, input.userId);
    return this.messageRepo.updateLastSeen(input);
  }

  async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const user = await this.userRepo.findById(userId);
    if (!user) {
      throw new NotFoundError(`User '${userId}' not found`);
    }
    return this.chatRepo.listUserChats(userId);
  }

  private async assertChatExists(chatId: string): Promise<void> {
    const exists = await this.chatRepo.exists(chatId);
    if (!exists) {
      throw new NotFoundError(`Chat '${chatId}' not found`);
    }
  }

  private async assertChatMembership(chatId: string, userId: string): Promise<void> {
    await this.assertChatExists(chatId);
    const isMember = await this.chatRepo.isMember(chatId, userId);
    if (!isMember) {
      throw new ForbiddenError(`User '${userId}' is not a member of chat '${chatId}'`);
    }
  }
}

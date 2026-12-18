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

    await this.assertUsersExist([userA, userB]);
    return this.chatRepo.findOrCreateDirectChat(userA, userB);
  }

  async createGroupChat(input: {
    name: string;
    creatorId: string;
    memberIds: string[];
  }): Promise<ChatWithMembers> {
    const uniqueIds = Array.from(new Set([input.creatorId, ...input.memberIds]));
    if (uniqueIds.length < 2) {
      throw new BadRequestError('A group chat requires at least 2 distinct members');
    }

    await this.assertUsersExist(uniqueIds);
    return this.chatRepo.createGroupChat({
      name: input.name,
      creatorId: input.creatorId,
      memberIds: uniqueIds,
    });
  }

  async updateGroupName(input: {
    chatId: string;
    userId: string;
    name: string;
  }): Promise<ChatWithMembers> {
    await this.assertGroupAdmin(input.chatId, input.userId, 'Only group admins can rename this group');
    const updated = await this.chatRepo.updateGroupName(input.chatId, input.name);
    if (!updated) {
      throw new NotFoundError(`Chat '${input.chatId}' not found`);
    }
    return updated;
  }

  async addGroupMembers(input: {
    chatId: string;
    userId: string;
    memberIds: string[];
  }): Promise<ChatWithMembers> {
    await this.assertGroupAdmin(input.chatId, input.userId, 'Only group admins can add members');
    await this.assertUsersExist(input.memberIds);

    const updated = await this.chatRepo.addMembers(input.chatId, input.memberIds);
    if (!updated) {
      throw new NotFoundError(`Chat '${input.chatId}' not found`);
    }
    return updated;
  }

  async removeGroupMember(input: {
    chatId: string;
    userId: string;
    memberId: string;
  }): Promise<ChatWithMembers> {
    if (input.userId === input.memberId) {
      // Any member can leave the group themselves.
      await this.assertGroupMembership(input.chatId, input.userId);
    } else {
      await this.assertGroupAdmin(
        input.chatId,
        input.userId,
        'Only group admins can remove other members',
      );
    }

    const result = await this.chatRepo.removeMember(input.chatId, input.memberId);
    if (!result) {
      throw new NotFoundError(`Chat '${input.chatId}' not found`);
    }
    if (!result.removed) {
      throw new NotFoundError(
        `User '${input.memberId}' is not a member of group '${input.chatId}'`,
      );
    }
    return result.chat;
  }

  async sendMessage(input: {
    chatId: string;
    senderId: string;
    content: string;
  }): Promise<ChatMessage> {
    await this.assertChatMembership(input.chatId, input.senderId);
    return this.messageRepo.sendMessage(input);
  }

  async editMessage(input: {
    chatId: string;
    messageId: string;
    userId: string;
    content: string;
  }): Promise<ChatMessage> {
    await this.assertChatMembership(input.chatId, input.userId);
    return this.messageRepo.editMessage(input);
  }

  async deleteMessage(input: {
    chatId: string;
    messageId: string;
    userId: string;
  }): Promise<ChatMessage> {
    await this.assertChatMembership(input.chatId, input.userId);
    return this.messageRepo.deleteMessage(input);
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

  private async assertUsersExist(userIds: string[]): Promise<void> {
    const existingUsers = await this.userRepo.findExistingIds(userIds);
    const missing = userIds.filter((id) => !existingUsers.has(id));
    if (missing.length > 0) {
      throw new NotFoundError(`User(s) not found: ${missing.join(', ')}`);
    }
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

  private async assertGroupMembership(chatId: string, userId: string): Promise<ChatWithMembers> {
    const chat = await this.chatRepo.findById(chatId);
    if (!chat) {
      throw new NotFoundError(`Chat '${chatId}' not found`);
    }
    if (chat.type !== 'group') {
      throw new BadRequestError('Group management operations are only allowed on group chats');
    }
    if (!chat.memberIds.includes(userId)) {
      throw new ForbiddenError(`User '${userId}' is not a member of chat '${chatId}'`);
    }
    return chat;
  }

  private async assertGroupAdmin(
    chatId: string,
    userId: string,
    message: string,
  ): Promise<ChatWithMembers> {
    const chat = await this.assertGroupMembership(chatId, userId);
    if (!chat.adminIds.includes(userId)) {
      throw new ForbiddenError(message);
    }
    return chat;
  }
}

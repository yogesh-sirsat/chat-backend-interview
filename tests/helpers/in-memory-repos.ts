import crypto from 'node:crypto';
import { ConflictError, NotFoundError } from '../../src/errors/app-error';
import { buildDirectPairKey, type IChatRepository } from '../../src/repositories/chat.repository';
import type {
  GetMessagesInput,
  IMessageRepository,
  MarkMessageReadInput,
  SendMessageInput,
  UpdateLastSeenInput,
} from '../../src/repositories/firestore-chat.repository';
import type { CreateUserInput, IUserRepository } from '../../src/repositories/user.repository';
import type {
  ChatMessage,
  ChatWithMembers,
  CreateDirectChatResult,
  LastSeenRecord,
  MessagePage,
  ReadReceipt,
  User,
} from '../../src/types/chat.types';

export class InMemoryUserRepository implements IUserRepository {
  private readonly users = new Map<string, User>();

  async create(input: CreateUserInput): Promise<User> {
    for (const existing of this.users.values()) {
      if (existing.username === input.username) {
        throw new ConflictError(`Username '${input.username}' is already taken`);
      }
    }
    const user: User = {
      id: crypto.randomUUID(),
      username: input.username,
      displayName: input.displayName,
      createdAt: new Date().toISOString(),
    };
    this.users.set(user.id, user);
    return user;
  }

  async findById(userId: string): Promise<User | null> {
    return this.users.get(userId) ?? null;
  }

  async findExistingIds(userIds: string[]): Promise<Set<string>> {
    const found = new Set<string>();
    for (const id of userIds) {
      if (this.users.has(id)) {
        found.add(id);
      }
    }
    return found;
  }
}

export class InMemoryChatRepository implements IChatRepository {
  private readonly chats = new Map<string, ChatWithMembers>();
  private readonly directKeyToChatId = new Map<string, string>();
  private clockTick = 1_700_000_000_000;

  async findOrCreateDirectChat(userA: string, userB: string): Promise<CreateDirectChatResult> {
    const [first, second, key] = buildDirectPairKey(userA, userB);
    const existingId = this.directKeyToChatId.get(key);
    if (existingId) {
      const existing = this.chats.get(existingId);
      if (existing) {
        return { created: false, chat: { ...existing, memberIds: [...existing.memberIds] } };
      }
    }

    this.clockTick += 1;
    const chat: ChatWithMembers = {
      id: crypto.randomUUID(),
      type: 'direct',
      memberIds: [first, second],
      createdAt: new Date(this.clockTick).toISOString(),
    };
    this.chats.set(chat.id, chat);
    this.directKeyToChatId.set(key, chat.id);
    return { created: true, chat: { ...chat, memberIds: [...chat.memberIds] } };
  }

  async exists(chatId: string): Promise<boolean> {
    return this.chats.has(chatId);
  }

  async isMember(chatId: string, userId: string): Promise<boolean> {
    const chat = this.chats.get(chatId);
    return chat ? chat.memberIds.includes(userId) : false;
  }

  async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const result: ChatWithMembers[] = [];
    for (const chat of this.chats.values()) {
      if (chat.memberIds.includes(userId)) {
        result.push({ ...chat, memberIds: [...chat.memberIds] });
      }
    }
    return result.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
}

interface StoredMessage extends ChatMessage {
  orderSeq: number;
}

interface StoredLastSeen extends LastSeenRecord {
  messageSeq: number;
}

export class InMemoryMessageRepository implements IMessageRepository {
  private readonly messagesByChat = new Map<string, StoredMessage[]>();
  private readonly lastSeenByChat = new Map<string, Map<string, StoredLastSeen>>();
  private seq = 0;

  async sendMessage(input: SendMessageInput): Promise<ChatMessage> {
    this.seq += 1;
    const createdAt = new Date(1_700_000_000_000 + this.seq * 1000).toISOString();
    const stored: StoredMessage = {
      id: crypto.randomUUID(),
      chatId: input.chatId,
      senderId: input.senderId,
      content: input.content,
      createdAt,
      readBy: {},
      orderSeq: this.seq,
    };

    const list = this.messagesByChat.get(input.chatId) ?? [];
    list.push(stored);
    this.messagesByChat.set(input.chatId, list);
    return this.cloneMessage(stored);
  }

  async getMessages(input: GetMessagesInput): Promise<MessagePage> {
    const list = [...(this.messagesByChat.get(input.chatId) ?? [])].sort(
      (a, b) => a.orderSeq - b.orderSeq,
    );

    if (input.after) {
      const idx = list.findIndex((m) => m.id === input.after);
      if (idx === -1) {
        throw new NotFoundError(`Cursor message '${input.after}' not found in chat '${input.chatId}'`);
      }
      const slice = list.slice(idx + 1, idx + 1 + input.limit);
      const hasMore = idx + 1 + input.limit < list.length;
      const messages = slice.map((m) => this.cloneMessage(m));
      return {
        messages,
        pagination: {
          limit: input.limit,
          hasMore,
          nextBeforeCursor: messages[0]?.id ?? null,
          nextAfterCursor: hasMore ? (messages[messages.length - 1]?.id ?? null) : null,
        },
      };
    }

    let endExclusive = list.length;
    if (input.before) {
      const idx = list.findIndex((m) => m.id === input.before);
      if (idx === -1) {
        throw new NotFoundError(`Cursor message '${input.before}' not found in chat '${input.chatId}'`);
      }
      endExclusive = idx;
    }

    const start = Math.max(0, endExclusive - input.limit);
    const hasMore = start > 0;
    const messages = list.slice(start, endExclusive).map((m) => this.cloneMessage(m));

    return {
      messages,
      pagination: {
        limit: input.limit,
        hasMore,
        nextBeforeCursor: hasMore ? (messages[0]?.id ?? null) : null,
        nextAfterCursor: messages[messages.length - 1]?.id ?? null,
      },
    };
  }

  async markMessageRead(input: MarkMessageReadInput): Promise<ReadReceipt> {
    const list = this.messagesByChat.get(input.chatId) ?? [];
    const msg = list.find((m) => m.id === input.messageId);
    if (!msg) {
      throw new NotFoundError(`Message '${input.messageId}' not found in chat '${input.chatId}'`);
    }

    const existing = msg.readBy[input.userId];
    if (existing) {
      return {
        chatId: input.chatId,
        messageId: input.messageId,
        userId: input.userId,
        readAt: existing,
      };
    }

    this.seq += 1;
    const readAt = new Date(1_700_000_000_000 + this.seq * 1000).toISOString();
    msg.readBy[input.userId] = readAt;
    return {
      chatId: input.chatId,
      messageId: input.messageId,
      userId: input.userId,
      readAt,
    };
  }

  async updateLastSeen(input: UpdateLastSeenInput): Promise<LastSeenRecord> {
    const list = this.messagesByChat.get(input.chatId) ?? [];
    const msg = list.find((m) => m.id === input.messageId);
    if (!msg) {
      throw new NotFoundError(`Message '${input.messageId}' not found in chat '${input.chatId}'`);
    }

    let chatMap = this.lastSeenByChat.get(input.chatId);
    if (!chatMap) {
      chatMap = new Map();
      this.lastSeenByChat.set(input.chatId, chatMap);
    }

    const existing = chatMap.get(input.userId);
    if (
      existing &&
      (existing.lastSeenMessageId === input.messageId || existing.messageSeq > msg.orderSeq)
    ) {
      return {
        chatId: existing.chatId,
        userId: existing.userId,
        lastSeenMessageId: existing.lastSeenMessageId,
        updatedAt: existing.updatedAt,
      };
    }

    this.seq += 1;
    const record: StoredLastSeen = {
      chatId: input.chatId,
      userId: input.userId,
      lastSeenMessageId: input.messageId,
      updatedAt: new Date(1_700_000_000_000 + this.seq * 1000).toISOString(),
      messageSeq: msg.orderSeq,
    };
    chatMap.set(input.userId, record);

    return {
      chatId: record.chatId,
      userId: record.userId,
      lastSeenMessageId: record.lastSeenMessageId,
      updatedAt: record.updatedAt,
    };
  }

  private cloneMessage(m: StoredMessage): ChatMessage {
    return {
      id: m.id,
      chatId: m.chatId,
      senderId: m.senderId,
      content: m.content,
      createdAt: m.createdAt,
      readBy: { ...m.readBy },
    };
  }
}

export type ChatType = 'direct' | 'group';
export type ChatMemberRole = 'admin' | 'member';

export interface User {
  id: string;
  username: string;
  displayName: string;
  createdAt: string;
}

export interface ChatWithMembers {
  id: string;
  type: ChatType;
  name: string | null;
  memberIds: string[];
  adminIds: string[];
  createdAt: string;
}

export interface CreateDirectChatResult {
  chat: ChatWithMembers;
  created: boolean;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  senderId: string;
  content: string;
  createdAt: string;
  editedAt: string | null;
  deletedAt: string | null;
  readBy: Record<string, string>;
}

export interface MessagePage {
  messages: ChatMessage[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextBeforeCursor: string | null;
    nextAfterCursor: string | null;
  };
}

export interface ReadReceipt {
  chatId: string;
  messageId: string;
  userId: string;
  readAt: string;
}

export interface LastSeenRecord {
  chatId: string;
  userId: string;
  lastSeenMessageId: string;
  updatedAt: string;
}

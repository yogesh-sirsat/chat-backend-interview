import {
  FieldPath,
  FieldValue,
  type DocumentData,
  type Firestore,
  type QueryDocumentSnapshot,
  type Timestamp,
} from 'firebase-admin/firestore';
import { BadRequestError, ForbiddenError, NotFoundError } from '../errors/app-error';
import type { ChatMessage, LastSeenRecord, MessagePage, ReadReceipt } from '../types/chat.types';

export interface SendMessageInput {
  chatId: string;
  senderId: string;
  content: string;
}

export interface EditMessageInput {
  chatId: string;
  messageId: string;
  userId: string;
  content: string;
}

export interface DeleteMessageInput {
  chatId: string;
  messageId: string;
  userId: string;
}

export interface GetMessagesInput {
  chatId: string;
  limit: number;
  before?: string;
  after?: string;
}

export interface MarkMessageReadInput {
  chatId: string;
  messageId: string;
  userId: string;
}

export interface UpdateLastSeenInput {
  chatId: string;
  userId: string;
  messageId: string;
}

export interface IMessageRepository {
  sendMessage(input: SendMessageInput): Promise<ChatMessage>;
  editMessage(input: EditMessageInput): Promise<ChatMessage>;
  deleteMessage(input: DeleteMessageInput): Promise<ChatMessage>;
  getMessages(input: GetMessagesInput): Promise<MessagePage>;
  markMessageRead(input: MarkMessageReadInput): Promise<ReadReceipt>;
  updateLastSeen(input: UpdateLastSeenInput): Promise<LastSeenRecord>;
}

interface FirestoreMessageDoc {
  chatId: string;
  senderId: string;
  content: string;
  createdAt?: Timestamp;
  editedAt?: Timestamp | null;
  deletedAt?: Timestamp | null;
  readBy?: Record<string, Timestamp>;
}

interface FirestoreLastSeenDoc {
  chatId: string;
  userId: string;
  lastSeenMessageId: string;
  lastSeenMessageCreatedAt?: Timestamp;
  updatedAt?: Timestamp;
}

function toIsoString(ts?: Timestamp | null): string {
  return ts ? ts.toDate().toISOString() : new Date().toISOString();
}

function toNullableIsoString(ts?: Timestamp | null): string | null {
  return ts && typeof ts.toDate === 'function' ? ts.toDate().toISOString() : null;
}

function mapMessageDoc(
  doc: QueryDocumentSnapshot<DocumentData> | FirebaseFirestore.DocumentSnapshot<DocumentData>,
): ChatMessage {
  const data = doc.data() as FirestoreMessageDoc | undefined;
  if (!data) {
    throw new Error(`Missing message data for document ${doc.id}`);
  }

  const readBy: Record<string, string> = {};
  if (data.readBy) {
    for (const [uid, ts] of Object.entries(data.readBy)) {
      if (ts && typeof ts.toDate === 'function') {
        readBy[uid] = ts.toDate().toISOString();
      }
    }
  }

  return {
    id: doc.id,
    chatId: data.chatId,
    senderId: data.senderId,
    content: data.content,
    createdAt: toIsoString(data.createdAt),
    editedAt: toNullableIsoString(data.editedAt),
    deletedAt: toNullableIsoString(data.deletedAt),
    readBy,
  };
}

export class FirestoreChatRepository implements IMessageRepository {
  constructor(private readonly db: Firestore) {}

  private messagesCollection(chatId: string) {
    return this.db.collection('chats').doc(chatId).collection('messages');
  }

  private lastSeenCollection(chatId: string) {
    return this.db.collection('chats').doc(chatId).collection('lastSeen');
  }

  async sendMessage(input: SendMessageInput): Promise<ChatMessage> {
    const msgRef = this.messagesCollection(input.chatId).doc();
    await msgRef.set({
      chatId: input.chatId,
      senderId: input.senderId,
      content: input.content,
      createdAt: FieldValue.serverTimestamp(),
      editedAt: null,
      deletedAt: null,
      readBy: {},
    });

    const snap = await msgRef.get();
    return mapMessageDoc(snap);
  }

  async editMessage(input: EditMessageInput): Promise<ChatMessage> {
    const msgRef = this.messagesCollection(input.chatId).doc(input.messageId);

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(msgRef);
      if (!snap.exists) {
        throw new NotFoundError(`Message '${input.messageId}' not found in chat '${input.chatId}'`);
      }

      const data = snap.data() as FirestoreMessageDoc | undefined;
      if (!data || data.senderId !== input.userId) {
        throw new ForbiddenError('Only the sender can edit this message');
      }
      if (data.deletedAt) {
        throw new BadRequestError('Cannot edit a deleted message');
      }

      tx.update(msgRef, {
        content: input.content,
        editedAt: FieldValue.serverTimestamp(),
      });
    });

    const updatedSnap = await msgRef.get();
    return mapMessageDoc(updatedSnap);
  }

  async deleteMessage(input: DeleteMessageInput): Promise<ChatMessage> {
    const msgRef = this.messagesCollection(input.chatId).doc(input.messageId);
    let alreadyDeleted: ChatMessage | null = null;

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(msgRef);
      if (!snap.exists) {
        throw new NotFoundError(`Message '${input.messageId}' not found in chat '${input.chatId}'`);
      }

      const data = snap.data() as FirestoreMessageDoc | undefined;
      if (!data || data.senderId !== input.userId) {
        throw new ForbiddenError('Only the sender can delete this message');
      }
      if (data.deletedAt) {
        alreadyDeleted = mapMessageDoc(snap);
        return;
      }

      tx.update(msgRef, {
        content: '',
        deletedAt: FieldValue.serverTimestamp(),
      });
    });

    if (alreadyDeleted !== null) {
      return alreadyDeleted;
    }

    const updatedSnap = await msgRef.get();
    return mapMessageDoc(updatedSnap);
  }

  async getMessages(input: GetMessagesInput): Promise<MessagePage> {
    const col = this.messagesCollection(input.chatId);

    if (input.after) {
      const cursorSnap = await col.doc(input.after).get();
      if (!cursorSnap.exists) {
        throw new NotFoundError(`Cursor message '${input.after}' not found in chat '${input.chatId}'`);
      }

      const snap = await col
        .orderBy('createdAt', 'asc')
        .startAfter(cursorSnap)
        .limit(input.limit + 1)
        .get();

      const hasMore = snap.docs.length > input.limit;
      const pageDocs = hasMore ? snap.docs.slice(0, input.limit) : snap.docs;
      const messages = pageDocs.map(mapMessageDoc);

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

    let query = col.orderBy('createdAt', 'desc');
    if (input.before) {
      const cursorSnap = await col.doc(input.before).get();
      if (!cursorSnap.exists) {
        throw new NotFoundError(`Cursor message '${input.before}' not found in chat '${input.chatId}'`);
      }
      query = query.startAfter(cursorSnap);
    }

    const snap = await query.limit(input.limit + 1).get();
    const hasMore = snap.docs.length > input.limit;
    const descDocs = hasMore ? snap.docs.slice(0, input.limit) : snap.docs;
    // Reverse descending page so returned messages are always in chronological order (oldest -> newest).
    const messages = descDocs.reverse().map(mapMessageDoc);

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
    const msgRef = this.messagesCollection(input.chatId).doc(input.messageId);
    let existingReadAt: string | null = null;

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(msgRef);
      if (!snap.exists) {
        throw new NotFoundError(`Message '${input.messageId}' not found in chat '${input.chatId}'`);
      }

      const data = snap.data() as FirestoreMessageDoc | undefined;
      const existingTs = data?.readBy?.[input.userId];
      if (existingTs && typeof existingTs.toDate === 'function') {
        existingReadAt = existingTs.toDate().toISOString();
        return;
      }

      tx.update(msgRef, new FieldPath('readBy', input.userId), FieldValue.serverTimestamp());
    });

    if (existingReadAt !== null) {
      return {
        chatId: input.chatId,
        messageId: input.messageId,
        userId: input.userId,
        readAt: existingReadAt,
      };
    }

    const updatedSnap = await msgRef.get();
    const updatedData = updatedSnap.data() as FirestoreMessageDoc | undefined;
    const readTs = updatedData?.readBy?.[input.userId];

    return {
      chatId: input.chatId,
      messageId: input.messageId,
      userId: input.userId,
      readAt: toIsoString(readTs),
    };
  }

  async updateLastSeen(input: UpdateLastSeenInput): Promise<LastSeenRecord> {
    const msgRef = this.messagesCollection(input.chatId).doc(input.messageId);
    const lastSeenRef = this.lastSeenCollection(input.chatId).doc(input.userId);
    let keptExisting: LastSeenRecord | null = null;

    await this.db.runTransaction(async (tx) => {
      const [msgSnap, lastSeenSnap] = await Promise.all([
        tx.get(msgRef),
        tx.get(lastSeenRef),
      ]);

      if (!msgSnap.exists) {
        throw new NotFoundError(`Message '${input.messageId}' not found in chat '${input.chatId}'`);
      }

      const msgData = msgSnap.data() as FirestoreMessageDoc | undefined;
      const targetCreatedAt = msgData?.createdAt;

      if (lastSeenSnap.exists) {
        const existing = lastSeenSnap.data() as FirestoreLastSeenDoc | undefined;
        if (existing) {
          const sameMessage = existing.lastSeenMessageId === input.messageId;
          const existingIsNewer =
            existing.lastSeenMessageCreatedAt &&
            targetCreatedAt &&
            existing.lastSeenMessageCreatedAt.toMillis() > targetCreatedAt.toMillis();

          if (sameMessage || existingIsNewer) {
            keptExisting = {
              chatId: input.chatId,
              userId: input.userId,
              lastSeenMessageId: existing.lastSeenMessageId,
              updatedAt: toIsoString(existing.updatedAt),
            };
            return;
          }
        }
      }

      tx.set(lastSeenRef, {
        chatId: input.chatId,
        userId: input.userId,
        lastSeenMessageId: input.messageId,
        ...(targetCreatedAt ? { lastSeenMessageCreatedAt: targetCreatedAt } : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    if (keptExisting !== null) {
      return keptExisting;
    }

    const updatedSnap = await lastSeenRef.get();
    const updatedData = updatedSnap.data() as FirestoreLastSeenDoc | undefined;

    return {
      chatId: input.chatId,
      userId: input.userId,
      lastSeenMessageId: updatedData?.lastSeenMessageId ?? input.messageId,
      updatedAt: toIsoString(updatedData?.updatedAt),
    };
  }
}

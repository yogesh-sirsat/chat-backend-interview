import crypto from 'node:crypto';
import request from 'supertest';
import { beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { buildDirectPairKey } from '../src/repositories/chat.repository';
import {
  InMemoryChatRepository,
  InMemoryMessageRepository,
  InMemoryUserRepository,
} from './helpers/in-memory-repos';

describe('Chat Backend API', () => {
  let app: ReturnType<typeof createApp>;
  let aliceId: string;
  let bobId: string;
  let charlieId: string;

  beforeEach(async () => {
    app = createApp({
      userRepository: new InMemoryUserRepository(),
      chatRepository: new InMemoryChatRepository(),
      messageRepository: new InMemoryMessageRepository(),
    });

    const aliceRes = await request(app)
      .post('/users')
      .send({ username: 'alice', displayName: 'Alice' })
      .expect(201);
    const bobRes = await request(app)
      .post('/users')
      .send({ username: 'bob', displayName: 'Bob' })
      .expect(201);
    const charlieRes = await request(app)
      .post('/users')
      .send({ username: 'charlie', displayName: 'Charlie' })
      .expect(201);

    aliceId = aliceRes.body.user.id;
    bobId = bobRes.body.user.id;
    charlieId = charlieRes.body.user.id;
  });

  it('responds to GET /health', async () => {
    const res = await request(app).get('/health').expect(200);
    expect(res.body).toEqual({ status: 'ok' });
  });

  describe('POST /chat/create', () => {
    it('builds canonical direct pair keys independent of user order', () => {
      expect(buildDirectPairKey(aliceId, bobId)).toEqual(buildDirectPairKey(bobId, aliceId));
    });

    it('creates a 1:1 chat and returns the existing chat regardless of user order', async () => {
      const first = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, bobId] })
        .expect(201);

      expect(first.body.created).toBe(true);
      expect(first.body.chat.type).toBe('direct');
      expect(first.body.chat.memberIds).toHaveLength(2);
      expect(first.body.chat.memberIds).toEqual(expect.arrayContaining([aliceId, bobId]));

      const second = await request(app)
        .post('/chat/create')
        .send({ userIds: [bobId, aliceId] })
        .expect(200);

      expect(second.body.created).toBe(false);
      expect(second.body.chat.id).toBe(first.body.chat.id);
    });

    it('rejects creating a chat with the same user twice', async () => {
      const res = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, aliceId] })
        .expect(400);

      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 404 when a user does not exist', async () => {
      const missingId = crypto.randomUUID();
      const res = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, missingId] })
        .expect(404);

      expect(res.body.error.code).toBe('NOT_FOUND');
    });
  });

  describe('POST /chat/:chatId/message/send & GET /chat/:chatId/messages', () => {
    let chatId: string;

    beforeEach(async () => {
      const chatRes = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, bobId] })
        .expect(201);
      chatId = chatRes.body.chat.id;
    });

    it('sends messages with server-generated timestamps and fetches in chronological order with pagination', async () => {
      const sentIds: string[] = [];
      for (const text of ['msg-1', 'msg-2', 'msg-3', 'msg-4', 'msg-5']) {
        const res = await request(app)
          .post(`/chat/${chatId}/message/send`)
          .send({ senderId: aliceId, content: `  ${text}  ` })
          .expect(201);
        expect(res.body.message.content).toBe(text);
        expect(res.body.message.createdAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
        sentIds.push(res.body.message.id);
      }

      // Page 1 (latest 2 messages, ordered oldest -> newest)
      const page1 = await request(app)
        .get(`/chat/${chatId}/messages?limit=2`)
        .expect(200);

      expect(page1.body.messages.map((m: { content: string }) => m.content)).toEqual([
        'msg-4',
        'msg-5',
      ]);
      expect(page1.body.pagination.hasMore).toBe(true);
      expect(page1.body.pagination.nextBeforeCursor).toBe(sentIds[3]);

      // Page 2 (older 2 messages before msg-4)
      const page2 = await request(app)
        .get(`/chat/${chatId}/messages?limit=2&before=${page1.body.pagination.nextBeforeCursor}`)
        .expect(200);

      expect(page2.body.messages.map((m: { content: string }) => m.content)).toEqual([
        'msg-2',
        'msg-3',
      ]);
      expect(page2.body.pagination.hasMore).toBe(true);

      // Page 3 (oldest remaining message)
      const page3 = await request(app)
        .get(`/chat/${chatId}/messages?limit=2&before=${page2.body.pagination.nextBeforeCursor}`)
        .expect(200);

      expect(page3.body.messages.map((m: { content: string }) => m.content)).toEqual(['msg-1']);
      expect(page3.body.pagination.hasMore).toBe(false);
      expect(page3.body.pagination.nextBeforeCursor).toBeNull();

      // Forward pagination from msg-2 using after cursor
      const forward = await request(app)
        .get(`/chat/${chatId}/messages?limit=2&after=${sentIds[1]}`)
        .expect(200);
      expect(forward.body.messages.map((m: { content: string }) => m.content)).toEqual([
        'msg-3',
        'msg-4',
      ]);
      expect(forward.body.pagination.hasMore).toBe(true);
      expect(forward.body.pagination.nextAfterCursor).toBe(sentIds[3]);
    });

    it('rejects non-members from sending or reading with userId/x-user-id', async () => {
      await request(app)
        .post(`/chat/${chatId}/message/send`)
        .send({ senderId: charlieId, content: 'intruder' })
        .expect(403);

      await request(app)
        .get(`/chat/${chatId}/messages?userId=${charlieId}`)
        .expect(403);

      await request(app)
        .get(`/chat/${chatId}/messages`)
        .set('x-user-id', 'not-a-uuid')
        .expect(400);
    });

    it('rejects empty content and conflicting cursors', async () => {
      await request(app)
        .post(`/chat/${chatId}/message/send`)
        .send({ senderId: aliceId, content: '   ' })
        .expect(400);

      await request(app)
        .get(`/chat/${chatId}/messages?before=a&after=b`)
        .expect(400);
    });
  });

  describe('POST /chat/:chatId/message/:messageId/read & POST /chat/:chatId/lastseen', () => {
    let chatId: string;
    let msg1Id: string;
    let msg2Id: string;

    beforeEach(async () => {
      const chatRes = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, bobId] })
        .expect(201);
      chatId = chatRes.body.chat.id;

      const m1 = await request(app)
        .post(`/chat/${chatId}/message/send`)
        .send({ senderId: aliceId, content: 'hello' })
        .expect(201);
      const m2 = await request(app)
        .post(`/chat/${chatId}/message/send`)
        .send({ senderId: aliceId, content: 'world' })
        .expect(201);

      msg1Id = m1.body.message.id;
      msg2Id = m2.body.message.id;
    });

    it('marks a message as read idempotently and reflects readBy in fetched messages', async () => {
      const firstRead = await request(app)
        .post(`/chat/${chatId}/message/${msg1Id}/read`)
        .send({ userId: bobId })
        .expect(200);

      const secondRead = await request(app)
        .post(`/chat/${chatId}/message/${msg1Id}/read`)
        .send({ userId: bobId })
        .expect(200);

      expect(secondRead.body.receipt.readAt).toBe(firstRead.body.receipt.readAt);

      const messagesRes = await request(app)
        .get(`/chat/${chatId}/messages?limit=10`)
        .expect(200);
      const msg1 = messagesRes.body.messages.find((m: { id: string }) => m.id === msg1Id);
      expect(msg1.readBy[bobId]).toBe(firstRead.body.receipt.readAt);
    });

    it('rejects read receipts from non-members or for unknown messages', async () => {
      await request(app)
        .post(`/chat/${chatId}/message/${msg1Id}/read`)
        .send({ userId: charlieId })
        .expect(403);

      await request(app)
        .post(`/chat/${chatId}/message/nonexistent/read`)
        .send({ userId: bobId })
        .expect(404);
    });

    it('updates last-seen message without regressing backwards', async () => {
      const ls2 = await request(app)
        .post(`/chat/${chatId}/lastseen`)
        .send({ userId: bobId, messageId: msg2Id })
        .expect(200);

      expect(ls2.body.lastSeen.lastSeenMessageId).toBe(msg2Id);

      // Attempting to set last-seen to an older message keeps the newer one
      const ls1 = await request(app)
        .post(`/chat/${chatId}/lastseen`)
        .send({ userId: bobId, messageId: msg1Id })
        .expect(200);

      expect(ls1.body.lastSeen.lastSeenMessageId).toBe(msg2Id);
      expect(ls1.body.lastSeen.updatedAt).toBe(ls2.body.lastSeen.updatedAt);
    });

    it('rejects last-seen for non-members or missing messages', async () => {
      await request(app)
        .post(`/chat/${chatId}/lastseen`)
        .send({ userId: charlieId, messageId: msg1Id })
        .expect(403);

      await request(app)
        .post(`/chat/${chatId}/lastseen`)
        .send({ userId: bobId, messageId: 'missing-msg' })
        .expect(404);
    });
  });

  describe('GET /user/:userId/chats', () => {
    it('lists a user chats with memberIds', async () => {
      const chatAB = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, bobId] })
        .expect(201);
      const chatAC = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, charlieId] })
        .expect(201);

      const aliceChats = await request(app).get(`/user/${aliceId}/chats`).expect(200);
      expect(aliceChats.body.userId).toBe(aliceId);
      expect(aliceChats.body.chats).toHaveLength(2);
      expect(aliceChats.body.chats.map((c: { id: string }) => c.id)).toEqual([
        chatAC.body.chat.id,
        chatAB.body.chat.id,
      ]);

      const bobChats = await request(app).get(`/user/${bobId}/chats`).expect(200);
      expect(bobChats.body.chats).toHaveLength(1);
      expect(bobChats.body.chats[0].memberIds).toEqual(
        expect.arrayContaining([aliceId, bobId]),
      );
    });

    it('returns 404 for an unknown user', async () => {
      await request(app).get(`/user/${crypto.randomUUID()}/chats`).expect(404);
    });
  });

  describe('General error handling', () => {
    it('returns 404 for unknown routes and 400 for malformed JSON', async () => {
      await request(app).get('/does-not-exist').expect(404);

      const badJson = await request(app)
        .post('/chat/create')
        .set('Content-Type', 'application/json')
        .send('{invalid json')
        .expect(400);

      expect(badJson.body.error.code).toBe('INVALID_JSON');
    });
  });

  describe('Group chats', () => {
    it('assigns admin to creator, enforces admin-only management, allows self-leave, and lists in user chats', async () => {
      const groupRes = await request(app)
        .post('/chat/group/create')
        .send({ name: 'Engineering', userIds: [aliceId, bobId] })
        .expect(201);

      const groupId = groupRes.body.chat.id;
      expect(groupRes.body.chat.type).toBe('group');
      expect(groupRes.body.chat.name).toBe('Engineering');
      expect(groupRes.body.chat.memberIds).toEqual(expect.arrayContaining([aliceId, bobId]));
      expect(groupRes.body.chat.adminIds).toEqual([aliceId]);

      // Non-admin member Bob cannot rename or add members
      await request(app)
        .patch(`/chat/${groupId}`)
        .send({ userId: bobId, name: 'Bob Renamed' })
        .expect(403);

      await request(app)
        .post(`/chat/${groupId}/members`)
        .send({ userId: bobId, memberIds: [charlieId] })
        .expect(403);

      // Admin Alice can rename group
      const renamed = await request(app)
        .patch(`/chat/${groupId}`)
        .send({ userId: aliceId, name: 'Platform Eng' })
        .expect(200);
      expect(renamed.body.chat.name).toBe('Platform Eng');

      // Admin Alice can add Charlie
      const added = await request(app)
        .post(`/chat/${groupId}/members`)
        .send({ userId: aliceId, memberIds: [charlieId] })
        .expect(200);
      expect(added.body.chat.memberIds).toEqual(
        expect.arrayContaining([aliceId, bobId, charlieId]),
      );

      // Charlie can send a message
      await request(app)
        .post(`/chat/${groupId}/message/send`)
        .send({ senderId: charlieId, content: 'Hi team!' })
        .expect(201);

      // Non-admin Bob cannot kick Charlie, but Bob can leave on his own
      await request(app)
        .delete(`/chat/${groupId}/members/${charlieId}`)
        .send({ userId: bobId })
        .expect(403);

      const bobLeft = await request(app)
        .delete(`/chat/${groupId}/members/${bobId}`)
        .send({ userId: bobId })
        .expect(200);
      expect(bobLeft.body.chat.memberIds).not.toContain(bobId);

      // Admin Alice can remove Charlie
      const removed = await request(app)
        .delete(`/chat/${groupId}/members/${charlieId}`)
        .send({ userId: aliceId })
        .expect(200);
      expect(removed.body.chat.memberIds).not.toContain(charlieId);

      // Listed in Alice's chats with name and adminIds
      const aliceChats = await request(app).get(`/user/${aliceId}/chats`).expect(200);
      expect(aliceChats.body.chats[0].name).toBe('Platform Eng');
      expect(aliceChats.body.chats[0].adminIds).toEqual([aliceId]);
    });

    it('rejects group operations on direct chats and requires >= 2 distinct members', async () => {
      await request(app)
        .post('/chat/group/create')
        .send({ name: 'Solo', userIds: [aliceId, aliceId] })
        .expect(400);

      const direct = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, bobId] })
        .expect(201);

      await request(app)
        .patch(`/chat/${direct.body.chat.id}`)
        .send({ userId: aliceId, name: 'Not a group' })
        .expect(400);
    });
  });

  describe('Message edit & delete', () => {
    let chatId: string;
    let msgId: string;

    beforeEach(async () => {
      const chatRes = await request(app)
        .post('/chat/create')
        .send({ userIds: [aliceId, bobId] })
        .expect(201);
      chatId = chatRes.body.chat.id;

      const msgRes = await request(app)
        .post(`/chat/${chatId}/message/send`)
        .send({ senderId: aliceId, content: 'original text' })
        .expect(201);
      msgId = msgRes.body.message.id;
    });

    it('allows sender to edit their own message with editedAt timestamp', async () => {
      const edited = await request(app)
        .patch(`/chat/${chatId}/message/${msgId}`)
        .send({ userId: aliceId, content: '  updated text  ' })
        .expect(200);

      expect(edited.body.message.content).toBe('updated text');
      expect(edited.body.message.editedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      expect(edited.body.message.deletedAt).toBeNull();
    });

    it('prevents other users from editing or deleting someone else message', async () => {
      await request(app)
        .patch(`/chat/${chatId}/message/${msgId}`)
        .send({ userId: bobId, content: 'tampered' })
        .expect(403);

      await request(app)
        .delete(`/chat/${chatId}/message/${msgId}`)
        .send({ userId: bobId })
        .expect(403);
    });

    it('soft-deletes sender message idempotently and prevents editing deleted messages', async () => {
      const deleted = await request(app)
        .delete(`/chat/${chatId}/message/${msgId}`)
        .send({ userId: aliceId })
        .expect(200);

      expect(deleted.body.message.content).toBe('');
      expect(deleted.body.message.deletedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

      // Idempotent delete keeps original deletedAt
      const deletedAgain = await request(app)
        .delete(`/chat/${chatId}/message/${msgId}?userId=${aliceId}`)
        .expect(200);
      expect(deletedAgain.body.message.deletedAt).toBe(deleted.body.message.deletedAt);

      // Cannot edit a deleted message
      await request(app)
        .patch(`/chat/${chatId}/message/${msgId}`)
        .send({ userId: aliceId, content: 'too late' })
        .expect(400);
    });
  });
});

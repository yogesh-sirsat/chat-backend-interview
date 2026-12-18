import type { Pool } from 'pg';
import type { ChatType, ChatWithMembers, CreateDirectChatResult } from '../types/chat.types';

export interface CreateGroupChatInput {
  name: string;
  creatorId: string;
  memberIds: string[];
}

export interface IChatRepository {
  findOrCreateDirectChat(userA: string, userB: string): Promise<CreateDirectChatResult>;
  createGroupChat(input: CreateGroupChatInput): Promise<ChatWithMembers>;
  findById(chatId: string): Promise<ChatWithMembers | null>;
  updateGroupName(chatId: string, name: string): Promise<ChatWithMembers | null>;
  addMembers(chatId: string, memberIds: string[]): Promise<ChatWithMembers | null>;
  removeMember(chatId: string, memberId: string): Promise<{ removed: boolean; chat: ChatWithMembers } | null>;
  exists(chatId: string): Promise<boolean>;
  isMember(chatId: string, userId: string): Promise<boolean>;
  listUserChats(userId: string): Promise<ChatWithMembers[]>;
}

interface ChatRow {
  id: string;
  type: ChatType;
  name: string | null;
  created_at: Date;
  member_ids: string[];
  admin_ids: string[];
}

function mapChatRow(row: ChatRow): ChatWithMembers {
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    memberIds: row.member_ids ?? [],
    adminIds: row.admin_ids ?? [],
    createdAt: row.created_at.toISOString(),
  };
}

export function buildDirectPairKey(userA: string, userB: string): [string, string, string] {
  const [first, second] = userA < userB ? [userA, userB] : [userB, userA];
  return [first, second, `${first}:${second}`];
}

export class PostgresChatRepository implements IChatRepository {
  constructor(private readonly pool: Pool) {}

  async findOrCreateDirectChat(userA: string, userB: string): Promise<CreateDirectChatResult> {
    const [first, second, directPairKey] = buildDirectPairKey(userA, userB);
    const client = await this.pool.connect();

    try {
      await client.query('BEGIN');

      const inserted = await client.query<{ id: string; type: ChatType; name: string | null; created_at: Date }>(
        `INSERT INTO chats (type, direct_pair_key)
         VALUES ('direct', $1)
         ON CONFLICT (direct_pair_key) DO NOTHING
         RETURNING id, type, name, created_at`,
        [directPairKey],
      );

      const newChat = inserted.rows[0];
      if (newChat) {
        await client.query(
          `INSERT INTO chat_members (chat_id, user_id, role)
           VALUES ($1, $2, 'member'), ($1, $3, 'member')`,
          [newChat.id, first, second],
        );

        await client.query('COMMIT');
        return {
          created: true,
          chat: {
            id: newChat.id,
            type: newChat.type,
            name: newChat.name,
            memberIds: [first, second],
            adminIds: [],
            createdAt: newChat.created_at.toISOString(),
          },
        };
      }

      const existing = await client.query<ChatRow>(
        `SELECT
           c.id,
           c.type,
           c.name,
           c.created_at,
           COALESCE(
             ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC, cm.user_id ASC)
             FILTER (WHERE cm.user_id IS NOT NULL),
             '{}'
           ) AS member_ids,
           COALESCE(
             ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC, cm.user_id ASC)
             FILTER (WHERE cm.role = 'admin'),
             '{}'
           ) AS admin_ids
         FROM chats c
         LEFT JOIN chat_members cm ON cm.chat_id = c.id
         WHERE c.direct_pair_key = $1
         GROUP BY c.id, c.type, c.name, c.created_at`,
        [directPairKey],
      );

      await client.query('COMMIT');

      const row = existing.rows[0];
      if (!row) {
        throw new Error('Existing direct chat could not be loaded after conflict');
      }

      return {
        created: false,
        chat: mapChatRow(row),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async createGroupChat(input: CreateGroupChatInput): Promise<ChatWithMembers> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');

      const inserted = await client.query<{ id: string; type: ChatType; name: string | null; created_at: Date }>(
        `INSERT INTO chats (type, name)
         VALUES ('group', $1)
         RETURNING id, type, name, created_at`,
        [input.name],
      );

      const chat = inserted.rows[0];
      if (!chat) {
        throw new Error('Failed to create group chat');
      }

      const roles = input.memberIds.map((id) => (id === input.creatorId ? 'admin' : 'member'));
      await client.query(
        `INSERT INTO chat_members (chat_id, user_id, role)
         SELECT $1, u, r FROM unnest($2::uuid[], $3::text[]) AS t(u, r)`,
        [chat.id, input.memberIds, roles],
      );

      await client.query('COMMIT');
      return {
        id: chat.id,
        type: chat.type,
        name: chat.name,
        memberIds: [...input.memberIds],
        adminIds: [input.creatorId],
        createdAt: chat.created_at.toISOString(),
      };
    } catch (err) {
      await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
  }

  async findById(chatId: string): Promise<ChatWithMembers | null> {
    const result = await this.pool.query<ChatRow>(
      `SELECT
         c.id,
         c.type,
         c.name,
         c.created_at,
         COALESCE(
           ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC, cm.user_id ASC)
           FILTER (WHERE cm.user_id IS NOT NULL),
           '{}'
         ) AS member_ids,
         COALESCE(
           ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC, cm.user_id ASC)
           FILTER (WHERE cm.role = 'admin'),
           '{}'
         ) AS admin_ids
       FROM chats c
       LEFT JOIN chat_members cm ON cm.chat_id = c.id
       WHERE c.id = $1
       GROUP BY c.id, c.type, c.name, c.created_at`,
      [chatId],
    );
    const row = result.rows[0];
    return row ? mapChatRow(row) : null;
  }

  async updateGroupName(chatId: string, name: string): Promise<ChatWithMembers | null> {
    const result = await this.pool.query(
      `UPDATE chats SET name = $2 WHERE id = $1 AND type = 'group'`,
      [chatId, name],
    );
    if ((result.rowCount ?? 0) === 0) {
      return null;
    }
    return this.findById(chatId);
  }

  async addMembers(chatId: string, memberIds: string[]): Promise<ChatWithMembers | null> {
    await this.pool.query(
      `INSERT INTO chat_members (chat_id, user_id, role)
       SELECT $1, unnest($2::uuid[]), 'member'
       ON CONFLICT (chat_id, user_id) DO NOTHING`,
      [chatId, memberIds],
    );
    return this.findById(chatId);
  }

  async removeMember(
    chatId: string,
    memberId: string,
  ): Promise<{ removed: boolean; chat: ChatWithMembers } | null> {
    const result = await this.pool.query(
      `DELETE FROM chat_members WHERE chat_id = $1 AND user_id = $2`,
      [chatId, memberId],
    );
    const chat = await this.findById(chatId);
    if (!chat) {
      return null;
    }
    return {
      removed: (result.rowCount ?? 0) > 0,
      chat,
    };
  }

  async exists(chatId: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM chats WHERE id = $1`,
      [chatId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async isMember(chatId: string, userId: string): Promise<boolean> {
    const result = await this.pool.query(
      `SELECT 1 FROM chat_members WHERE chat_id = $1 AND user_id = $2`,
      [chatId, userId],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async listUserChats(userId: string): Promise<ChatWithMembers[]> {
    const result = await this.pool.query<ChatRow>(
      `SELECT
         c.id,
         c.type,
         c.name,
         c.created_at,
         ARRAY_AGG(cm_all.user_id ORDER BY cm_all.joined_at ASC, cm_all.user_id ASC) AS member_ids,
         COALESCE(
           ARRAY_AGG(cm_all.user_id ORDER BY cm_all.joined_at ASC, cm_all.user_id ASC)
           FILTER (WHERE cm_all.role = 'admin'),
           '{}'
         ) AS admin_ids
       FROM chats c
       INNER JOIN chat_members cm_self
         ON cm_self.chat_id = c.id AND cm_self.user_id = $1
       INNER JOIN chat_members cm_all
         ON cm_all.chat_id = c.id
       GROUP BY c.id, c.type, c.name, c.created_at
       ORDER BY c.created_at DESC`,
      [userId],
    );

    return result.rows.map(mapChatRow);
  }
}

import type { Pool } from 'pg';
import type { ChatType, ChatWithMembers, CreateDirectChatResult } from '../types/chat.types';

export interface IChatRepository {
  findOrCreateDirectChat(userA: string, userB: string): Promise<CreateDirectChatResult>;
  exists(chatId: string): Promise<boolean>;
  isMember(chatId: string, userId: string): Promise<boolean>;
  listUserChats(userId: string): Promise<ChatWithMembers[]>;
}

interface ChatRow {
  id: string;
  type: ChatType;
  created_at: Date;
  member_ids: string[];
}

function mapChatRow(row: ChatRow): ChatWithMembers {
  return {
    id: row.id,
    type: row.type,
    memberIds: row.member_ids,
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

      const inserted = await client.query<{ id: string; type: ChatType; created_at: Date }>(
        `INSERT INTO chats (type, direct_pair_key)
         VALUES ('direct', $1)
         ON CONFLICT (direct_pair_key) DO NOTHING
         RETURNING id, type, created_at`,
        [directPairKey],
      );

      const newChat = inserted.rows[0];
      if (newChat) {
        await client.query(
          `INSERT INTO chat_members (chat_id, user_id)
           VALUES ($1, $2), ($1, $3)`,
          [newChat.id, first, second],
        );

        await client.query('COMMIT');
        return {
          created: true,
          chat: {
            id: newChat.id,
            type: newChat.type,
            memberIds: [first, second],
            createdAt: newChat.created_at.toISOString(),
          },
        };
      }

      const existing = await client.query<ChatRow>(
        `SELECT
           c.id,
           c.type,
           c.created_at,
           ARRAY_AGG(cm.user_id ORDER BY cm.joined_at ASC, cm.user_id ASC) AS member_ids
         FROM chats c
         INNER JOIN chat_members cm ON cm.chat_id = c.id
         WHERE c.direct_pair_key = $1
         GROUP BY c.id, c.type, c.created_at`,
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
         c.created_at,
         ARRAY_AGG(cm_all.user_id ORDER BY cm_all.joined_at ASC, cm_all.user_id ASC) AS member_ids
       FROM chats c
       INNER JOIN chat_members cm_self
         ON cm_self.chat_id = c.id AND cm_self.user_id = $1
       INNER JOIN chat_members cm_all
         ON cm_all.chat_id = c.id
       GROUP BY c.id, c.type, c.created_at
       ORDER BY c.created_at DESC`,
      [userId],
    );

    return result.rows.map(mapChatRow);
  }
}

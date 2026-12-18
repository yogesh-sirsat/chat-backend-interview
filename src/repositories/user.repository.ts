import type { Pool } from 'pg';
import { ConflictError } from '../errors/app-error';
import type { User } from '../types/chat.types';

export interface CreateUserInput {
  username: string;
  displayName: string;
}

export interface IUserRepository {
  create(input: CreateUserInput): Promise<User>;
  findById(userId: string): Promise<User | null>;
  findExistingIds(userIds: string[]): Promise<Set<string>>;
}

interface UserRow {
  id: string;
  username: string;
  display_name: string;
  created_at: Date;
}

function mapUserRow(row: UserRow): User {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    createdAt: row.created_at.toISOString(),
  };
}

function isPgUniqueViolation(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: string }).code === '23505';
}

export class PostgresUserRepository implements IUserRepository {
  constructor(private readonly pool: Pool) {}

  async create(input: CreateUserInput): Promise<User> {
    try {
      const result = await this.pool.query<UserRow>(
        `INSERT INTO users (username, display_name)
         VALUES ($1, $2)
         RETURNING id, username, display_name, created_at`,
        [input.username, input.displayName],
      );
      const row = result.rows[0];
      if (!row) {
        throw new Error('Failed to create user');
      }
      return mapUserRow(row);
    } catch (err) {
      if (isPgUniqueViolation(err)) {
        throw new ConflictError(`Username '${input.username}' is already taken`);
      }
      throw err;
    }
  }

  async findById(userId: string): Promise<User | null> {
    const result = await this.pool.query<UserRow>(
      `SELECT id, username, display_name, created_at
       FROM users
       WHERE id = $1`,
      [userId],
    );
    const row = result.rows[0];
    return row ? mapUserRow(row) : null;
  }

  async findExistingIds(userIds: string[]): Promise<Set<string>> {
    if (userIds.length === 0) {
      return new Set();
    }
    const result = await this.pool.query<{ id: string }>(
      `SELECT id FROM users WHERE id = ANY($1::uuid[])`,
      [userIds],
    );
    return new Set(result.rows.map((r) => r.id));
  }
}
